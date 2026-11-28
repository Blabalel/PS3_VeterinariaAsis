"""HTTP/ORM regression tests using SQLite in memory; never connect to PostgreSQL.

Run from backend/: python -m unittest discover -s tests -p test_registro_paciente.py -v
"""

import asyncio
import copy
import json
import os
import unittest
from datetime import date, datetime, time, timedelta
from io import BytesIO
from unittest.mock import patch

# Set before importing application dependencies. Do not import app.main (startup DDL).
os.environ["DATABASE_URL"] = "sqlite://"
from fastapi import FastAPI
from PIL import Image
from sqlalchemy import create_engine, event
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api import router
from app.api.deps import get_db
from app.core.config import settings
from app.core.security import create_access_token, verify_password
from app.models.models import Base, FotoTriaje, Paciente, Usuario
from app.schemas.validaciones import ZONA_CLINICA, hoy_clinica


class RegistroPacienteTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
        )
        Base.metadata.create_all(self.engine)
        self.factory = sessionmaker(bind=self.engine)
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")

        def database():
            with self.factory() as db:
                yield db

        self.app.dependency_overrides[get_db] = database
        self.tokens = {}
        with self.factory() as db:
            for role in ["admin", "veterinario", "tutor"]:
                user = Usuario(
                    nombre=role,
                    email=f"{role}@example.test",
                    rol=role,
                    password_hash="unused",
                )
                db.add(user)
                db.flush()
                self.tokens[role] = create_access_token(user.id, role, role)
            db.commit()
        self.body = {
            "tutor": {
                "nombre": " Ana Pérez ",
                "email": " NUEVO@EXAMPLE.TEST ",
                "password": "Prueba-2026",
                "telefono": "70000000",
                "direccion": "Av. Central 123",
            },
            "paciente": {
                "nombre": " Toby ",
                "especie": "Canino",
                "raza": "Mestizo",
                "sexo": "Macho",
                "peso_kg": 12.5,
                "fecha_nacimiento": "2024-05-10",
                "alergias": "Sin información",
            },
        }

    def tearDown(self):
        self.engine.dispose()

    def request(self, body=None, role="veterinario"):
        return self.api_request(
            "POST",
            "/api/pacientes/registro-con-tutor",
            body if body is not None else self.body,
            role,
        )

    def api_request(
        self,
        method,
        path,
        body=None,
        role="veterinario",
        *,
        content_type=b"application/json",
        binary=False,
    ):
        path, _, query = path.partition("?")

        async def call():
            raw = (
                body
                if isinstance(body, bytes)
                else json.dumps(body).encode() if body is not None else b""
            )
            headers = [(b"content-type", content_type)]
            if role:
                headers.append(
                    (b"authorization", f"Bearer {self.tokens[role]}".encode())
                )
            scope = {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": method,
                "scheme": "http",
                "path": path,
                "raw_path": path.encode(),
                "query_string": query.encode(),
                "headers": headers,
                "client": ("127.0.0.1", 1),
                "server": ("test", 80),
                "root_path": "",
            }
            sent = []
            delivered = False

            async def receive():
                nonlocal delivered
                if not delivered:
                    delivered = True
                    return {"type": "http.request", "body": raw, "more_body": False}
                await asyncio.sleep(0)
                return {"type": "http.disconnect"}

            async def send(message):
                sent.append(message)

            await self.app(scope, receive, send)
            status = next(
                item["status"] for item in sent if item["type"] == "http.response.start"
            )
            result = b"".join(
                item.get("body", b"")
                for item in sent
                if item["type"] == "http.response.body"
            )
            return status, result if binary else json.loads(result)

        return asyncio.run(call())

    def test_veterinario_crea_ambos_y_guarda_hash(self):
        status, response = self.request()
        self.assertEqual(status, 201)
        self.assertEqual(response["nombre"], "Toby")
        self.assertEqual(response["tutor"]["email"], "nuevo@example.test")
        self.assertEqual(response["tutor_id"], response["tutor"]["id"])
        self.assertNotIn("password", json.dumps(response))
        with self.factory() as db:
            tutor = db.get(Usuario, response["tutor_id"])
            self.assertEqual(tutor.rol, "tutor")
            self.assertEqual(tutor.telefono, "70000000")
            self.assertTrue(verify_password("Prueba-2026", tutor.password_hash))
            self.assertNotEqual(tutor.password_hash, "Prueba-2026")

    def test_administrador_puede_registrar(self):
        self.assertEqual(self.request(role="admin")[0], 201)

    def test_sin_sesion_y_tutor_no_pueden_registrar(self):
        self.assertEqual(self.request(role=None)[0], 401)
        self.assertEqual(self.request(role="tutor")[0], 403)
        with self.factory() as db:
            self.assertEqual(db.query(Paciente).count(), 0)

    def test_correo_duplicado_no_crea_otro_registro(self):
        self.assertEqual(self.request()[0], 201)
        body = copy.deepcopy(self.body)
        body["tutor"]["email"] = "Nuevo@Example.Test"
        self.assertEqual(self.request(body)[0], 409)
        with self.factory() as db:
            self.assertEqual(db.query(Paciente).count(), 1)
            self.assertEqual(db.query(Usuario).count(), 4)

    def test_validaciones_no_escriben_datos(self):
        changes = [
            ("tutor", "email", "correo-invalido"),
            ("tutor", "password", "123"),
            ("tutor", "nombre", " "),
            ("paciente", "nombre", " "),
            ("tutor", "nombre", "Ana 123"),
            ("paciente", "nombre", "Luna2"),
            ("tutor", "telefono", "Sin número"),
            ("tutor", "password", "        "),
            ("paciente", "peso_kg", True),
            ("paciente", "peso_kg", -1),
            ("paciente", "peso_kg", 0),
            (
                "paciente",
                "fecha_nacimiento",
                (date.today() + timedelta(days=2)).isoformat(),
            ),
            ("tutor", "rol", "admin"),
            ("paciente", "tutor_id", 1),
        ]
        for group, key, value in changes:
            with self.subTest(field=key, value=value):
                body = copy.deepcopy(self.body)
                body[group][key] = value
                self.assertEqual(self.request(body)[0], 422)
        with self.factory() as db:
            self.assertEqual(db.query(Paciente).count(), 0)
            self.assertEqual(db.query(Usuario).count(), 3)

    def test_fallo_al_insertar_paciente_revierte_tutor(self):
        def fail(*args):
            raise SQLAlchemyError("simulated patient insert failure")

        event.listen(Paciente, "before_insert", fail)
        try:
            self.assertEqual(self.request()[0], 503)
        finally:
            event.remove(Paciente, "before_insert", fail)
        with self.factory() as db:
            self.assertEqual(db.query(Paciente).count(), 0)
            self.assertEqual(db.query(Usuario).count(), 3)
        self.assertEqual(self.request()[0], 201)

    def test_clave_exacta_y_nombres_con_acentos(self):
        body = copy.deepcopy(self.body)
        password = "  Clave nueva 2026  "
        body["tutor"].update(
            nombre="María-José D’Ávila", password=password, telefono="+591 (7) 000-0000"
        )
        body["paciente"]["nombre"] = "Ñusta-Luz"
        status, registro = self.request(body)
        self.assertEqual(status, 201)
        self.assertEqual(registro["tutor"]["nombre"], "María-José D’Ávila")
        login = {"email": registro["tutor"]["email"], "password": password}
        self.assertEqual(
            self.api_request("POST", "/api/auth/login", login, role=None)[0], 200
        )
        login["password"] = password.strip()
        self.assertEqual(
            self.api_request("POST", "/api/auth/login", login, role=None)[0], 401
        )
        login["email"] = "qa@"
        self.assertEqual(
            self.api_request("POST", "/api/auth/login", login, role=None)[0], 422
        )

    def test_api_de_edicion_reutiliza_validaciones_de_paciente(self):
        status, registro = self.request()
        self.assertEqual(status, 201)
        path = f"/api/pacientes/{registro['id']}"
        for datos in (
            {"nombre": "Toby1"},
            {"nombre": None},
            {"peso_kg": -1},
            {"fecha_nacimiento": (hoy_clinica() + timedelta(days=1)).isoformat()},
        ):
            with self.subTest(datos=datos):
                self.assertEqual(self.api_request("PATCH", path, datos)[0], 422)
        status, registro = self.api_request(
            "PATCH", path, {"nombre": "Café", "peso_kg": None}
        )
        self.assertEqual(status, 200)
        self.assertEqual(registro["nombre"], "Café")
        self.assertIsNone(registro["peso_kg"])

    def test_editar_datos_del_tutor_y_conservar_su_acceso(self):
        status, registro = self.request()
        self.assertEqual(status, 201)
        tutor = registro["tutor"]
        path = f"/api/usuarios/{tutor['id']}"
        cambios = {
            "nombre": "María-José D’Ávila",
            "email": " NUEVO-QA@EXAMPLE.TEST ",
            "telefono": "+591 7000-1234",
            "direccion": "  Av. QA 123  ",
        }
        self.assertEqual(self.api_request("PATCH", path, cambios, role="tutor")[0], 403)
        for datos in (
            {"nombre": "Tutor 2"},
            {"email": "qa@"},
            {"nombre": None},
            {"password": "NoCambiar"},
        ):
            self.assertEqual(self.api_request("PATCH", path, datos)[0], 422)
        status, actualizado = self.api_request("PATCH", path, cambios)
        self.assertEqual(status, 200)
        self.assertEqual(actualizado["nombre"], cambios["nombre"])
        self.assertEqual(actualizado["email"], "nuevo-qa@example.test")
        self.assertEqual(actualizado["telefono"], cambios["telefono"])
        self.assertEqual(actualizado["direccion"], "Av. QA 123")
        self.assertEqual(actualizado["rol"], "tutor")

        duplicado = copy.deepcopy(self.body)
        duplicado["tutor"]["email"] = "otro-tutor@example.test"
        self.assertEqual(self.request(duplicado)[0], 201)
        status, error = self.api_request(
            "PATCH", path, {"email": "OTRO-TUTOR@EXAMPLE.TEST"}
        )
        self.assertEqual(status, 409)
        self.assertEqual(error["detail"]["campo"], "email")

        acceso = {
            "email": actualizado["email"],
            "password": self.body["tutor"]["password"],
        }
        self.assertEqual(
            self.api_request("POST", "/api/auth/login", acceso, role=None)[0], 200
        )
        acceso["email"] = tutor["email"]
        self.assertEqual(
            self.api_request("POST", "/api/auth/login", acceso, role=None)[0], 401
        )
        self.assertEqual(
            self.api_request("GET", f"/api/pacientes/{registro['id']}")[1]["tutor"][
                "id"
            ],
            tutor["id"],
        )

    def test_triaje_conserva_sin_puntaje_y_rechaza_segunda_revision(self):
        status, registro = self.request()
        self.assertEqual(status, 201)
        body = {
            "paciente_id": registro["id"],
            "respuestas": {"actividad": "desconocida", "temperatura_c": 100},
        }
        status, triaje = self.api_request("POST", "/api/historial/triaje", body)
        self.assertEqual(status, 200)
        self.assertEqual(triaje["nivel_gravedad"], "insuficiente")
        self.assertIsNone(triaje["puntaje_riesgo"])
        _, pendientes = self.api_request("GET", "/api/historial/pendientes")
        self.assertIsNone(pendientes[0]["puntaje_riesgo"])
        path = f"/api/historial/{pendientes[0]['id']}/revisar"
        self.assertEqual(
            self.api_request(
                "PATCH", path, {"estado": "pendiente", "notas_veterinario": ""}
            )[0],
            422,
        )
        status, primera = self.api_request(
            "PATCH", path, {"notas_veterinario": "Primera revisión"}
        )
        self.assertEqual(status, 200)
        self.assertEqual(
            self.api_request(
                "PATCH", path, {"notas_veterinario": "Otras notas"}, role="admin"
            )[0],
            409,
        )
        _, historial = self.api_request("GET", f"/api/historial/{registro['id']}")
        self.assertEqual(historial[0]["notas_veterinario"], "Primera revisión")
        self.assertEqual(historial[0]["veterinario_id"], primera["veterinario_id"])
        self.assertEqual(self.api_request("GET", "/api/historial/pendientes")[1], [])

    def test_vacunas_validan_fechas_transiciones_y_borrado(self):
        status, registro = self.request()
        self.assertEqual(status, 201)
        hoy = datetime.combine(hoy_clinica(), time(12), ZONA_CLINICA)
        dosis = {
            "paciente_id": registro["id"],
            "nombre_vacuna": "DHPPi 5",
            "fecha_programada": hoy.isoformat(),
        }
        futuro = (hoy + timedelta(days=1)).isoformat()
        path = "/api/vacunacion/"
        for datos in (
            {"estado": "desconocida"},
            {"nombre_vacuna": "123"},
            {"estado": "aplicada"},
            {"estado": "aplicada", "fecha_aplicada": futuro},
            {"estado": "programada", "fecha_aplicada": hoy.isoformat()},
            {"fecha_programada": (hoy - timedelta(days=1)).isoformat()},
        ):
            with self.subTest(datos=datos):
                self.assertEqual(
                    self.api_request("POST", path, {**dosis, **datos})[0], 422
                )
        status, vacuna = self.api_request("POST", path, dosis)
        self.assertEqual(status, 200)
        path = f"/api/vacunacion/{vacuna['id']}"
        self.assertEqual(
            self.api_request(
                "PATCH", path, {"estado": "aplicada", "fecha_aplicada": futuro}
            )[0],
            422,
        )
        status, aplicada = self.api_request(
            "PATCH", path, {"estado": "aplicada", "fecha_aplicada": hoy.isoformat()}
        )
        self.assertEqual(status, 200)
        self.assertEqual(aplicada["estado_visual"], "aplicada")
        self.assertEqual(
            self.api_request(
                "PATCH", path, {"estado": "programada", "fecha_programada": futuro}
            )[0],
            409,
        )
        self.assertEqual(self.api_request("DELETE", path)[0], 409)

    def test_revision_con_foto_y_archivo_conservan_el_historial(self):
        status, paciente = self.request()
        self.assertEqual(status, 201)
        id_paciente = paciente["id"]
        tutor_login = {
            "email": paciente["tutor"]["email"],
            "password": self.body["tutor"]["password"],
        }
        status, respuesta = self.api_request(
            "POST", "/api/auth/login", tutor_login, role=None
        )
        self.assertEqual(status, 200)
        self.tokens["tutor_propietario"] = respuesta["access_token"]
        archivo = f"/api/pacientes/{id_paciente}/archivo"

        foto = BytesIO()
        Image.new("RGB", (4, 4), "white").save(foto, format="PNG")
        imagen = foto.getvalue()
        multipart = (
            (
                f'--qa\r\nContent-Disposition: form-data; name="paciente_id"\r\n\r\n{id_paciente}\r\n'
                '--qa\r\nContent-Disposition: form-data; name="respuestas"\r\n\r\n'
                '{"actividad":"inmovil","sangrado_activo":true}\r\n'
                '--qa\r\nContent-Disposition: form-data; name="foto"; filename="foto.png"\r\n'
                "Content-Type: image/png\r\n\r\n"
            ).encode()
            + imagen
            + b"\r\n--qa--\r\n"
        )
        with patch.object(settings, "s3_bucket", None):
            status, _ = self.api_request(
                "POST",
                "/api/historial/triaje",
                multipart,
                role="tutor_propietario",
                content_type=b"multipart/form-data; boundary=qa",
            )
            self.assertEqual(status, 200)
            _, [caso] = self.api_request("GET", "/api/historial/pendientes")
            self.assertEqual(
                self.api_request("PATCH", archivo, {"archivado": True})[0], 409
            )
            self.assertEqual(
                self.api_request(
                    "PATCH", archivo, {"archivado": True}, role="tutor_propietario"
                )[0],
                403,
            )
            path_caso = f"/api/historial/{caso['id']}"
            self.assertEqual(
                self.api_request(
                    "PATCH",
                    f"{path_caso}/revisar",
                    {"notas_veterinario": "Revisión de prueba"},
                )[0],
                200,
            )
            self.assertEqual(
                self.api_request("GET", "/api/historial/pendientes")[1], []
            )
            self.assertEqual(
                self.api_request("GET", "/api/pacientes/")[1][0]["id"], id_paciente
            )
            _, [revisado] = self.api_request("GET", "/api/historial/revisados")
            self.assertEqual(revisado["foto_url"], f"{path_caso}/foto")
            self.assertEqual(
                self.api_request("GET", f"{path_caso}/caso")[1]["notas_veterinario"],
                "Revisión de prueba",
            )
            self.assertEqual(
                self.api_request("GET", revisado["foto_url"], binary=True),
                (200, imagen),
            )
            self.assertEqual(
                self.api_request(
                    "GET", revisado["foto_url"], role="tutor", binary=True
                )[0],
                404,
            )

            self.assertEqual(
                self.api_request("PATCH", archivo, {"archivado": True})[0], 200
            )
            self.assertEqual(self.api_request("GET", "/api/pacientes/")[1], [])
            _, [archivado] = self.api_request(
                "GET", "/api/pacientes/?estado=archivados"
            )
            self.assertEqual(archivado["id"], id_paciente)
            self.assertIsNotNone(archivado["archivado_en"])
            self.assertEqual(
                self.api_request("GET", revisado["foto_url"], binary=True),
                (200, imagen),
            )
            self.assertEqual(
                self.api_request(
                    "GET", revisado["foto_url"], role="tutor_propietario", binary=True
                )[0],
                404,
            )
            self.assertEqual(
                self.api_request("PATCH", archivo, {"archivado": False})[0], 200
            )
            self.assertEqual(
                self.api_request("GET", "/api/pacientes/")[1][0]["id"], id_paciente
            )
            self.assertEqual(
                self.api_request(
                    "GET", revisado["foto_url"], role="tutor_propietario", binary=True
                ),
                (200, imagen),
            )
            with self.factory() as db:
                self.assertEqual(db.get(FotoTriaje, caso["id"]).contenido, imagen)

    def test_archivar_y_restaurar_refuerzo(self):
        status, paciente = self.request()
        self.assertEqual(status, 201)
        dia = datetime.combine(hoy_clinica(), time(12), ZONA_CLINICA).isoformat()
        datos = {
            "paciente_id": paciente["id"],
            "nombre_vacuna": "Rabia",
            "fecha_programada": dia,
        }
        status, vacuna = self.api_request("POST", "/api/vacunacion/", datos)
        self.assertEqual(status, 200)
        path = f"/api/vacunacion/{vacuna['id']}"
        paciente_path = f"/api/vacunacion/paciente/{paciente['id']}"
        self.assertEqual(self.api_request("DELETE", path)[0], 200)
        self.assertEqual(self.api_request("GET", "/api/vacunacion/alertas")[1], [])
        self.assertEqual(self.api_request("GET", "/api/vacunacion/calendario")[1], [])
        self.assertEqual(self.api_request("GET", paciente_path)[1]["items"], [])
        _, resultado = self.api_request(
            "GET", f"{paciente_path}?incluir_archivadas=true"
        )
        archivada = resultado["items"][0]
        self.assertIsNotNone(archivada["archivada_en"])
        self.assertEqual(archivada["id"], vacuna["id"])
        self.assertEqual(
            self.api_request("PATCH", path, {"estado": "aplicada"})[0], 409
        )
        status, restaurada = self.api_request("PATCH", f"{path}/restaurar")
        self.assertEqual(status, 200)
        self.assertIsNone(restaurada["archivada_en"])
        self.assertEqual(
            self.api_request("GET", "/api/vacunacion/alertas")[1][0]["id"], vacuna["id"]
        )
        _, [evento] = self.api_request("GET", "/api/vacunacion/calendario")
        self.assertEqual(evento["id"], vacuna["id"])
        self.assertEqual(evento["paciente_nombre"], paciente["nombre"])
        self.assertEqual(
            self.api_request("GET", "/api/pacientes/conteo")[1], {"total": 1}
        )


if __name__ == "__main__":
    unittest.main()

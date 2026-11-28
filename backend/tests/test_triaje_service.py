import unittest

from app.services.triaje_service import calcular_triaje


class TriajeTests(unittest.TestCase):
    def test_menos_de_dos_campos_validos_no_calcula_puntaje(self):
        for respuestas in (
            {},
            {"sangrado_activo": True},
            {"actividad": "desconocida", "temperatura_c": 100},
            {"sangrado_activo": "false", "dolor_al_tacto": 0},
            {
                "actividad": [],
                "apetito": {},
                "temperatura_c": True,
                "dolor_al_tacto": False,
            },
            {"observaciones": "Texto del tutor", "temperatura_c": "NaN"},
            "no es JSON",
        ):
            with self.subTest(respuestas=respuestas):
                self.assertEqual(calcular_triaje(respuestas), (None, "insuficiente"))

    def test_dos_respuestas_validas_pueden_sumar_cero(self):
        self.assertEqual(
            calcular_triaje({"sangrado_activo": False, "dolor_al_tacto": False}),
            (0, "leve"),
        )
        self.assertEqual(
            calcular_triaje(
                {
                    "actividad": "activo",
                    "temperatura_c": "texto_invalido",
                    "apetito": "normal",
                }
            ),
            (0, "leve"),
        )

    def test_umbral_de_prioridades_y_temperaturas(self):
        casos = (
            ({"dolor_al_tacto": True, "apetito": "reducido"}, (25, "leve")),
            ({"actividad": "inmovil", "apetito": "normal"}, (30, "moderada")),
            ({"sangrado_activo": True, "dolor_al_tacto": True}, (55, "moderada")),
            ({"sangrado_activo": True, "apetito": "no_come"}, (60, "critica")),
            ({"sangrado_activo": True, "actividad": "inmovil"}, (70, "critica")),
            ({"temperatura_c": 30, "dolor_al_tacto": False}, (0, "leve")),
            ({"temperatura_c": "39,5", "apetito": "normal"}, (15, "leve")),
            ({"temperatura_c": 40, "apetito": "normal"}, (30, "moderada")),
            ({"temperatura_c": 45, "apetito": "normal"}, (30, "moderada")),
            ({"temperatura_c": 45.1, "apetito": "normal"}, (None, "insuficiente")),
        )
        for respuestas, resultado in casos:
            with self.subTest(respuestas=respuestas):
                self.assertEqual(calcular_triaje(respuestas), resultado)

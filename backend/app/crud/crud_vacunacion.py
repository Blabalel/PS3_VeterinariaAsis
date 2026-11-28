"""Consultas de vacunación, estados de calendario y transiciones de dosis."""

from datetime import date, datetime, timezone

from sqlalchemy.orm import Session

from app.models import models
from app.schemas import schemas
from app.schemas.validaciones import fecha_clinica, hoy_clinica


def _fecha_de_calendario(valor):
    if not valor:
        return None
    if isinstance(valor, datetime):
        return fecha_clinica(valor)
    return valor


def estado_visual(vacuna: models.Vacunacion, hoy: date | None = None) -> str:
    """Calcula el estado que ve el usuario sin depender de tareas programadas."""
    hoy = hoy or hoy_clinica()
    if (vacuna.estado or "").lower() == "cancelada":
        return "cancelada"
    if (vacuna.estado or "").lower() == "aplicada" or vacuna.fecha_aplicada:
        return "aplicada"

    fecha = _fecha_de_calendario(vacuna.fecha_programada)
    if fecha is None:
        return "programada"
    if fecha < hoy:
        return "vencida"
    if (fecha - hoy).days <= 30:
        return "proxima"
    return "programada"


def dias_restantes(vacuna: models.Vacunacion, hoy: date | None = None):
    """Calcula la diferencia entre la fecha programada y el día clínico actual."""
    fecha = _fecha_de_calendario(vacuna.fecha_programada)
    if fecha is None:
        return None
    return (fecha - (hoy or hoy_clinica())).days


def serializar_vacuna(vacuna: models.Vacunacion, hoy: date | None = None) -> dict:
    """Prepara la dosis con su estado registrado y su estado calculado."""
    return {
        "id": vacuna.id,
        "paciente_id": vacuna.paciente_id,
        "nombre_vacuna": vacuna.nombre_vacuna,
        "fecha_programada": vacuna.fecha_programada,
        "estado": vacuna.estado or "programada",
        "estado_visual": estado_visual(vacuna, hoy),
        "fecha_aplicada": vacuna.fecha_aplicada,
        "lote": vacuna.lote,
        "notas": vacuna.notas,
        "archivada_en": vacuna.archivada_en,
        "dias_restantes": dias_restantes(vacuna, hoy),
    }


def obtener_vacunas_paciente(
    db: Session, paciente_id: int, *, incluir_archivadas: bool = False
):
    """Lista las dosis del paciente ordenadas por fecha e identificador."""
    consulta = db.query(models.Vacunacion).filter(
        models.Vacunacion.paciente_id == paciente_id
    )
    if not incluir_archivadas:
        consulta = consulta.filter(models.Vacunacion.archivada_en.is_(None))
    vacunas = consulta.order_by(
        models.Vacunacion.fecha_programada.asc(), models.Vacunacion.id.asc()
    ).all()
    return [serializar_vacuna(vacuna) for vacuna in vacunas]


def obtener_calendario(db: Session, *, pendientes: bool = False):
    """Devuelve las vacunas del calendario con los datos de paciente y tutor."""
    hoy = hoy_clinica()
    vacuna, paciente, tutor = models.Vacunacion, models.Paciente, models.Usuario
    consulta = (
        db.query(vacuna, paciente, tutor.nombre, tutor.telefono)
        .join(paciente, vacuna.paciente_id == paciente.id)
        .outerjoin(tutor, paciente.tutor_id == tutor.id)
        .filter(vacuna.archivada_en.is_(None), paciente.archivado_en.is_(None))
        .order_by(vacuna.fecha_programada.asc(), vacuna.id.asc())
    )
    resultado = []
    for dosis, mascota, tutor_nombre, tutor_telefono in consulta:
        dato = serializar_vacuna(dosis, hoy)
        if pendientes and dato["estado_visual"] in ("aplicada", "cancelada"):
            continue
        resultado.append(
            {
                **dato,
                "paciente_nombre": mascota.nombre,
                "especie": mascota.especie,
                "tutor_nombre": tutor_nombre or "Desconocido",
                "tutor_telefono": tutor_telefono,
            }
        )
    return resultado


def obtener_alertas(db: Session):
    """Obtiene las entradas del calendario que se consideran pendientes."""
    return obtener_calendario(db, pendientes=True)


def obtener_vacuna(db: Session, vacuna_id: int, *, bloquear: bool = False):
    """Busca una dosis y permite bloquearla durante una actualización."""
    consulta = db.query(models.Vacunacion).filter(models.Vacunacion.id == vacuna_id)
    return (consulta.with_for_update() if bloquear else consulta).first()


class VacunaInvalida(ValueError):
    """Indica que los datos de la dosis incumplen una regla de validación."""

    pass


class VacunaEnConflicto(ValueError):
    """Indica que el estado de la dosis o del paciente impide el cambio."""

    pass


def validar_fechas(estado, programada, aplicada, *, programacion_nueva):
    """Comprueba las fechas requeridas para el estado que se va a guardar."""
    hoy = hoy_clinica()
    if estado == "aplicada":
        if aplicada is None:
            raise VacunaInvalida("Indica la fecha de aplicación de la vacuna.")
        if fecha_clinica(aplicada) > hoy:
            raise VacunaInvalida("La fecha de aplicación no puede ser futura.")
    elif aplicada is not None:
        raise VacunaInvalida(
            "Solo una vacuna aplicada puede tener fecha de aplicación."
        )
    if estado == "programada" and programacion_nueva:
        if programada is None or fecha_clinica(programada) < hoy:
            raise VacunaInvalida(
                "Selecciona hoy o una fecha futura para programar el refuerzo."
            )


def crear_vacuna(db: Session, datos: schemas.VacunacionCreate):
    """Registra una nueva dosis después de validar su estado y fechas."""
    validar_fechas(
        datos.estado,
        datos.fecha_programada,
        datos.fecha_aplicada,
        programacion_nueva=True,
    )
    vacuna = models.Vacunacion(**datos.model_dump())
    db.add(vacuna)
    db.commit()
    db.refresh(vacuna)
    return vacuna


def _validar_cambios_vacuna(vacuna, cambios):
    """Valida la transición usando el estado y las fechas que resultarán del cambio."""
    estado_actual = estado_visual(vacuna)
    if cambios.get("fecha_aplicada") is not None and "estado" not in cambios:
        cambios["estado"] = "aplicada"
    estado_resultante = cambios.get("estado", vacuna.estado or "programada")
    if (
        estado_actual == "aplicada"
        and "estado" in cambios
        and estado_resultante != "aplicada"
    ):
        raise VacunaEnConflicto(
            "Una vacuna aplicada no puede volver a un estado pendiente o cancelado."
        )
    if estado_actual == "cancelada" and estado_resultante == "aplicada":
        raise VacunaEnConflicto("Reprograma la vacuna cancelada antes de aplicarla.")
    if (
        cambios.get("estado") == "aplicada"
        and "fecha_aplicada" not in cambios
        and not vacuna.fecha_aplicada
    ):
        cambios["fecha_aplicada"] = datetime.now(timezone.utc)

    if {"estado", "fecha_programada", "fecha_aplicada"} & cambios.keys():
        validar_fechas(
            estado_resultante,
            cambios.get("fecha_programada", vacuna.fecha_programada),
            cambios.get("fecha_aplicada", vacuna.fecha_aplicada),
            programacion_nueva="fecha_programada" in cambios
            or estado_actual == "cancelada",
        )


def actualizar_vacuna(db: Session, vacuna_id: int, datos: schemas.VacunacionUpdate):
    """Aplica los cambios de una dosis si su estado permite la transición."""
    vacuna = obtener_vacuna(db, vacuna_id, bloquear=True)
    if not vacuna:
        return None
    verificar_paciente_activo(db, vacuna.paciente_id)
    if vacuna.archivada_en is not None:
        raise VacunaEnConflicto("Restaura la vacuna archivada antes de modificarla.")
    cambios = datos.model_dump(exclude_unset=True)
    _validar_cambios_vacuna(vacuna, cambios)

    for campo, valor in cambios.items():
        setattr(vacuna, campo, valor)
    db.commit()
    db.refresh(vacuna)
    return vacuna


def verificar_paciente_activo(db: Session, paciente_id: int):
    """Bloquea la ficha activa mientras se modifica una de sus dosis."""
    paciente = (
        db.query(models.Paciente.id)
        .filter(
            models.Paciente.id == paciente_id,
            models.Paciente.archivado_en.is_(None),
        )
        .with_for_update()
        .first()
    )
    if not paciente:
        raise VacunaEnConflicto("El paciente está archivado.")


def cambiar_archivo_vacuna(db: Session, vacuna_id: int, *, archivada: bool):
    """Aplica el archivo lógico o la restauración de una dosis."""
    vacuna = obtener_vacuna(db, vacuna_id, bloquear=True)
    if not vacuna:
        return None
    verificar_paciente_activo(db, vacuna.paciente_id)
    if archivada and estado_visual(vacuna) == "aplicada":
        raise VacunaEnConflicto(
            "La dosis aplicada forma parte del historial y no se puede archivar."
        )
    if archivada and vacuna.archivada_en is None:
        vacuna.archivada_en = datetime.now(timezone.utc)
    elif not archivada:
        vacuna.archivada_en = None
    db.commit()
    return vacuna


def eliminar_vacuna(db: Session, vacuna_id: int):
    """Archiva una dosis conservando su registro en la base de datos."""
    return cambiar_archivo_vacuna(db, vacuna_id, archivada=True)

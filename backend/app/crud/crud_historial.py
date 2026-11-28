"""Consultas y operaciones de escritura del historial clínico."""

from sqlalchemy import or_, update
from sqlalchemy.orm import Session

from app.models import models
from app.schemas import schemas
from app.services.triage_photos import photo_url


def crear_historial(db: Session, historial: schemas.HistorialCreate):
    """Agrega el reporte a la transacción que abrirá o confirmará el llamador."""
    db_historial = models.HistorialClinico(**historial.model_dump())
    db.add(db_historial)
    db.flush()
    return db_historial


def obtener_historial_por_paciente(db: Session, paciente_id: int):
    """Consulta los casos de un paciente desde el más reciente."""
    return (
        db.query(models.HistorialClinico)
        .filter(models.HistorialClinico.paciente_id == paciente_id)
        .all()
    )


def casos_sin_revisar():
    """Construye la condición que reconoce los casos pendientes."""
    caso = models.HistorialClinico
    return caso.revisado.is_not(True), or_(
        caso.estado.is_(None), caso.estado != "revisado"
    )


def serializar_caso(caso, paciente, tutor):
    """Combina los datos del reporte con los de su paciente y tutor."""
    return {
        "id": caso.id,
        "paciente_id": caso.paciente_id,
        "paciente_nombre": paciente.nombre if paciente else "Desconocido",
        "especie": paciente.especie if paciente else "Desconocido",
        "tutor_nombre": tutor.nombre if tutor else "Desconocido",
        "motivo": caso.motivo,
        "respuestas": caso.respuestas or {},
        "puntaje_riesgo": caso.puntaje_riesgo,
        "nivel_gravedad": caso.nivel_gravedad or "sin clasificar",
        "fecha_consulta": caso.fecha_consulta,
        "foto_url": photo_url(caso),
        "notas_veterinario": caso.notas_veterinario,
        "estado": caso.estado,
        "revisado": caso.revisado,
    }


def obtener_casos(db: Session, *, revisados: bool = False):
    """Consulta la cola solicitada con los datos básicos de cada ficha."""
    historial, paciente, tutor = (
        models.HistorialClinico,
        models.Paciente,
        models.Usuario,
    )
    consultar = (
        db.query(historial, paciente, tutor)
        .select_from(historial)
        .outerjoin(paciente, historial.paciente_id == paciente.id)
        .outerjoin(tutor, paciente.tutor_id == tutor.id)
    )
    if revisados:
        consultar = consultar.filter(
            or_(historial.revisado.is_(True), historial.estado == "revisado")
        )
    else:
        consultar = consultar.filter(*casos_sin_revisar())
    return [
        serializar_caso(*fila)
        for fila in consultar.order_by(
            historial.fecha_consulta.desc(), historial.id.desc()
        )
    ]


def obtener_pendientes(db: Session):
    """Devuelve los casos que aún esperan revisión."""
    return obtener_casos(db)


class CasoYaRevisado(ValueError):
    """Indica que otro intento ya completó la revisión del reporte."""

    pass


def marcar_como_revisado(
    db: Session,
    historial_id: int,
    datos_revision: schemas.RevisarHistorialRequest,
    veterinario_id: int | None = None,
):
    """Persiste el diagnóstico y el tratamiento del reporte pendiente."""
    datos = {
        "revisado": True,
        "estado": "revisado",
        "notas_veterinario": datos_revision.notas_veterinario,
    }
    if veterinario_id is not None:
        datos["veterinario_id"] = veterinario_id
    actualizacion = db.execute(
        update(models.HistorialClinico)
        .where(models.HistorialClinico.id == historial_id, *casos_sin_revisar())
        .values(**datos)
    )
    if actualizacion.rowcount == 0:
        if db.get(models.HistorialClinico, historial_id):
            raise CasoYaRevisado()
        return None
    db.commit()
    return db.get(models.HistorialClinico, historial_id)

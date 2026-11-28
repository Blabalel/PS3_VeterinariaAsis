"""Operaciones de persistencia de pacientes."""

from sqlalchemy.orm import Session

from app.models import models
from app.schemas import schemas


def crear_paciente(db: Session, paciente: schemas.PacienteCreate):
    # Convierte el esquema Pydantic en un modelo SQLAlchemy
    """Inserta la ficha de paciente en la base de datos."""
    db_paciente = models.Paciente(**paciente.model_dump())
    db.add(db_paciente)
    db.commit()
    db.refresh(db_paciente)
    return db_paciente


def obtener_pacientes(db: Session, skip: int = 0, limit: int = 100):
    """Recupera un tramo de fichas usando desplazamiento y límite."""
    return db.query(models.Paciente).offset(skip).limit(limit).all()


def obtener_paciente(db: Session, paciente_id: int):
    """Busca la ficha correspondiente al identificador del paciente."""
    return db.query(models.Paciente).filter(models.Paciente.id == paciente_id).first()


def actualizar_paciente(db: Session, paciente_id: int, datos: schemas.PacienteUpdate):
    """Aplica a la ficha los campos enviados para su modificación."""
    paciente = obtener_paciente(db, paciente_id)
    if not paciente:
        return None
    for campo, valor in datos.model_dump(exclude_unset=True).items():
        setattr(paciente, campo, valor)
    db.commit()
    db.refresh(paciente)
    return paciente

"""Tablas y relaciones que usa SQLAlchemy para persistir los datos clínicos."""

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    Text,
)
from sqlalchemy.sql import func

from app.db.base import Base


class Usuario(Base):
    """Cuenta del tutor, veterinario o administrador."""

    __tablename__ = "usuarios"
    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(100), nullable=False)
    email = Column(String(100), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    rol = Column(String(20), nullable=False)
    telefono = Column(String(30))
    direccion = Column(String(255))
    fecha_registro = Column(DateTime(timezone=True), server_default=func.now())


class Paciente(Base):
    """Ficha de una mascota asociada a un tutor."""

    __tablename__ = "pacientes"
    id = Column(Integer, primary_key=True, index=True)
    tutor_id = Column(Integer, ForeignKey("usuarios.id", ondelete="CASCADE"))
    nombre = Column(String(100), nullable=False)
    especie = Column(String(50), nullable=False)
    raza = Column(String(50))
    fecha_nacimiento = Column(Date)
    sexo = Column(String(10))
    peso_kg = Column(Float)
    alergias = Column(Text)
    foto_url = Column(String(255))
    archivado_en = Column(DateTime(timezone=True))
    fecha_registro = Column(DateTime(timezone=True), server_default=func.now())


class HistorialClinico(Base):
    """Reporte de triaje y revisión veterinaria de un paciente."""

    __tablename__ = "historial_clinico"
    id = Column(Integer, primary_key=True, index=True)
    paciente_id = Column(Integer, ForeignKey("pacientes.id", ondelete="CASCADE"))
    veterinario_id = Column(
        Integer, ForeignKey("usuarios.id", ondelete="SET NULL"), nullable=True
    )
    fecha_consulta = Column(DateTime(timezone=True), server_default=func.now())
    motivo = Column(Text, nullable=False)
    diagnostico_preliminar = Column(Text)
    nivel_gravedad = Column(String(20))
    notas_adicionales = Column(Text)

    # Campos de triaje actualizados
    respuestas = Column(JSON, default=dict)
    puntaje_riesgo = Column(
        Integer, nullable=True
    )  # <-- Modificado para permitir nulos en casos insuficientes
    estado = Column(String(20), default="pendiente")
    revisado = Column(Boolean, default=False)
    notas_veterinario = Column(Text, nullable=True)
    foto_url = Column(String(255), nullable=True)


class FotoTriaje(Base):
    """Almacena el contenido de la fotografía clínica cuando se guarda en la base."""

    __tablename__ = "fotos_triaje"
    historial_id = Column(
        Integer,
        ForeignKey("historial_clinico.id", ondelete="CASCADE"),
        primary_key=True,
    )
    contenido = Column(LargeBinary, nullable=False)
    tipo = Column(String(30), nullable=False)


class Vacunacion(Base):
    """Registra datos de programación o aplicación de una dosis."""

    __tablename__ = "vacunaciones"
    id = Column(Integer, primary_key=True, index=True)
    paciente_id = Column(Integer, ForeignKey("pacientes.id", ondelete="CASCADE"))
    nombre_vacuna = Column(String(100), nullable=False)
    fecha_programada = Column(DateTime(timezone=True))
    estado = Column(String(20), default="programada")
    fecha_aplicada = Column(DateTime(timezone=True))
    lote = Column(String(50))
    notas = Column(Text)
    archivada_en = Column(DateTime(timezone=True))

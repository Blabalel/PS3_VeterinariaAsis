"""Contrato exclusivo para el alta conjunta desde el panel clínico."""

from typing import Annotated

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StringConstraints,
    field_validator,
)

from app.schemas.schemas import PacienteResponse
from app.schemas.validaciones import (
    Correo,
    Nacimiento,
    Nombre,
    Peso,
    Telefono,
    validar_clave,
)


# Información necesaria para crear un tutor junto a su mascota.
class NuevoTutor(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nombre: Nombre = Field(min_length=2)
    email: Correo
    password: SecretStr = Field(min_length=8, max_length=128)
    telefono: Telefono | None = None
    direccion: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] | None
    ) = None

    _validar_clave = field_validator("password")(validar_clave)


# Datos de la mascota en el registro conjunto.
class NuevoPaciente(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    nombre: Nombre
    especie: str = Field(min_length=1, max_length=50)
    raza: str | None = Field(default=None, max_length=50)
    fecha_nacimiento: Nacimiento | None = None
    sexo: str | None = Field(default=None, max_length=10)
    peso_kg: Peso | None = None
    alergias: str | None = Field(default=None, max_length=2000)


# Solicitud que agrupa al tutor y a la mascota.
class RegistroPacienteCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tutor: NuevoTutor
    paciente: NuevoPaciente


# Datos del tutor que se devuelven al confirmar el registro conjunto.
class TutorRegistrado(BaseModel):
    id: int
    nombre: str
    email: str
    telefono: str | None = None
    direccion: str | None = None


# Ficha registrada con el tutor asociado.
class RegistroPacienteResponse(PacienteResponse):
    tutor: TutorRegistrado

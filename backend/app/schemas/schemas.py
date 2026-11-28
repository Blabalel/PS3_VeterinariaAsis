"""Contratos de entrada y salida de la API y sus validaciones comunes."""

from datetime import date, datetime
from typing import Annotated, Any, Dict, Literal, Optional

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StrictBool,
    StringConstraints,
    field_validator,
)

from app.schemas.validaciones import (
    Correo,
    Nacimiento,
    Nombre,
    Peso,
    Telefono,
    validar_clave,
)


# --- AUTH ---
# Credenciales que acepta el inicio de sesión.
class LoginRequest(BaseModel):
    email: Correo
    password: str


# Datos de sesión que reciben el panel y la app móvil.
class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    usuario: dict


# --- USUARIO ---
# Identidad común a los modelos de usuario.
class UsuarioBase(BaseModel):
    nombre: str
    email: str
    rol: str


# Datos requeridos al crear una cuenta.
class UsuarioCreate(UsuarioBase):
    nombre: Nombre = Field(min_length=2)
    email: Correo
    rol: Literal["tutor", "veterinario", "admin"]
    password: SecretStr = Field(min_length=8, max_length=128)

    _validar_clave = field_validator("password")(validar_clave)


# Datos de usuario que pueden devolverse a un cliente.
class UsuarioResponse(UsuarioBase):
    id: int
    telefono: Optional[str] = None
    direccion: Optional[str] = None
    fecha_registro: datetime

    class Config:
        from_attributes = True


# Campos editables del contacto del tutor.
class TutorContactoUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    nombre: Nombre | None = Field(default=None, min_length=2)
    email: Correo | None = None
    telefono: Telefono | None = None
    direccion: str | None = Field(default=None, max_length=255)

    @field_validator("nombre", "email")
    @classmethod
    def validar_dato_obligatorio(cls, valor: str | None) -> str:
        if valor is None:
            raise ValueError("Completa este campo.")
        return valor


# --- PACIENTE ---
# Campos compartidos por las fichas de paciente.
class PacienteBase(BaseModel):
    nombre: str
    especie: str
    raza: Optional[str] = None
    fecha_nacimiento: Optional[date] = None
    sexo: Optional[str] = None
    peso_kg: Optional[float] = None
    alergias: Optional[str] = None
    foto_url: Optional[str] = None
    tutor_id: int


Especie = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)
]


# Edición parcial de la ficha. Los campos omitidos se conservan.
class PacienteUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    nombre: Nombre | None = None
    especie: Especie | None = None
    raza: str | None = Field(default=None, max_length=50)
    fecha_nacimiento: Nacimiento | None = None
    sexo: str | None = Field(default=None, max_length=10)
    peso_kg: Peso | None = None
    alergias: str | None = Field(default=None, max_length=2000)
    foto_url: str | None = Field(default=None, max_length=255)

    @field_validator("nombre", "especie")
    @classmethod
    def sin_nulos(cls, valor: str | None) -> str:
        if valor is None:
            raise ValueError("Este campo no puede quedar vacío.")
        return valor


# Alta de ficha con los datos que deben enviarse al registrarla.
class PacienteCreate(PacienteUpdate):
    nombre: Nombre
    especie: Especie
    tutor_id: int = Field(gt=0, le=2147483647)


# Operación de archivo o restauración para la ficha.
class ArchivoPacienteRequest(BaseModel):
    archivado: StrictBool


# Ficha que devuelve la API, con su identificador y estado de archivo.
class PacienteResponse(PacienteBase):
    id: int
    fecha_registro: datetime
    tutor_nombre: Optional[str] = None

    class Config:
        from_attributes = True


# --- HISTORIAL CLÍNICO ---
# Datos comunes de una consulta clínica.
class HistorialBase(BaseModel):
    paciente_id: int
    veterinario_id: Optional[int] = None
    motivo: str
    diagnostico_preliminar: Optional[str] = None
    nivel_gravedad: Optional[str] = None
    notas_adicionales: Optional[str] = None
    respuestas: Optional[Dict[str, Any]] = {}
    puntaje_riesgo: Optional[int] = None  # Soporta None para casos insuficientes
    foto_url: Optional[str] = None


# Datos de un caso nuevo que guarda el servicio clínico.
class HistorialCreate(HistorialBase):
    pass


# Consulta clínica en el formato de lectura.
class HistorialResponse(HistorialBase):
    id: int
    fecha_consulta: datetime
    estado: str
    revisado: bool
    notas_veterinario: Optional[str] = None

    class Config:
        from_attributes = True


# Datos de un caso para la cola clínica del panel.
class HistorialPendienteResponse(BaseModel):
    id: int
    paciente_id: int
    paciente_nombre: str
    especie: str
    tutor_nombre: str
    motivo: str
    respuestas: Dict[str, Any]
    puntaje_riesgo: Optional[int] = None  # Soporta None para casos insuficientes
    nivel_gravedad: str
    fecha_consulta: datetime
    foto_url: Optional[str] = None
    notas_veterinario: Optional[str] = None
    estado: str
    revisado: bool


# Datos que completa el veterinario al revisar el caso.
class RevisarHistorialRequest(BaseModel):
    estado: Literal["revisado"] = "revisado"
    notas_veterinario: str = Field(max_length=2000)


# --- VACUNACIÓN ---
# Campos compartidos para representar una dosis.
class VacunacionBase(BaseModel):
    paciente_id: int
    nombre_vacuna: str
    fecha_programada: Optional[datetime] = None
    estado: Optional[str] = "programada"
    fecha_aplicada: Optional[datetime] = None
    lote: Optional[str] = None
    notas: Optional[str] = None


EstadoVacuna = Literal["programada", "aplicada", "cancelada"]
NombreVacuna = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]


# Cambios parciales permitidos en una dosis.
class VacunacionUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    nombre_vacuna: NombreVacuna | None = None
    fecha_programada: datetime | None = None
    estado: EstadoVacuna | None = None
    fecha_aplicada: datetime | None = None
    lote: str | None = Field(default=None, max_length=50)
    notas: str | None = Field(default=None, max_length=1000)

    @field_validator("nombre_vacuna", "estado")
    @classmethod
    def sin_nulos(cls, valor: str | None) -> str:
        if valor is None:
            raise ValueError("Este campo no puede quedar vacío.")
        return valor

    @field_validator("nombre_vacuna")
    @classmethod
    def validar_nombre_vacuna(cls, valor: str) -> str:
        if not any(letra.isalpha() for letra in valor) or not valor.isprintable():
            raise ValueError("Introduce un nombre de vacuna que contenga letras.")
        return valor


# Alta de dosis con identificación de paciente y vacuna.
class VacunacionCreate(VacunacionUpdate):
    paciente_id: int = Field(gt=0, le=2147483647)
    nombre_vacuna: NombreVacuna
    estado: EstadoVacuna = "programada"


# Dosis guardada con identificador para operaciones posteriores.
class VacunacionResponse(VacunacionBase):
    id: int

    class Config:
        from_attributes = True

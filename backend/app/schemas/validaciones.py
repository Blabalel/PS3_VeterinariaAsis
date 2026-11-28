"""Validaciones compartidas por los formularios y las rutas de escritura."""

import re
from datetime import date, datetime, timedelta, timezone
from typing import Annotated
from unicodedata import category

from pydantic import AfterValidator, Field, SecretStr, StringConstraints

ZONA_CLINICA = timezone(timedelta(hours=-4))

_DOMINIO = r"[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?"
_CORREO = re.compile(rf"([^\s@]+)@{_DOMINIO}(?:\.{_DOMINIO})+")
_SEPARADORES_NOMBRE = re.compile(r"[ '’-]+")


def normalizar_correo(valor: str) -> str:
    """Limpia y valida el correo antes de usarlo como identificador."""
    correo = _CORREO.fullmatch(valor)
    if (
        not correo
        or correo[1].startswith(".")
        or correo[1].endswith(".")
        or ".." in correo[1]
    ):
        raise ValueError("Introduce un correo electrónico válido.")
    return valor.lower()


def validar_nombre(valor: str) -> str:
    """Valida los caracteres admitidos en el nombre de persona o mascota."""
    for parte in _SEPARADORES_NOMBRE.split(valor):
        if (
            not parte
            or not parte[0].isalpha()
            or not all(
                letra.isalpha() or category(letra).startswith("M") for letra in parte
            )
        ):
            raise ValueError(
                "Usa solo letras, espacios, guiones o apóstrofes en el nombre."
            )
    return valor


def validar_telefono(valor: str) -> str | None:
    """Normaliza el contacto opcional y comprueba sus dígitos."""
    if not valor:
        return None
    if (
        not re.fullmatch(r"\+?[0-9 ()-]+", valor)
        or not 7 <= sum(c.isdigit() for c in valor) <= 15
    ):
        raise ValueError(
            "Introduce un teléfono de 7 a 15 dígitos con un formato válido."
        )
    return valor


def validar_clave(valor: SecretStr) -> SecretStr:
    """Verifica que la contraseña tenga la longitud mínima requerida."""
    if not valor.get_secret_value().strip():
        raise ValueError(
            "La contraseña debe incluir algún carácter distinto de un espacio."
        )
    return valor


def fecha_clinica(valor: datetime) -> date:
    """Convierte una marca de tiempo a la fecha del calendario de la clínica."""
    return valor.astimezone(ZONA_CLINICA).date() if valor.tzinfo else valor.date()


def hoy_clinica() -> date:
    """Devuelve el día corriente en la zona horaria de la clínica."""
    return datetime.now(ZONA_CLINICA).date()


def validar_nacimiento(valor: date) -> date:
    """Comprueba que la fecha de nacimiento no esté en el futuro."""
    if valor > hoy_clinica():
        raise ValueError("La fecha de nacimiento no puede ser futura.")
    return valor


Correo = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=100),
    AfterValidator(normalizar_correo),
]
Nombre = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=100),
    AfterValidator(validar_nombre),
]
Telefono = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=30),
    AfterValidator(validar_telefono),
]
Nacimiento = Annotated[date, AfterValidator(validar_nacimiento)]
Peso = Annotated[float, Field(strict=True, gt=0, allow_inf_nan=False)]

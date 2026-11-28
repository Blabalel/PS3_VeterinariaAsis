"""Servicio de triaje clínico para calcular prioridad de casos veterinarios."""

import json

PUNTAJE_APETITO = {"normal": 0, "reducido": 10, "no_come": 20}
PUNTAJE_ACTIVIDAD = {"activo": 0, "aletargado": 15, "inmovil": 30}


def _puntaje_temperatura(valor) -> int | None:
    if not isinstance(valor, (str, int, float)) or isinstance(valor, bool):
        return None
    try:
        temperatura = float(str(valor).replace(",", "."))
    except ValueError:
        return None
    if not 30 <= temperatura <= 45:
        return None
    if temperatura >= 40:
        return 30
    if temperatura >= 39.5:
        return 15
    return 0


def calcular_triaje(respuestas: dict | str) -> tuple[int | None, str]:
    """Calcula la prioridad únicamente con respuestas clínicas válidas."""
    if isinstance(respuestas, str):
        try:
            respuestas = json.loads(respuestas)
        except json.JSONDecodeError:
            return None, "insuficiente"
    if not isinstance(respuestas, dict):
        return None, "insuficiente"

    sangrado = respuestas.get("sangrado_activo")
    dolor = respuestas.get("dolor_al_tacto")
    apetito = respuestas.get("apetito")
    actividad = respuestas.get("actividad")
    puntajes = (
        40 * sangrado if isinstance(sangrado, bool) else None,
        15 * dolor if isinstance(dolor, bool) else None,
        PUNTAJE_APETITO.get(apetito) if isinstance(apetito, str) else None,
        PUNTAJE_ACTIVIDAD.get(actividad) if isinstance(actividad, str) else None,
        _puntaje_temperatura(respuestas.get("temperatura_c")),
    )
    validos = [puntaje for puntaje in puntajes if puntaje is not None]
    if len(validos) < 2:
        return None, "insuficiente"

    puntaje = sum(validos)
    if puntaje >= 60:
        return puntaje, "critica"
    if puntaje >= 30:
        return puntaje, "moderada"
    return puntaje, "leve"

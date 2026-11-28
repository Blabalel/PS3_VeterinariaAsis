"""Rutas de gestión de vacunación."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, paciente_accesible, require_roles
from app.crud import crud_vacunacion
from app.models import models
from app.schemas import schemas

router = APIRouter()


@router.get("/vacunacion/alertas")
def listar_alertas_vacunacion(
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Devuelve las dosis pendientes que alimentan las alertas.
    """
    return crud_vacunacion.obtener_alertas(db)


@router.get("/vacunacion/calendario")
def listar_calendario(
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Devuelve las dosis necesarias para construir el calendario.
    """
    return crud_vacunacion.obtener_calendario(db)


@router.get("/vacunacion/paciente/{paciente_id}")
def listar_vacunas(
    paciente_id: int,
    incluir_archivadas: bool = False,
    db: Session = Depends(get_db),
    usuario: models.Usuario = Depends(get_current_user),
):
    """
    \f
    Lista las dosis del paciente indicado y respeta el filtro de archivo.
    """
    paciente_accesible(db, paciente_id, usuario)
    if incluir_archivadas and usuario.rol == "tutor":
        raise HTTPException(
            status_code=403, detail="No tienes acceso al archivo de vacunación."
        )
    vacunas = crud_vacunacion.obtener_vacunas_paciente(
        db, paciente_id, incluir_archivadas=incluir_archivadas
    )
    return {"items": vacunas}


@router.post("/vacunacion/", response_model=schemas.VacunacionResponse)
def crear_vacuna(
    datos: schemas.VacunacionCreate,
    db: Session = Depends(get_db),
    usuario: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Registra una nueva dosis después de validar su estado y fechas.
    """
    paciente = paciente_accesible(db, datos.paciente_id, usuario, bloquear=True)
    if paciente.archivado_en is not None:
        raise HTTPException(status_code=409, detail="El paciente está archivado.")
    try:
        return crud_vacunacion.crear_vacuna(db, datos)
    except crud_vacunacion.VacunaInvalida as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.patch("/vacunacion/{vacuna_id}")
def actualizar_vacuna(
    vacuna_id: int,
    datos: schemas.VacunacionUpdate,
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Aplica los cambios de una dosis si su estado permite la transición.
    """
    try:
        vacuna = crud_vacunacion.actualizar_vacuna(db, vacuna_id, datos)
    except crud_vacunacion.VacunaInvalida as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except crud_vacunacion.VacunaEnConflicto as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    if not vacuna:
        raise HTTPException(status_code=404, detail="Vacuna no encontrada")
    return crud_vacunacion.serializar_vacuna(vacuna)


@router.delete("/vacunacion/{vacuna_id}")
def eliminar_vacuna(
    vacuna_id: int,
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Archiva una dosis conservando su registro en la base de datos.
    """
    try:
        vacuna = crud_vacunacion.eliminar_vacuna(db, vacuna_id)
    except crud_vacunacion.VacunaEnConflicto as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    if not vacuna:
        raise HTTPException(status_code=404, detail="Vacuna no encontrada")
    return {"mensaje": "Vacuna archivada correctamente."}


@router.patch("/vacunacion/{vacuna_id}/restaurar")
def restaurar_vacuna(
    vacuna_id: int,
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Vuelve a mostrar una dosis archivada.
    """
    try:
        vacuna = crud_vacunacion.cambiar_archivo_vacuna(db, vacuna_id, archivada=False)
    except crud_vacunacion.VacunaEnConflicto as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    if not vacuna:
        raise HTTPException(status_code=404, detail="Vacuna no encontrada")
    return crud_vacunacion.serializar_vacuna(vacuna)

"""Rutas de gestión de pacientes."""

from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import (
    get_current_user,
    get_db,
    paciente_accesible,
    paciente_detalle,
    require_roles,
)
from app.crud import crud_historial, crud_paciente
from app.models import models
from app.schemas import schemas
from app.schemas.registro_paciente import (
    RegistroPacienteCreate,
    RegistroPacienteResponse,
)
from app.services.registro_paciente_service import (
    CorreoTutorExistente,
    RegistroNoDisponible,
    registrar_paciente_con_tutor,
)

router = APIRouter()


@router.post(
    "/pacientes/registro-con-tutor",
    response_model=RegistroPacienteResponse,
    status_code=201,
)
def registrar_con_tutor(
    datos: RegistroPacienteCreate,
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Crea al tutor y al paciente en la misma operación.
    """
    try:
        paciente = registrar_paciente_con_tutor(db, datos)
    except CorreoTutorExistente:
        raise HTTPException(
            status_code=409,
            detail="Este correo ya está registrado. Revisa el correo del tutor antes de volver a guardar. No se creó otro paciente ni tutor.",
        )
    except RegistroNoDisponible:
        raise HTTPException(
            status_code=503,
            detail="No se pudo completar el registro conjunto. Reintenta cuando se restablezca la conexión.",
        )
    resultado = paciente_detalle(db, paciente)
    resultado["tutor_nombre"] = resultado["tutor"]["nombre"]
    return resultado


@router.post("/pacientes/", response_model=schemas.PacienteResponse)
def registrar_paciente(
    paciente: schemas.PacienteCreate,
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Registra un paciente con el tutor que corresponda a la sesión.
    """
    tutor = db.get(models.Usuario, paciente.tutor_id)
    if not tutor or tutor.rol != "tutor":
        raise HTTPException(status_code=422, detail="Selecciona un tutor registrado.")
    return crud_paciente.crear_paciente(db=db, paciente=paciente)


@router.get("/pacientes/")
def listar_pacientes(
    tutor_id: Optional[int] = None,
    estado: Literal["activos", "archivados"] = "activos",
    skip: int = 0,
    limit: int = 500,
    db: Session = Depends(get_db),
    usuario: models.Usuario = Depends(require_roles("tutor", "veterinario", "admin")),
):
    """
    \f
    Filtra las fichas visibles según el rol, su estado y los parámetros de consulta.
    """
    paciente, tutor = models.Paciente, models.Usuario
    consulta = db.query(paciente, tutor.nombre).outerjoin(
        tutor, paciente.tutor_id == tutor.id
    )
    if usuario.rol == "tutor":
        if estado == "archivados":
            raise HTTPException(
                status_code=403, detail="No tienes acceso al archivo de pacientes."
            )
        if tutor_id is not None and tutor_id != usuario.id:
            raise HTTPException(
                status_code=403,
                detail="No tienes acceso a los pacientes de otro tutor.",
            )
        tutor_id = usuario.id
    if tutor_id is not None:
        consulta = consulta.filter(models.Paciente.tutor_id == tutor_id)
    if estado == "archivados":
        consulta = consulta.filter(models.Paciente.archivado_en.is_not(None))
    else:
        consulta = consulta.filter(models.Paciente.archivado_en.is_(None))
    pacientes = consulta.order_by(models.Paciente.id).offset(skip).limit(limit).all()

    resultados = []
    for ficha, tutor_nombre in pacientes:
        resultados.append(
            {
                "id": ficha.id,
                "tutor_id": ficha.tutor_id,
                "nombre": ficha.nombre,
                "especie": ficha.especie,
                "raza": ficha.raza,
                "sexo": ficha.sexo,
                "fecha_registro": ficha.fecha_registro,
                "archivado_en": ficha.archivado_en,
                "tutor_nombre": tutor_nombre or "Tutor Desconocido",
            }
        )
    return resultados


@router.get("/pacientes/conteo")
def contar_pacientes_activos(
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Cuenta las fichas activas que corresponden a la consulta.
    """
    total = (
        db.query(models.Paciente).filter(models.Paciente.archivado_en.is_(None)).count()
    )
    return {"total": total}


@router.get("/pacientes/{paciente_id}")
def obtener_paciente(
    paciente_id: int,
    db: Session = Depends(get_db),
    usuario: models.Usuario = Depends(get_current_user),
):
    """
    \f
    Busca la ficha correspondiente al identificador del paciente.
    """
    return paciente_detalle(db, paciente_accesible(db, paciente_id, usuario))


@router.patch("/pacientes/{paciente_id}/archivo")
def cambiar_archivo_paciente(
    paciente_id: int,
    datos: schemas.ArchivoPacienteRequest,
    db: Session = Depends(get_db),
    usuario: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Archiva o restaura la ficha según la operación solicitada.
    """
    paciente = paciente_accesible(db, paciente_id, usuario, bloquear=True)
    if datos.archivado and paciente.archivado_en is None:
        pendiente = (
            db.query(models.HistorialClinico.id)
            .filter(
                models.HistorialClinico.paciente_id == paciente_id,
                *crud_historial.casos_sin_revisar(),
            )
            .first()
        )
        if pendiente:
            raise HTTPException(
                status_code=409,
                detail="Revisa los triajes pendientes de este paciente antes de archivarlo.",
            )
        paciente.archivado_en = datetime.now(timezone.utc)
    elif not datos.archivado:
        paciente.archivado_en = None
    db.commit()
    return paciente_detalle(db, paciente)


@router.patch("/pacientes/{paciente_id}")
def actualizar_paciente(
    paciente_id: int,
    datos: schemas.PacienteUpdate,
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Aplica a la ficha los campos enviados para su modificación.
    """
    paciente = crud_paciente.actualizar_paciente(db, paciente_id, datos)
    if not paciente:
        raise HTTPException(status_code=404, detail="Paciente no encontrado")
    return paciente_detalle(db, paciente)

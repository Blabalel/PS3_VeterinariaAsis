"""Rutas de gestión de usuarios."""

from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_roles
from app.crud import crud_usuario
from app.models import models
from app.schemas import schemas

router = APIRouter()


@router.post("/usuarios/", response_model=schemas.UsuarioResponse)
def registrar_usuario(
    usuario: schemas.UsuarioCreate,
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("admin")),
):
    """
    \f
    Crea un usuario con los datos permitidos mediante este registro.
    """
    try:
        return crud_usuario.crear_usuario(db=db, usuario=usuario)
    except crud_usuario.CorreoUsuarioExistente as error:
        raise HTTPException(
            status_code=409, detail="Este correo ya está registrado."
        ) from error


@router.get("/usuarios/", response_model=List[schemas.UsuarioResponse])
def listar_usuarios(
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("admin")),
):
    """
    \f
    Lista las cuentas dentro de los límites de paginación.
    """
    return crud_usuario.obtener_usuarios(db, skip=skip, limit=limit)


@router.patch("/usuarios/{usuario_id}", response_model=schemas.UsuarioResponse)
def actualizar_contacto_tutor(
    usuario_id: int,
    datos: schemas.TutorContactoUpdate,
    db: Session = Depends(get_db),
    _: models.Usuario = Depends(require_roles("veterinario", "admin")),
):
    """
    \f
    Actualiza la información de contacto del tutor.
    """
    try:
        usuario = crud_usuario.actualizar_contacto(db, usuario_id, datos)
    except crud_usuario.CorreoUsuarioExistente as error:
        raise HTTPException(
            status_code=409,
            detail={
                "campo": "email",
                "mensaje": "Este correo ya está registrado. Usa otro correo.",
            },
        ) from error
    if not usuario:
        raise HTTPException(status_code=404, detail="Tutor no encontrado")
    return usuario

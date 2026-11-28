"""Operaciones de persistencia de usuarios y sus datos de contacto."""

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import models
from app.schemas import schemas


class CorreoUsuarioExistente(ValueError):
    """Indica que el correo ya está asignado a una cuenta."""

    pass


def correo_en_uso(db: Session, correo: str, *, excluir: int | None = None) -> bool:
    """Comprueba si otra cuenta usa la dirección de correo indicada."""
    consulta = db.query(models.Usuario.id).filter(
        func.lower(models.Usuario.email) == correo
    )
    if excluir is not None:
        consulta = consulta.filter(models.Usuario.id != excluir)
    return consulta.first() is not None


def crear_usuario(db: Session, usuario: schemas.UsuarioCreate):
    """Crea la cuenta y almacena la contraseña como hash."""
    if correo_en_uso(db, usuario.email):
        raise CorreoUsuarioExistente()
    db_usuario = models.Usuario(
        nombre=usuario.nombre,
        email=usuario.email,
        password_hash=hash_password(usuario.password.get_secret_value()),
        rol=usuario.rol,
    )
    db.add(db_usuario)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if correo_en_uso(db, usuario.email):
            raise CorreoUsuarioExistente() from error
        raise
    db.refresh(db_usuario)
    return db_usuario


def obtener_usuarios(db: Session, skip: int = 0, limit: int = 100):
    """Consulta un tramo de cuentas usando desplazamiento y límite."""
    return db.query(models.Usuario).offset(skip).limit(limit).all()


def obtener_usuario(db: Session, usuario_id: int):
    """Busca una cuenta a partir de su identificador."""
    return db.query(models.Usuario).filter(models.Usuario.id == usuario_id).first()


def actualizar_contacto(
    db: Session, usuario_id: int, datos: schemas.TutorContactoUpdate
):
    """Persiste los datos de contacto que se enviaron en la edición."""
    usuario = obtener_usuario(db, usuario_id)
    if not usuario or usuario.rol != "tutor":
        return None
    cambios = datos.model_dump(exclude_unset=True)
    correo = cambios.get("email")
    if correo and correo_en_uso(db, correo, excluir=usuario_id):
        raise CorreoUsuarioExistente()
    for campo, valor in cambios.items():
        setattr(usuario, campo, valor)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if correo and correo_en_uso(db, correo, excluir=usuario_id):
            raise CorreoUsuarioExistente() from error
        raise
    db.refresh(usuario)
    return usuario

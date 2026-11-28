"""Punto de entrada principal de la API Veterinaria."""

from pathlib import Path

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.api import router
from app.core.config import settings
from app.db.database import engine
from app.db.init_schema import initialize_schema
from app.services.triage_photos import check_photo_storage

if settings.initialize_db_on_start:
    initialize_schema()

app = FastAPI(title="API Veterinaria CNN")

# Permite probar el panel y la app Flutter desde otro origen (por ejemplo,
# `flutter run -d chrome`, que sirve la app en http://localhost:<puerto>).
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def avoid_stale_frontend_cache(request, call_next):
    """Evita que el navegador conserve módulos antiguos del panel tras un cambio."""
    response = await call_next(request)
    path = request.url.path
    if path in {"/", "/login", "/login.html"} or path.endswith(
        (".js", ".css", ".html")
    ):
        response.headers["Cache-Control"] = (
            "no-store, no-cache, must-revalidate, max-age=0"
        )
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response


# Rutas de archivos estáticos - frontend está en la raíz del proyecto (dos niveles arriba de app/)
BASE_DIR = Path(__file__).resolve().parents[2]  # project root (PS3_VeterinariaAsis/)
FRONTEND_DIR = BASE_DIR / "frontend"
app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")
app.mount("/css", StaticFiles(directory=FRONTEND_DIR / "css"), name="frontend-css")
app.mount("/js", StaticFiles(directory=FRONTEND_DIR / "js"), name="frontend-js")
app.mount(
    "/assets", StaticFiles(directory=FRONTEND_DIR / "assets"), name="frontend-assets"
)
app.mount(
    "/vendor", StaticFiles(directory=FRONTEND_DIR / "vendor"), name="frontend-vendor"
)


@app.get("/health", include_in_schema=False)
@app.get("/api/health", include_in_schema=False)
def health():
    """
    \f
    Devuelve el estado básico del proceso de la API.
    """
    return {"status": "ok", "service": "veterinaria-api"}


@app.get("/ready", include_in_schema=False)
def ready():
    """
    \f
    Comprueba que la base de datos y el almacenamiento estén disponibles.
    """
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1 FROM historial_clinico LIMIT 1"))
        check_photo_storage()
    except (SQLAlchemyError, BotoCoreError, ClientError) as exc:
        raise HTTPException(
            status_code=503, detail="Dependencias no disponibles."
        ) from exc
    return {"status": "ready"}


@app.get("/.well-known/appspecific/com.chrome.devtools.json", include_in_schema=False)
def chrome_devtools_workspace():
    # Chrome DevTools consulta esta ruta al inspeccionar el panel.
    # Responder 204 evita un 404 ruidoso en los logs.
    """
    \f
    Responde a la consulta automática de las herramientas de Chrome.
    """
    return Response(status_code=204)


# Incluye las rutas bajo el prefijo /api
app.include_router(router, prefix="/api")


@app.get("/")
def read_root():
    """
    \f
    Sirve el punto de entrada del panel web.
    """
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/login")
@app.get("/login.html", include_in_schema=False)
def read_login():
    """
    \f
    Sirve la página de inicio de sesión del panel.
    """
    return FileResponse(FRONTEND_DIR / "login.html")

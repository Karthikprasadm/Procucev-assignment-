from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect, text
from app.config import get_settings
from app.database import Base, engine
from app.routers import transcriptions, tts, ws

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    inspector = inspect(engine)
    cols = {col["name"] for col in inspector.get_columns("transcriptions")}
    if "is_bookmarked" not in cols:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE transcriptions ADD COLUMN is_bookmarked BOOLEAN NOT NULL DEFAULT FALSE"
                )
            )
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    lifespan=lifespan,
)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
resolved_origins = origins or ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=resolved_origins,
    allow_credentials="*" not in resolved_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(transcriptions.router)
app.include_router(tts.router)
app.include_router(ws.router)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {
        "status": "ok",
        "model": settings.whisper_model_size,
        "database": "postgresql" if "postgres" in settings.database_url else "sqlite",
    }


static_dir = Path(__file__).resolve().parent.parent / "static"
if static_dir.exists():
    static_root = static_dir.resolve()
    assets_dir = static_root / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = (static_root / full_path).resolve()
        if full_path and candidate.is_relative_to(static_root) and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(static_root / "index.html")

import os
import sys
import threading
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import uvicorn  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from sqlalchemy import inspect, text  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.main import app as fastapi_app  # noqa: E402
from app.stt_service import stt_service  # noqa: E402


def _init_db() -> None:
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


def _build_app():
    try:
        import gradio as gr  # type: ignore
        import spaces  # type: ignore

        @spaces.GPU
        def _gpu_status() -> str:
            return "HONU STT & TTS Backend Ready"

        with gr.Blocks(title="HONU Backend") as demo:
            gr.Markdown("# HONU Speech Studio Backend\nAPI running at `/api/health` and `/ws/transcribe`.")
            btn = gr.Button("Status")
            out = gr.Textbox(label="Runtime")
            btn.click(_gpu_status, outputs=out)

        gradio_app = gr.mount_gradio_app(FastAPI(), demo, path="/")

        async def asgi_router(scope, receive, send):
            if scope["type"] != "lifespan" and scope.get("path", "").startswith(("/api/", "/ws/")):
                return await fastapi_app(scope, receive, send)
            return await gradio_app(scope, receive, send)

        return asgi_router
    except ImportError:
        return fastapi_app


def _warmup_stt() -> None:
    try:
        stt_service.get_model()
    except Exception:
        pass


if __name__ == "__main__":
    _init_db()
    # Warm up Whisper in background so port 7860 binds immediately for HF Spaces
    threading.Thread(target=_warmup_stt, daemon=True).start()
    asgi_app = _build_app()
    default_port = 7861 if "spaces" in sys.modules else 7860
    port = int(os.environ.get("GRADIO_SERVER_PORT") or os.environ.get("PORT") or default_port)
    uvicorn.run(asgi_app, host="0.0.0.0", port=port)

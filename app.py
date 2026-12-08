import os
import sys
import threading
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

try:
    import spaces  # type: ignore

    @spaces.GPU
    def _zerogpu_health() -> str:
        return "ok"
except ImportError:
    pass

import uvicorn  # noqa: E402
from app.stt_service import stt_service  # noqa: E402


def _warmup_stt() -> None:
    try:
        stt_service.get_model()
    except Exception:
        pass


if __name__ == "__main__":
    # Warm up Whisper in background so port 7860 binds immediately for HF Spaces
    threading.Thread(target=_warmup_stt, daemon=True).start()
    port = int(os.environ.get("PORT", 7860))
    uvicorn.run("app.main:app", host="0.0.0.0", port=port)

from fastapi.testclient import TestClient

from app.main import app
from app.tts_service import tts_service


def test_tts_voice_selection():
    assert tts_service.pick_voice_name("Hello world", "auto") == "en_US-lessac-medium"
    assert tts_service.pick_voice_name("नमस्ते दुनिया", "auto") == "hi_IN-rohan-medium"
    assert tts_service.pick_voice_name("Hello", "hi") == "hi_IN-rohan-medium"
    assert tts_service.pick_voice_name("नमस्ते", "en") == "en_US-lessac-medium"


def test_tts_endpoint_and_validation(monkeypatch):
    monkeypatch.setattr(
        tts_service,
        "synthesize_wav",
        lambda text, language="auto": b"RIFFfakewav",
    )

    with TestClient(app) as client:
        ok_res = client.post(
            "/api/tts",
            json={"text": "Namaste team", "language": "auto"},
        )
        assert ok_res.status_code == 200
        assert ok_res.headers["content-type"] == "audio/wav"
        assert ok_res.content == b"RIFFfakewav"

        blank_res = client.post(
            "/api/tts",
            json={"text": "   ", "language": "auto"},
        )
        assert blank_res.status_code == 422

        long_ok = client.post(
            "/api/tts",
            json={"text": "a" * 2500, "language": "en"},
        )
        assert long_ok.status_code == 200

        too_long = client.post(
            "/api/tts",
            json={"text": "a" * 5001, "language": "en"},
        )
        assert too_long.status_code == 422

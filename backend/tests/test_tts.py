from fastapi.testclient import TestClient

from app.main import app
from app.tts_service import tts_service


def test_tts_voice_selection():
    assert tts_service.pick_voice_name("Hello world", "auto") == "en_US-lessac-medium"
    assert tts_service.pick_voice_name("नमस्ते दुनिया", "auto") == "hi_IN-rohan-medium"
    assert tts_service.pick_voice_name("Hello", "hi") == "hi_IN-rohan-medium"
    assert tts_service.pick_voice_name("नमस्ते", "en") == "en_US-lessac-medium"
    assert tts_service.pick_neural_voice("Hello world", "en") == "en-IN-NeerjaNeural"
    assert tts_service.pick_neural_voice("नमस्ते I am good", "en") == "hi-IN-SwaraNeural"
    assert tts_service.pick_neural_voice("Hello", "hinglish") == "hi-IN-SwaraNeural"


def test_tts_endpoint_and_validation(monkeypatch):
    async def fake_neural(text: str, language: str = "auto") -> tuple[bytes, str]:
        return b"ID3fakemp3", "audio/mpeg"

    monkeypatch.setattr(tts_service, "synthesize_speech_async", fake_neural)

    with TestClient(app) as client:
        ok_res = client.post(
            "/api/tts",
            json={"text": "Namaste team", "language": "auto"},
        )
        assert ok_res.status_code == 200
        assert ok_res.headers["content-type"] == "audio/mpeg"
        assert ok_res.content == b"ID3fakemp3"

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

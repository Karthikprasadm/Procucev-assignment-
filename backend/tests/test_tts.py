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
    import edge_tts

    class FakeCommunicate:
        def __init__(self, text: str, voice: str):
            self.text = text
            self.voice = voice

        async def stream(self):
            yield {"type": "audio", "data": b"ID3fake"}
            yield {"type": "WordBoundary", "data": None}
            yield {"type": "audio", "data": b"mp3"}

    monkeypatch.setattr(edge_tts, "Communicate", FakeCommunicate)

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


def test_tts_falls_back_to_piper_on_edge_failure(monkeypatch):
    import edge_tts

    class FailingCommunicate:
        def __init__(self, text: str, voice: str):
            pass

        async def stream(self):
            raise RuntimeError("edge unreachable")
            yield

    monkeypatch.setattr(edge_tts, "Communicate", FailingCommunicate)
    monkeypatch.setattr(
        tts_service,
        "synthesize_wav",
        lambda text, language="auto": b"RIFFfakewav",
    )

    with TestClient(app) as client:
        res = client.post(
            "/api/tts",
            json={"text": "Fallback test", "language": "en"},
        )
        assert res.status_code == 200
        assert res.headers["content-type"] == "audio/wav"
        assert res.content == b"RIFFfakewav"

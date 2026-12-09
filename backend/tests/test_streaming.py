import numpy as np
from fastapi.testclient import TestClient

from app.main import app
from app.stt_service import SAMPLE_RATE, StreamingSession, stt_service


def _pcm16_tone(seconds: float, amplitude: int = 5000) -> bytes:
    samples = np.full(int(SAMPLE_RATE * seconds), amplitude, dtype=np.int16)
    return samples.tobytes()


def _pcm16_silence(seconds: float) -> bytes:
    samples = np.zeros(int(SAMPLE_RATE * seconds), dtype=np.int16)
    return samples.tobytes()


def test_streaming_session_partial_cap_and_silence_finalization(monkeypatch):
    recorded_lengths: list[int] = []

    def fake_transcribe(audio: np.ndarray, language: str = "auto"):
        recorded_lengths.append(audio.size)
        return "namaste hello", "hi"

    monkeypatch.setattr(stt_service, "transcribe_pcm", fake_transcribe)

    session = StreamingSession(language="auto")

    # Feed 8s of speech in 2s chunks -> partial intervals should cap window at 6s
    for _ in range(4):
        chunks = session.add_pcm16_bytes(_pcm16_tone(2.0))
        assert len(chunks) == 1
        assert chunks[0].is_final is False
        assert chunks[0].text == "namaste hello"

    # Last partial call should be capped to 6s (96000 samples), not 8s
    assert recorded_lengths[-1] == SAMPLE_RATE * 6

    # Feed 1.2s of silence -> should finalize the full 9.2s segment
    final_chunks = session.add_pcm16_bytes(_pcm16_silence(1.2))
    assert len(final_chunks) == 1
    assert final_chunks[0].is_final is True
    assert final_chunks[0].language == "hi"
    assert recorded_lengths[-1] == int(SAMPLE_RATE * 9.2)
    assert session.duration_seconds == 9.2


def test_streaming_session_12s_cap_and_flush(monkeypatch):
    monkeypatch.setattr(
        stt_service,
        "transcribe_pcm",
        lambda audio, language="auto": ("segment text", "en"),
    )

    session = StreamingSession(language="en")
    # 12s in one shot hits the hard cap and finalizes
    chunks = session.add_pcm16_bytes(_pcm16_tone(12.0))
    assert len(chunks) == 1
    assert chunks[0].is_final is True

    # Short buffer < 0.25s flushes to None
    assert session.add_pcm16_bytes(_pcm16_tone(0.1)) == []
    assert session.flush() is None

    # >= 0.5s flushes to final
    session.add_pcm16_bytes(_pcm16_tone(0.5))
    flushed = session.flush()
    assert flushed is not None
    assert flushed.is_final is True
    assert flushed.text == "segment text"


def test_websocket_transcribe_flow(monkeypatch):
    monkeypatch.setattr(
        stt_service,
        "transcribe_pcm",
        lambda audio, language="auto": ("kal meeting hai", "hi"),
    )

    with TestClient(app) as client:
        with client.websocket_connect("/ws/transcribe?language=auto") as ws:
            connected = ws.receive_json()
            assert connected["type"] == "status"
            assert connected["message"] == "connected"

            # Non-object JSON frames should be ignored without tearing down the socket
            ws.send_text("[]")

            # Send 2.0s of audio -> triggers partial transcript
            ws.send_bytes(_pcm16_tone(2.0))
            partial = ws.receive_json()
            assert partial["type"] == "partial"
            assert partial["text"] == "kal meeting hai"
            assert partial["detected_language"] == "hi"

            # Send stop -> flushes final + sends stopped
            ws.send_json({"type": "stop"})
            final_msg = ws.receive_json()
            assert final_msg["type"] == "final"
            assert final_msg["text"] == "kal meeting hai"

            stopped_msg = ws.receive_json()
            assert stopped_msg["type"] == "stopped"
            assert stopped_msg["detected_language"] == "hi"

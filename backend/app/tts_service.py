import asyncio
import io
import logging
import re
import threading
import wave
from pathlib import Path
import edge_tts
from piper_tts import PiperVoice
from piper_tts.download_voices import download_voice
from app.config import get_settings

logger = logging.getLogger(__name__)

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")


class TTSService:
    """Thread-safe lazy singleton wrapper around open-source Piper TTS."""

    def __init__(self) -> None:
        self._voices: dict[str, PiperVoice] = {}
        self._lock = threading.Lock()

    def pick_neural_voice(self, text: str, language: str = "auto") -> str:
        if _DEVANAGARI_RE.search(text) or language in {"hi", "hinglish"}:
            return "hi-IN-SwaraNeural"
        return "en-IN-NeerjaNeural"

    async def _collect_edge_audio(self, text: str, voice: str) -> bytes:
        comm = edge_tts.Communicate(text, voice)
        chunks: list[bytes] = []
        async for msg in comm.stream():
            if msg.get("type") == "audio" and msg.get("data"):
                chunks.append(msg["data"])
        return b"".join(chunks)

    async def synthesize_speech_async(self, text: str, language: str = "auto") -> tuple[bytes, str]:
        voice = self.pick_neural_voice(text, language)
        try:
            audio_bytes = await asyncio.wait_for(
                self._collect_edge_audio(text, voice),
                timeout=10.0,
            )
            if audio_bytes:
                return audio_bytes, "audio/mpeg"
        except Exception as exc:
            logger.warning("Edge Neural TTS failed (%s), falling back to Piper TTS", exc)

        wav_bytes = await asyncio.to_thread(self.synthesize_wav, text, language)
        return wav_bytes, "audio/wav"

    def pick_voice_name(self, text: str, language: str = "auto") -> str:
        settings = get_settings()
        if language == "hi":
            return settings.tts_voice_hi
        if language == "en":
            return settings.tts_voice_en
        if _DEVANAGARI_RE.search(text):
            return settings.tts_voice_hi
        return settings.tts_voice_en

    def get_voice(self, voice_name: str) -> PiperVoice:
        if voice_name not in self._voices:
            with self._lock:
                if voice_name not in self._voices:
                    settings = get_settings()
                    voices_dir = Path(settings.tts_voices_dir)
                    voices_dir.mkdir(parents=True, exist_ok=True)
                    onnx_path = voices_dir / f"{voice_name}.onnx"
                    if not onnx_path.is_file():
                        logger.info("Downloading Piper voice %s into %s", voice_name, voices_dir)
                        download_voice(voice_name, voices_dir)
                    self._voices[voice_name] = PiperVoice.load(onnx_path)
        return self._voices[voice_name]

    def synthesize_wav(self, text: str, language: str = "auto") -> bytes:
        voice_name = self.pick_voice_name(text, language)
        voice = self.get_voice(voice_name)
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav_file:
            voice.synthesize_wav(text, wav_file)
        return buf.getvalue()


tts_service = TTSService()

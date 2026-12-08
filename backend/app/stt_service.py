import logging
import threading
from dataclasses import dataclass
import numpy as np
from faster_whisper import WhisperModel
from app.config import get_settings

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16000


@dataclass
class TranscriptChunk:
    text: str
    language: str | None
    is_final: bool


class STTService:
    """Thread-safe lazy singleton wrapper around faster-whisper."""

    def __init__(self) -> None:
        self._model: WhisperModel | None = None
        self._lock = threading.Lock()

    def get_model(self) -> WhisperModel:
        if self._model is None:
            with self._lock:
                if self._model is None:
                    settings = get_settings()
                    logger.info(
                        "Loading faster-whisper model=%s device=%s compute_type=%s",
                        settings.whisper_model_size,
                        settings.whisper_device,
                        settings.whisper_compute_type,
                    )
                    self._model = WhisperModel(
                        settings.whisper_model_size,
                        device=settings.whisper_device,
                        compute_type=settings.whisper_compute_type,
                    )
        return self._model

    def transcribe_pcm(
        self,
        audio: np.ndarray,
        language: str = "auto",
    ) -> tuple[str, str | None]:
        """Transcribe a 16kHz float32 mono numpy array."""
        if audio.size < SAMPLE_RATE * 0.25:
            return "", None

        model = self.get_model()
        lang_arg = None if language in ("auto", "", "multilingual") else language

        segments, info = model.transcribe(
            audio,
            language=lang_arg,
            beam_size=1,
            best_of=1,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 400},
            condition_on_previous_text=False,
        )
        text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
        detected = getattr(info, "language", None)
        return text, detected


stt_service = STTService()


class StreamingSession:
    """Buffers 16kHz PCM16 audio and emits partial/final multilingual transcripts."""

    def __init__(self, language: str = "auto") -> None:
        self.language = language
        self._chunks: list[np.ndarray] = []
        self._buffered_samples = 0
        self.last_transcribed_samples = 0
        self.silence_samples = 0
        self.total_samples = 0
        self.last_detected_language: str | None = None

    @property
    def duration_seconds(self) -> float:
        return round(self.total_samples / SAMPLE_RATE, 2)

    def _reset_buffer(self) -> None:
        self._chunks.clear()
        self._buffered_samples = 0
        self.last_transcribed_samples = 0
        self.silence_samples = 0

    def add_pcm16_bytes(self, data: bytes) -> list[TranscriptChunk]:
        if not data:
            return []

        pcm16 = np.frombuffer(data, dtype=np.int16)
        if pcm16.size == 0:
            return []

        chunk = pcm16.astype(np.float32) / 32768.0
        self._chunks.append(chunk)
        self._buffered_samples += chunk.size
        self.total_samples += chunk.size

        rms = float(np.sqrt(np.mean(chunk ** 2)))
        if rms < 0.012:
            self.silence_samples += chunk.size
        else:
            self.silence_samples = 0

        results: list[TranscriptChunk] = []

        # Finalize current utterance after ~1.1s of trailing silence (if >= 1.0s buffered)
        if (
            self.silence_samples >= int(SAMPLE_RATE * 1.1)
            and self._buffered_samples >= int(SAMPLE_RATE * 1.0)
        ):
            finalized = self._commit_buffer()
            if finalized:
                results.append(finalized)
            return results

        # Hard cap segment length at 12s so memory & latency stay bounded
        if self._buffered_samples >= SAMPLE_RATE * 12:
            finalized = self._commit_buffer()
            if finalized:
                results.append(finalized)
            return results

        # Emit partial transcript every ~2.0s of newly accumulated audio, capped to last 6s
        if (
            self._buffered_samples >= int(SAMPLE_RATE * 0.8)
            and (self._buffered_samples - self.last_transcribed_samples) >= int(SAMPLE_RATE * 2.0)
        ):
            audio = np.concatenate(self._chunks)
            partial_window = audio[-SAMPLE_RATE * 6 :]
            text, detected = stt_service.transcribe_pcm(partial_window, self.language)
            self.last_transcribed_samples = self._buffered_samples
            if detected:
                self.last_detected_language = detected
            if text:
                results.append(
                    TranscriptChunk(text=text, language=detected, is_final=False)
                )

        return results

    def flush(self) -> TranscriptChunk | None:
        return self._commit_buffer()

    def _commit_buffer(self) -> TranscriptChunk | None:
        if self._buffered_samples < int(SAMPLE_RATE * 0.25):
            self._reset_buffer()
            return None

        audio = np.concatenate(self._chunks)
        text, detected = stt_service.transcribe_pcm(audio, self.language)
        if detected:
            self.last_detected_language = detected

        self._reset_buffer()

        if not text:
            return None

        return TranscriptChunk(
            text=text,
            language=self.last_detected_language,
            is_final=True,
        )

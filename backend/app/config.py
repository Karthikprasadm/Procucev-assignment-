from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parent.parent
_ROOT_DIR = _BACKEND_DIR.parent


class Settings(BaseSettings):
    app_name: str = "HONU — Real-Time Multilingual Transcription"
    database_url: str = "sqlite:///./transcriptions.db"
    whisper_model_size: str = "small"
    whisper_device: str = "cpu"
    whisper_compute_type: str = "int8"
    tts_voices_dir: str = "./voices"
    tts_voice_en: str = "en_US-lessac-medium"
    tts_voice_hi: str = "hi_IN-rohan-medium"
    cors_origins: str = "*"

    model_config = SettingsConfigDict(
        env_file=(
            _ROOT_DIR / ".env",
            _ROOT_DIR / ".env.local",
            _BACKEND_DIR / ".env",
            _BACKEND_DIR / ".env.local",
        ),
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()

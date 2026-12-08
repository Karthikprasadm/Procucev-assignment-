import asyncio
from fastapi import APIRouter, Response
from pydantic import BaseModel, Field, field_validator
from app.tts_service import tts_service

router = APIRouter(prefix="/api/tts", tags=["tts"])


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    language: str = Field(default="auto", max_length=16)

    @field_validator("text", mode="before")
    @classmethod
    def strip_text(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v


@router.post("")
async def text_to_speech(payload: TTSRequest) -> Response:
    wav_bytes = await asyncio.to_thread(
        tts_service.synthesize_wav,
        payload.text,
        payload.language,
    )
    return Response(content=wav_bytes, media_type="audio/wav")

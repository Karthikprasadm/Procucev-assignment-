from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, field_validator


def _strip_if_str(value: object) -> object:
    return value.strip() if isinstance(value, str) else value


class TranscriptionCreate(BaseModel):
    title: str = Field(default="Untitled Recording", min_length=1, max_length=200)
    text: str = Field(..., min_length=1, max_length=50000)
    language: str = Field(default="auto", max_length=32)
    detected_language: str | None = Field(default=None, max_length=32)
    duration_seconds: float = Field(default=0.0, ge=0.0)
    is_bookmarked: bool = False

    @field_validator("title", "text", mode="before")
    @classmethod
    def strip_text_fields(cls, v: object) -> object:
        return _strip_if_str(v)


class TranscriptionUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    text: str | None = Field(default=None, min_length=1, max_length=50000)
    language: str | None = Field(default=None, max_length=32)
    is_bookmarked: bool | None = None

    @field_validator("title", "text", mode="before")
    @classmethod
    def strip_optional_text_fields(cls, v: object) -> object:
        return _strip_if_str(v)


class TranscriptionRead(BaseModel):
    id: int
    title: str
    text: str
    language: str
    detected_language: str | None
    duration_seconds: float
    is_bookmarked: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

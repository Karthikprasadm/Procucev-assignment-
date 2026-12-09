from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.exc import InvalidRequestError
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError
from app.database import get_db
from app.models import Transcription
from app.schemas import TranscriptionCreate, TranscriptionRead, TranscriptionUpdate

router = APIRouter(prefix="/api/transcriptions", tags=["transcriptions"])


@router.get("", response_model=list[TranscriptionRead])
def list_transcriptions(
    search: str | None = Query(default=None, description="Filter by title or transcript text"),
    language: str | None = Query(default=None, description="Filter by language"),
    bookmarked: bool | None = Query(default=None, description="Filter bookmarked items"),
    db: Session = Depends(get_db),
) -> list[Transcription]:
    stmt = select(Transcription).order_by(Transcription.created_at.desc())

    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Transcription.title.ilike(pattern),
                Transcription.text.ilike(pattern),
            )
        )

    if bookmarked is True:
        stmt = stmt.where(Transcription.is_bookmarked.is_(True))

    if language and language != "all":
        if language == "hinglish":
            stmt = stmt.where(Transcription.language.in_(["auto", "hinglish"]))
        else:
            stmt = stmt.where(
                or_(
                    Transcription.language == language,
                    Transcription.detected_language == language,
                )
            )

    return list(db.scalars(stmt).all())


@router.get("/{transcription_id}", response_model=TranscriptionRead)
def get_transcription(
    transcription_id: int,
    db: Session = Depends(get_db),
) -> Transcription:
    item = db.get(Transcription, transcription_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transcription not found",
        )
    return item


@router.post("", response_model=TranscriptionRead, status_code=status.HTTP_201_CREATED)
def create_transcription(
    payload: TranscriptionCreate,
    db: Session = Depends(get_db),
) -> Transcription:
    item = Transcription(
        title=payload.title.strip(),
        text=payload.text.strip(),
        language=payload.language,
        detected_language=payload.detected_language,
        duration_seconds=payload.duration_seconds,
        is_bookmarked=payload.is_bookmarked,
    )
    db.add(item)
    try:
        db.commit()
        db.refresh(item)
    except (InvalidRequestError, StaleDataError):
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transcription not found",
        )
    return item


@router.patch("/{transcription_id}", response_model=TranscriptionRead)
def update_transcription(
    transcription_id: int,
    payload: TranscriptionUpdate,
    db: Session = Depends(get_db),
) -> Transcription:
    item = db.get(Transcription, transcription_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transcription not found",
        )

    if payload.title is not None:
        item.title = payload.title.strip()
    if payload.text is not None:
        item.text = payload.text.strip()
    if payload.language is not None:
        item.language = payload.language
    if payload.is_bookmarked is not None:
        item.is_bookmarked = payload.is_bookmarked

    try:
        db.commit()
        db.refresh(item)
    except (InvalidRequestError, StaleDataError):
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transcription not found",
        )
    return item


@router.delete("/{transcription_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transcription(
    transcription_id: int,
    db: Session = Depends(get_db),
) -> None:
    item = db.get(Transcription, transcription_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transcription not found",
        )
    db.delete(item)
    try:
        db.commit()
    except StaleDataError:
        db.rollback()

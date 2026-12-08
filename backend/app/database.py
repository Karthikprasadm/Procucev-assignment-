from collections.abc import Generator
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from app.config import get_settings


settings = get_settings()

_raw_url = settings.database_url
if _raw_url.startswith("postgres://"):
    _database_url = _raw_url.replace("postgres://", "postgresql+psycopg://", 1)
elif _raw_url.startswith("postgresql://"):
    _database_url = _raw_url.replace("postgresql://", "postgresql+psycopg://", 1)
else:
    _database_url = _raw_url

connect_args = (
    {"check_same_thread": False}
    if _database_url.startswith("sqlite")
    else {}
)

engine = create_engine(
    _database_url,
    connect_args=connect_args,
    pool_pre_ping=True,
    pool_recycle=300,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

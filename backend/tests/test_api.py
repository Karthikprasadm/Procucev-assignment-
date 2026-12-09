import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app


@pytest.fixture()
def client():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_health_check(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"


def test_transcription_crud_and_filters(client: TestClient):
    # Create
    create_res = client.post(
        "/api/transcriptions",
        json={
            "title": "Hinglish Standup Note",
            "text": "Kal subah 10 baje meeting hai with the backend team.",
            "language": "auto",
            "detected_language": "hi",
            "duration_seconds": 6.4,
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    item_id = created["id"]
    assert created["title"] == "Hinglish Standup Note"
    assert created["detected_language"] == "hi"

    # Read list + search
    list_res = client.get("/api/transcriptions?search=meeting")
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1

    # Read single
    get_res = client.get(f"/api/transcriptions/{item_id}")
    assert get_res.status_code == 200
    assert get_res.json()["id"] == item_id

    # Update
    patch_res = client.patch(
        f"/api/transcriptions/{item_id}",
        json={"title": "Updated Standup Note", "text": "Updated transcript text."},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["title"] == "Updated Standup Note"
    assert patch_res.json()["text"] == "Updated transcript text."

    # Delete
    del_res = client.delete(f"/api/transcriptions/{item_id}")
    assert del_res.status_code == 204

    # Verify deleted
    missing_res = client.get(f"/api/transcriptions/{item_id}")
    assert missing_res.status_code == 404


def test_rejects_whitespace_only_title_and_text(client: TestClient):
    res_blank_text = client.post(
        "/api/transcriptions",
        json={"title": "Valid", "text": "   "},
    )
    assert res_blank_text.status_code == 422

    res_blank_title = client.post(
        "/api/transcriptions",
        json={"title": "   ", "text": "Valid transcript"},
    )
    assert res_blank_title.status_code == 422

    created = client.post(
        "/api/transcriptions",
        json={"title": "Valid", "text": "Valid transcript"},
    ).json()
    patch_blank = client.patch(
        f"/api/transcriptions/{created['id']}",
        json={"title": "   "},
    )
    assert patch_blank.status_code == 422

    too_long = client.post(
        "/api/transcriptions",
        json={"title": "Too Long", "text": "a" * 50001},
    )
    assert too_long.status_code == 422


def test_hinglish_and_bookmarks_filters(client: TestClient):
    t1 = client.post(
        "/api/transcriptions",
        json={
            "title": "Hinglish Note",
            "text": "Haan, main draft check kar leta hoon.",
            "language": "auto",
            "is_bookmarked": False,
        },
    ).json()
    t2 = client.post(
        "/api/transcriptions",
        json={
            "title": "English Note",
            "text": "Quarterly review summary.",
            "language": "en",
            "is_bookmarked": True,
        },
    ).json()

    hinglish_res = client.get("/api/transcriptions?language=hinglish")
    assert hinglish_res.status_code == 200
    assert [row["id"] for row in hinglish_res.json()] == [t1["id"]]

    bm_res = client.get("/api/transcriptions?bookmarked=true")
    assert bm_res.status_code == 200
    assert [row["id"] for row in bm_res.json()] == [t2["id"]]

    # Toggle bookmark on t1 via PATCH
    toggled = client.patch(
        f"/api/transcriptions/{t1['id']}",
        json={"is_bookmarked": True},
    )
    assert toggled.status_code == 200
    assert toggled.json()["is_bookmarked"] is True

    bm_res_after = client.get("/api/transcriptions?bookmarked=true")
    assert len(bm_res_after.json()) == 2


def test_concurrent_delete_during_patch_returns_404(client: TestClient, monkeypatch):
    from sqlalchemy.exc import InvalidRequestError
    from sqlalchemy.orm import Session
    from sqlalchemy.orm.exc import StaleDataError

    created = client.post(
        "/api/transcriptions",
        json={"title": "Race Test", "text": "Testing race", "language": "en"},
    ).json()
    tid = created["id"]

    def raise_refresh(*args, **kwargs):
        raise InvalidRequestError("Could not refresh instance")

    monkeypatch.setattr(Session, "refresh", raise_refresh)
    patch_res = client.patch(f"/api/transcriptions/{tid}", json={"is_bookmarked": True})
    assert patch_res.status_code == 404

    monkeypatch.undo()

    orig_commit = Session.commit

    def raise_stale(*args, **kwargs):
        raise StaleDataError("DELETE statement expected to delete 1 row")

    monkeypatch.setattr(Session, "commit", raise_stale)
    del_res = client.delete(f"/api/transcriptions/{tid}")
    assert del_res.status_code == 204
    monkeypatch.setattr(Session, "commit", orig_commit)



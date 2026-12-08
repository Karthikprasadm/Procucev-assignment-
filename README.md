---
title: HONU — Multilingual Voice Studio
emoji: 🎙️
colorFrom: gray
colorTo: indigo
sdk: gradio
app_file: app.py
app_port: 7860
---

# HONU — Real-Time Multilingual Speech-to-Text

A full-stack real-time multilingual Speech-to-Text web application built with **FastAPI**, **faster-whisper** (self-hosted open-source Whisper int8 + Silero VAD), **WebSockets**, **PostgreSQL**, and **React (TypeScript + Vite)**.

Supports live **Hindi, English, and code-mixed (Hinglish)** speech transcription with a persistent transcription history dashboard and full **CRUD** operations.

---

## Architecture

- **Frontend (`frontend/`)**: React + Vite + TypeScript. Captures live microphone audio via Web Audio API, resamples to 16 kHz mono PCM16, streams over WebSocket (`/ws/transcribe`), and renders live partial/final transcripts alongside a searchable CRUD history dashboard.
- **Backend (`backend/`)**: FastAPI + SQLAlchemy + `faster-whisper`.
  - `WS /ws/transcribe`: Streams audio chunks, applies Silero VAD, and emits real-time partial & finalized transcript segments.
  - `GET /api/transcriptions`: List transcriptions with optional `search` and `language` filters.
  - `POST /api/transcriptions`: Save a new transcription.
  - `PATCH /api/transcriptions/{id}`: Update title, text, or language.
  - `DELETE /api/transcriptions/{id}`: Delete a transcription.
  - `GET /api/health`: Service health check & active model/DB info.

---

## Quick Start (Local)

### Option 1: Docker Compose (Recommended — includes PostgreSQL)
```bash
docker compose up --build
```
Open `http://localhost:8000` (API docs at `http://localhost:8000/docs`).

### Option 2: Run Backend & Frontend Locally

#### 1. Backend
```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
> By default, if `DATABASE_URL` is not set, the backend falls back to local SQLite (`transcriptions.db`) for zero-config testing. To use PostgreSQL, set `DATABASE_URL=postgresql+psycopg://user:pass@localhost:5432/polyglot_stt`.

#### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

---

## Running Tests
```bash
cd backend
pytest -v
```

---

## Free Cloud Deployment (Hugging Face Spaces + Neon PostgreSQL)

1. Create a free PostgreSQL database on [Neon](https://neon.tech) and copy the connection string (`postgresql+psycopg://...`).
2. Create a new **Docker** Space on [Hugging Face Spaces](https://huggingface.co/spaces) (free tier provides **2 vCPU / 16 GB RAM**, plenty for `faster-whisper` `small`).
3. Push this repository to the Space (or connect your GitHub repo).
4. In Space **Settings → Variables and secrets**, add:
   - `DATABASE_URL`: your Neon PostgreSQL URL
   - `WHISPER_MODEL_SIZE`: `small` (or `base` for faster startup)
5. The `Dockerfile` automatically builds the React frontend, serves it via FastAPI on port `7860`, and exposes the live app.

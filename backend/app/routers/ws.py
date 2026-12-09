import asyncio
import json
import logging
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from app.stt_service import StreamingSession

logger = logging.getLogger(__name__)

router = APIRouter(tags=["websocket"])


@router.websocket("/ws/transcribe")
async def transcribe_ws(websocket: WebSocket, language: str = "auto") -> None:
    await websocket.accept()
    session = StreamingSession(language=language)

    await websocket.send_json(
        {
            "type": "status",
            "message": "connected",
            "language": language,
        }
    )

    try:
        while True:
            message = await websocket.receive()

            if message.get("type") == "websocket.disconnect":
                break

            raw_bytes = message.get("bytes")
            if raw_bytes is not None:
                chunks = await asyncio.to_thread(session.add_pcm16_bytes, raw_bytes)
                for chunk in chunks:
                    await websocket.send_json(
                        {
                            "type": "final" if chunk.is_final else "partial",
                            "text": chunk.text,
                            "detected_language": chunk.language,
                            "duration_seconds": session.duration_seconds,
                        }
                    )
                continue

            raw_text = message.get("text")
            if raw_text is not None:
                try:
                    data = json.loads(raw_text)
                except json.JSONDecodeError:
                    continue
                if not isinstance(data, dict):
                    continue

                msg_type = data.get("type")
                if msg_type == "set_language":
                    session.language = data.get("language", "auto")
                elif msg_type == "stop":
                    final_chunk = await asyncio.to_thread(session.flush)
                    if final_chunk:
                        await websocket.send_json(
                            {
                                "type": "final",
                                "text": final_chunk.text,
                                "detected_language": final_chunk.language,
                                "duration_seconds": session.duration_seconds,
                            }
                        )
                    await websocket.send_json(
                        {
                            "type": "stopped",
                            "duration_seconds": session.duration_seconds,
                            "detected_language": session.last_detected_language,
                        }
                    )
    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected")
    except Exception as exc:
        logger.exception("WebSocket transcription error: %s", exc)
        try:
            await websocket.send_json({"type": "error", "message": str(exc)})
        except Exception:
            pass

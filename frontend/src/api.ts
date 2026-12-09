export interface Transcription {
  id: number;
  title: string;
  text: string;
  language: string;
  detected_language: string | null;
  duration_seconds: number;
  is_bookmarked: boolean;
  created_at: string;
  updated_at: string;
}

export interface TranscriptionCreatePayload {
  title: string;
  text: string;
  language: string;
  detected_language?: string | null;
  duration_seconds?: number;
  is_bookmarked?: boolean;
}

export interface TranscriptionUpdatePayload {
  title?: string;
  text?: string;
  language?: string;
  is_bookmarked?: boolean;
}

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export async function fetchTranscriptions(
  search?: string,
  filterTab?: string,
  signal?: AbortSignal
): Promise<Transcription[]> {
  const params = new URLSearchParams();
  if (search?.trim()) params.set("search", search.trim());
  if (filterTab === "bookmarks") {
    params.set("bookmarked", "true");
  } else if (filterTab && filterTab !== "all") {
    params.set("language", filterTab);
  }
  const query = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE}/api/transcriptions${query}`, { signal });
  if (!res.ok) throw new Error("Failed to fetch transcriptions");
  return res.json();
}

export async function createTranscription(
  payload: TranscriptionCreatePayload
): Promise<Transcription> {
  const res = await fetch(`${API_BASE}/api/transcriptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Failed to create transcription");
  return res.json();
}

export async function updateTranscription(
  id: number,
  payload: TranscriptionUpdatePayload
): Promise<Transcription> {
  const res = await fetch(`${API_BASE}/api/transcriptions/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Failed to update transcription");
  return res.json();
}

export async function deleteTranscription(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/transcriptions/${id}`, {
    method: "DELETE",
  });
  if (res.status === 404) return;
  if (!res.ok) throw new Error("Failed to delete transcription");
}

export function buildWsUrl(language: string): string {
  const configuredWs = (import.meta.env.VITE_WS_URL || "").replace(/\/$/, "");
  if (configuredWs) {
    return `${configuredWs}/ws/transcribe?language=${encodeURIComponent(language)}`;
  }
  if (API_BASE) {
    const wsBase = API_BASE.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
    return `${wsBase}/ws/transcribe?language=${encodeURIComponent(language)}`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/transcribe?language=${encodeURIComponent(language)}`;
}

export async function synthesizeSpeech(
  text: string,
  language: string = "auto",
  signal?: AbortSignal
): Promise<Blob> {
  const res = await fetch(`${API_BASE}/api/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, language }),
    signal,
  });
  if (!res.ok) {
    let message = "Failed to synthesize speech";
    try {
      const errBody = await res.json();
      if (typeof errBody?.detail === "string") {
        message = errBody.detail;
      } else if (Array.isArray(errBody?.detail) && errBody.detail[0]?.msg) {
        message = errBody.detail[0].msg;
      }
    } catch {
      // keep fallback message
    }
    throw new Error(message);
  }
  return res.blob();
}

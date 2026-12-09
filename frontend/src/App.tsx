import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  AudioWaveform,
  Bell,
  Bookmark,
  Check,
  Copy,
  Download,
  Edit3,
  Mic,
  Moon,
  Plus,
  Save,
  Search,
  Settings,
  Square,
  Sun,
  Trash2,
  User,
  Volume2,
  X,
} from "lucide-react";
import {
  buildWsUrl,
  createTranscription,
  deleteTranscription,
  fetchTranscriptions,
  synthesizeSpeech,
  Transcription,
  updateTranscription,
} from "./api";
import { MicStreamer } from "./audioRecorder";
import { DialKnob } from "./DialKnob";

const LANGUAGE_OPTIONS = [
  { value: "auto", label: "Auto · Multilingual (Hindi/Eng/Hinglish)" },
  { value: "hi", label: "Hindi (hi)" },
  { value: "en", label: "English (en)" },
];

const FILTER_TABS = [
  { value: "all", label: "All" },
  { value: "hi", label: "Hindi" },
  { value: "en", label: "English" },
  { value: "hinglish", label: "Hinglish" },
  { value: "bookmarks", label: "Bookmarks" },
];

function buildWaveWeights(count: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const center = Math.sin((i / Math.max(1, count - 1)) * Math.PI);
    const ripple = 0.55 + 0.45 * Math.abs(Math.sin(i * 0.72));
    return 0.18 + 0.82 * center * ripple;
  });
}

function getStyleSpectrum(styleVal: number): { baseHue: number; name: string } {
  const baseHue = (36 + styleVal * 3.24) % 360;
  let name = "Amber";
  if (baseHue >= 330 || baseHue < 20) name = "Crimson";
  else if (baseHue < 50) name = "Amber";
  else if (baseHue < 85) name = "Gold";
  else if (baseHue < 155) name = "Emerald";
  else if (baseHue < 200) name = "Cyan";
  else if (baseHue < 255) name = "Cobalt";
  else if (baseHue < 300) name = "Violet";
  else name = "Magenta";
  return { baseHue, name };
}

function playDialTick(ctxRef: React.MutableRefObject<AudioContext | null>): void {
  try {
    if (!ctxRef.current) {
      ctxRef.current = new AudioContext();
    }
    const ctx = ctxRef.current;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1250, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(420, ctx.currentTime + 0.014);
    gain.gain.setValueAtTime(0.045, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.015);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.016);
  } catch {
    // ignore audio errors if blocked
  }
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    return localStorage.getItem("polyglot_retro_theme") === "dark" ? "dark" : "light";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("polyglot_retro_theme", theme);
  }, [theme]);

  // Live streaming state
  const [language, setLanguage] = useState("auto");
  const [isRecording, setIsRecording] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [finalSegments, setFinalSegments] = useState<string[]>([]);
  const [partialText, setPartialText] = useState("");
  const [detectedLang, setDetectedLang] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [titleInput, setTitleInput] = useState("");
  const [statusText, setStatusText] = useState("Connected: Ready");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Dashboard CRUD state
  const [items, setItems] = useState<Transcription[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterLang, setFilterLang] = useState("all");
  const [loadingList, setLoadingList] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  // Edit & playback state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editText, setEditText] = useState("");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [activePopover, setActivePopover] = useState<"settings" | "notifications" | "login" | null>(null);
  const [userName, setUserName] = useState<string>(() => localStorage.getItem("polyglot_user") || "");
  const [loginDraft, setLoginDraft] = useState("");
  const [gainDial, setGainDial] = useState(60);
  const [sensDial, setSensDial] = useState(15);

  // Manual create drawer
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualText, setManualText] = useState("");
  const [manualLang, setManualLang] = useState("auto");

  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicStreamer | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const listAbortRef = useRef<AbortController | null>(null);
  const tickCtxRef = useRef<AudioContext | null>(null);

  const loadTranscriptions = useCallback(async () => {
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    setLoadingList(true);
    try {
      const data = await fetchTranscriptions(searchQuery, filterLang, controller.signal);
      if (!controller.signal.aborted) {
        setItems(data);
        setHasLoadedOnce(true);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : "Failed to load history");
      setHasLoadedOnce(true);
    } finally {
      if (listAbortRef.current === controller) {
        setLoadingList(false);
      }
    }
  }, [searchQuery, filterLang]);

  useEffect(() => {
    loadTranscriptions();
    return () => {
      listAbortRef.current?.abort();
    };
  }, [loadTranscriptions]);

  useEffect(() => {
    return () => {
      micRef.current?.stop();
      wsRef.current?.close();
      ttsAbortRef.current?.abort();
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      tickCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const startRecording = async () => {
    if (isRecording || isConnecting) return;
    setIsConnecting(true);
    setErrorMsg(null);
    setFinalSegments([]);
    setPartialText("");
    setDetectedLang(null);
    setDuration(0);
    setStatusText("Connecting...");

    const ws = new WebSocket(buildWsUrl(language));
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = async () => {
      try {
        const mic = new MicStreamer();
        micRef.current = mic;
        await mic.start(
          (buf) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(buf);
            }
          },
          (rms) => setMicLevel(Math.min(100, Math.round(rms * 420)))
        );
        setIsConnecting(false);
        setIsRecording(true);
        setStatusText("Live Connection: Streaming");
      } catch (err) {
        setIsConnecting(false);
        setErrorMsg(
          err instanceof Error
            ? `Microphone access failed: ${err.message}`
            : "Microphone access denied"
        );
        ws.close();
        setStatusText("Connected: Ready");
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "partial") {
          setPartialText(msg.text || "");
          if (msg.detected_language) setDetectedLang(msg.detected_language);
          if (typeof msg.duration_seconds === "number") setDuration(msg.duration_seconds);
        } else if (msg.type === "final") {
          if (msg.text) {
            setFinalSegments((prev) => [...prev, msg.text]);
          }
          setPartialText("");
          if (msg.detected_language) setDetectedLang(msg.detected_language);
          if (typeof msg.duration_seconds === "number") setDuration(msg.duration_seconds);
        } else if (msg.type === "stopped") {
          setStatusText("Connected: Ready");
          ws.close();
        } else if (msg.type === "error") {
          setErrorMsg(msg.message || "Transcription error");
        }
      } catch {
        // ignore non-JSON messages
      }
    };

    ws.onerror = () => {
      setErrorMsg("WebSocket connection error");
      setIsConnecting(false);
      setIsRecording(false);
      setStatusText("Connection Error");
    };

    ws.onclose = () => {
      micRef.current?.stop();
      micRef.current = null;
      setIsConnecting(false);
      setIsRecording(false);
      setMicLevel(0);
    };
  };

  const stopRecording = () => {
    micRef.current?.stop();
    micRef.current = null;
    setIsRecording(false);
    setMicLevel(0);
    setStatusText("Finalizing...");

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "stop" }));
    }
  };

  const combinedTranscript = [...finalSegments, partialText]
    .filter(Boolean)
    .join(" ")
    .trim();

  const wordCount = combinedTranscript ? combinedTranscript.split(/\s+/).length : 0;

  const handleSaveLive = async () => {
    if (!combinedTranscript) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await createTranscription({
        title: titleInput.trim() || `Voice Note (${new Date().toLocaleTimeString()})`,
        text: combinedTranscript,
        language,
        detected_language: detectedLang,
        duration_seconds: duration,
      });
      setTitleInput("");
      setFinalSegments([]);
      setPartialText("");
      setDuration(0);
      setStatusText("Saved to archive");
      await loadTranscriptions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const handleManualCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    try {
      await createTranscription({
        title: manualTitle.trim() || "Manual Entry",
        text: manualText.trim(),
        language: manualLang,
      });
      setManualTitle("");
      setManualText("");
      setShowManualForm(false);
      await loadTranscriptions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create entry");
    }
  };

  const startEdit = (item: Transcription) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditText(item.text);
  };

  const saveEdit = async (id: number) => {
    if (!editTitle.trim() || !editText.trim()) return;
    try {
      await updateTranscription(id, {
        title: editTitle.trim(),
        text: editText.trim(),
      });
      setEditingId(null);
      await loadTranscriptions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update");
    }
  };

  const handleDelete = async (id: number) => {
    if (deletingId === id) return;
    setErrorMsg(null);
    setDeletingId(id);
    try {
      await deleteTranscription(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to delete");
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleBookmark = async (item: Transcription) => {
    try {
      const updated = await updateTranscription(item.id, {
        is_bookmarked: !item.is_bookmarked,
      });
      setItems((prev) =>
        filterLang === "bookmarks" && !updated.is_bookmarked
          ? prev.filter((entry) => entry.id !== item.id)
          : prev.map((entry) => (entry.id === item.id ? updated : entry))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update bookmark");
    }
  };

  const handleCopy = async (id: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleSpeak = async (key: string, text: string, lang: string = "auto") => {
    if (!text.trim()) return;
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (speakingKey === key) {
      setSpeakingKey(null);
      return;
    }

    const controller = new AbortController();
    ttsAbortRef.current = controller;
    setSpeakingKey(key);
    setErrorMsg(null);
    try {
      const blob = await synthesizeSpeech(text, lang, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => setSpeakingKey(null);
      audio.onerror = () => {
        setSpeakingKey(null);
        setErrorMsg("Audio playback failed");
      };
      await audio.play();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setSpeakingKey(null);
      setErrorMsg(err instanceof Error ? err.message : "Text-to-Speech failed");
    }
  };

  const badgeClass = (lang: string) => {
    if (lang === "hi") return "lang-badge is-hi";
    if (lang === "en") return "lang-badge is-en";
    return "lang-badge is-auto";
  };

  const handleExportAll = () => {
    if (items.length === 0) return;
    const content = items
      .map((i) => `[${i.detected_language || i.language}] ${i.title} (${formatTimer(i.duration_seconds)})\n${i.text}`)
      .join("\n\n---\n\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "honu-transcripts.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = loginDraft.trim();
    if (!cleaned) return;
    setUserName(cleaned);
    localStorage.setItem("polyglot_user", cleaned);
    setLoginDraft("");
    setActivePopover(null);
  };

  const handleDialTick = useCallback(() => {
    playDialTick(tickCtxRef);
  }, []);

  const barCount = Math.round(24 + (sensDial / 100) * 32);
  const waveWeights = buildWaveWeights(barCount);
  const styleSpectrum = getStyleSpectrum(sensDial);
  const gainScale = 0.4 + (gainDial / 100) * 1.45;

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => void;
    };
    if (
      doc.startViewTransition &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      doc.startViewTransition(() => {
        flushSync(() => setTheme(next));
      });
    } else {
      setTheme(next);
    }
  };

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="topbar-left">
          <span className="brand-mark">
            <AudioWaveform size={22} />
          </span>
          <h1 className="brand-name">HONU</h1>
          <span className="brand-divider">|</span>
          <span className="brand-sub">Real-Time Speech-to-Text Studio</span>
        </div>

        <div className="topbar-center">
          <span
            className="status-dot"
            style={{ color: isRecording ? "var(--danger)" : "var(--text-muted)" }}
          />
          <span>{statusText}</span>
        </div>

        <div className="topbar-right">
          <button
            className="btn btn-secondary btn-icon"
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Switch to dark hardware mode" : "Switch to light hardware mode"}
            title={theme === "light" ? "Dark mode" : "Light mode"}
          >
            {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
          </button>
          <button
            className="btn btn-secondary btn-icon"
            onClick={() => setActivePopover((p) => (p === "settings" ? null : "settings"))}
            aria-label="Settings"
            title="Settings"
          >
            <Settings size={15} />
          </button>
          <button
            className="btn btn-secondary btn-icon"
            onClick={() => setActivePopover((p) => (p === "notifications" ? null : "notifications"))}
            aria-label="Notifications"
            title="Notifications"
          >
            <Bell size={15} />
          </button>
          <button
            className="avatar-btn"
            onClick={() => setActivePopover((p) => (p === "login" ? null : "login"))}
            title={userName ? `Signed in as ${userName}` : "Login"}
          >
            <User size={14} />
            {userName ? userName.slice(0, 2).toUpperCase() : "Login"}
          </button>
        </div>
      </header>

      {activePopover === "settings" && (
        <div className="header-popover">
          <div className="panel-head" style={{ marginBottom: 8 }}>
            <h3 className="panel-title">Studio Settings</h3>
            <button className="btn btn-secondary btn-icon" onClick={() => setActivePopover(null)}>
              <X size={14} />
            </button>
          </div>
          <p className="archive-text" style={{ marginBottom: 0 }}>
            Audio Input: 16 kHz Mono PCM16 &bull; Speech Engine: Faster-Whisper (Multilingual) &bull; Voice Playback: Piper TTS
          </p>
        </div>
      )}

      {activePopover === "notifications" && (
        <div className="header-popover">
          <div className="panel-head" style={{ marginBottom: 8 }}>
            <h3 className="panel-title">Notifications</h3>
            <button className="btn btn-secondary btn-icon" onClick={() => setActivePopover(null)}>
              <X size={14} />
            </button>
          </div>
          <p className="archive-text" style={{ marginBottom: 0 }}>
            {items.length > 0
              ? `${items.length} saved transcript(s) synced with database.`
              : "No new notifications. Start recording to create your first transcript."}
          </p>
        </div>
      )}

      {activePopover === "login" && (
        <form onSubmit={handleLoginSubmit} className="header-popover">
          <div className="panel-head" style={{ marginBottom: 8 }}>
            <h3 className="panel-title">{userName ? `Account (${userName})` : "Sign In"}</h3>
            <button type="button" className="btn btn-secondary btn-icon" onClick={() => setActivePopover(null)}>
              <X size={14} />
            </button>
          </div>
          <div className="controls-row" style={{ marginBottom: 0 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Enter display name..."
              value={loginDraft}
              onChange={(e) => setLoginDraft(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              {userName ? "Switch User" : "Login"}
            </button>
            {userName && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setUserName("");
                  localStorage.removeItem("polyglot_user");
                  setActivePopover(null);
                }}
              >
                Sign out
              </button>
            )}
          </div>
        </form>
      )}

      {errorMsg && <div className="error-banner">{errorMsg}</div>}

      <div className="studio-grid">
        {/* Left Column: Live Capture Studio */}
        <section className="panel">
          <div className="retro-hw-strip">
            <div>
              <div className="panel-kicker">HONU // HONU-01</div>
              <div style={{ fontSize: 10, fontFamily: "JetBrains Mono, monospace", color: "var(--text-muted)" }}>
                REAL-TIME SPEECH-TO-TEXT STUDIO
              </div>
            </div>
            <div className="retro-dials">
              <div className="retro-grille" aria-hidden="true">
                {Array.from({ length: 16 }).map((_, i) => (
                  <span key={i} />
                ))}
              </div>
              <DialKnob
                label="SCALE"
                ariaLabel="Waveform Scale"
                value={gainDial}
                defaultValue={60}
                title={`Scale: ${Math.round(gainDial)}% (drag or scroll)`}
                onChange={setGainDial}
                onStepTick={handleDialTick}
              />
              <DialKnob
                label="STYLE"
                ariaLabel="Waveform Style"
                value={sensDial}
                defaultValue={15}
                title={`Style: ${styleSpectrum.name} (${barCount} bars) — drag or scroll`}
                onChange={setSensDial}
                onStepTick={handleDialTick}
              />
            </div>
          </div>

          <div className="panel-head">
            <h2 className="panel-kicker">Live Capture Studio</h2>
            <span className="meta-pill">Device: Default Microphone</span>
          </div>

          <div className="controls-row">
            <select
              className="select select-inline"
              aria-label="Spoken language"
              value={language}
              disabled={isRecording || isConnecting}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            {!isRecording ? (
              <button
                className="btn btn-retro-rec"
                disabled={isConnecting}
                onClick={startRecording}
              >
                <Mic size={15} />
                {isConnecting ? "Connecting..." : "REC"}
              </button>
            ) : (
              <button className="btn btn-retro-rec" onClick={stopRecording}>
                <Square size={15} />
                STOP
              </button>
            )}

            <div className={`rec-readout ${isRecording ? "is-recording" : ""}`}>
              <span>
                {isRecording ? `Recording (${formatTimer(duration)})` : `Standby (${formatTimer(duration)})`}
              </span>
              <div className={`signal-bars ${isRecording ? "is-active" : ""}`}>
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>

          <div className="waveform-card">
            <div
              className="waveform-bars"
              aria-label="Live audio waveform"
              style={{ "--wave-cols": barCount } as React.CSSProperties}
            >
              {waveWeights.map((weight, idx) => {
                const rawScale = isRecording
                  ? Math.max(0.08, Math.min(1, (micLevel / 90) * weight * 1.45 * gainScale))
                  : Math.min(1, weight * 0.28 * gainScale);
                const ratio = idx / Math.max(1, waveWeights.length - 1);
                const hue = (styleSpectrum.baseHue + ratio * 48) % 360;
                return (
                  <div
                    key={idx}
                    className="wave-bar"
                    style={{
                      backgroundColor: `hsl(${hue.toFixed(1)}, 88%, 58%)`,
                      transform: `scaleY(${rawScale})`,
                      opacity: isRecording ? 0.96 : 0.78,
                    }}
                  />
                );
              })}
            </div>
            <div className="waveform-ruler">
              <span>00:00</span>
              <span>00:15</span>
              <span>00:30</span>
              <span>00:45</span>
              <span>01:00</span>
              <span>{formatTimer(duration)}</span>
            </div>
            <div className="waveform-stats">
              Sampling at 16 kHz &bull; {styleSpectrum.name} ({barCount} bars) &bull; Signal:{" "}
              {isRecording ? "Active" : "Standby"}
            </div>
          </div>

          <div className="transcript-card">
            <div className="transcript-card-head">
              <h3 className="panel-kicker">Live Transcript</h3>
              <span className="meta-pill">
                {detectedLang ? detectedLang.toUpperCase() : "AUTO"}
              </span>
            </div>

            <div className="transcript-body">
              {finalSegments.length === 0 && !partialText ? (
                <span className="empty-hint">
                  Press Start Recording and speak in Hindi, English, or Hinglish...
                </span>
              ) : (
                <>
                  <span>{finalSegments.join(" ")}</span>
                  {partialText && (
                    <span className="partial-text">
                      {finalSegments.length > 0 ? " " : ""}
                      {partialText}
                    </span>
                  )}
                  {isRecording && <span className="live-caret" aria-hidden="true" />}
                </>
              )}
            </div>

            <div className="transcript-foot">
              <span>Words: {wordCount}</span>
              <span>Duration: {duration.toFixed(1)}s</span>
            </div>
          </div>

          <div className="controls-row" style={{ marginBottom: 0 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Title for this recording (optional)"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
            />
            <button
              className="btn btn-secondary"
              disabled={!combinedTranscript || isRecording}
              onClick={() =>
                handleSpeak("live", combinedTranscript, detectedLang || language)
              }
              title="Listen to live transcript"
            >
              <Volume2 size={15} />
              {speakingKey === "live" ? "Stop" : "Listen"}
            </button>
            <button
              className="btn btn-primary"
              disabled={!combinedTranscript || isRecording || saving}
              onClick={handleSaveLive}
            >
              <Save size={15} />
              {saving ? "Saving..." : "Save Transcript"}
            </button>
          </div>

          <div className="archive-footer">
            <span>
              Showing {items.length} of {items.length} transcripts
            </span>
          </div>

          <div className="retro-bottom-spec">
            <span>HONU V1.0 &bull; STEREO 16-BIT 16KHZ</span>
            <span>CONNECTED</span>
          </div>
        </section>

        {/* Right Column: Saved Transcripts */}
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">
              Saved Transcripts{" "}
              <span className="meta-pill">{items.length} total</span>
            </h2>
            <div className="actions-group">
              <button
                className="btn btn-secondary btn-icon"
                onClick={() => setShowManualForm((v) => !v)}
              >
                <Plus size={14} />
                Add Note
              </button>
              <button
                className="btn btn-secondary btn-icon"
                disabled={items.length === 0}
                onClick={handleExportAll}
                title="Export transcripts"
              >
                <Download size={14} />
              </button>
            </div>
          </div>

          {showManualForm && (
            <form onSubmit={handleManualCreate} className="manual-drawer">
              <div className="controls-row" style={{ marginBottom: 8 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Title"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                />
                <select
                  className="select select-inline"
                  value={manualLang}
                  onChange={(e) => setManualLang(e.target.value)}
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                className="textarea"
                rows={3}
                placeholder="Type or paste transcript text..."
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
              />
              <div className="controls-row" style={{ marginTop: 10, marginBottom: 0 }}>
                <button type="submit" className="btn btn-primary">
                  Save Note
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowManualForm(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="controls-row" style={{ marginBottom: 10 }}>
            <div style={{ position: "relative", flex: 1 }}>
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: 11,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-subtle)",
                }}
              />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search transcripts, titles, or keywords..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          <div className="tabs-row" role="tablist" aria-label="Filter by language">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.value}
                role="tab"
                aria-selected={filterLang === tab.value}
                className={`tab-btn ${filterLang === tab.value ? "is-active" : ""}`}
                onClick={() => setFilterLang(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="archive-list">
            {!hasLoadedOnce && loadingList ? (
              <>
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="skeleton-card" aria-hidden="true">
                    <div className="skeleton-line" style={{ width: "42%", marginBottom: 10 }} />
                    <div className="skeleton-line" style={{ width: "92%", marginBottom: 6 }} />
                    <div className="skeleton-line" style={{ width: "70%" }} />
                  </div>
                ))}
              </>
            ) : items.length === 0 ? (
              <p className="empty-hint" style={{ padding: "12px 4px" }}>
                No saved transcripts yet. Record your voice or click Add Note to create one.
              </p>
            ) : (
              items.map((item) => (
                <article key={item.id} className="archive-card">
                  {editingId === item.id ? (
                    <div>
                      <input
                        className="input"
                        style={{ marginBottom: 8 }}
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                      />
                      <textarea
                        className="textarea"
                        rows={3}
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                      />
                      <div className="actions-group" style={{ marginTop: 8 }}>
                        <button
                          className="btn btn-primary btn-icon"
                          onClick={() => saveEdit(item.id)}
                          title="Save changes"
                        >
                          <Check size={14} />
                          Save
                        </button>
                        <button
                          className="btn btn-secondary btn-icon"
                          onClick={() => setEditingId(null)}
                          title="Cancel"
                        >
                          <X size={14} />
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="archive-card-head">
                        <div className="archive-card-left">
                          <span className={badgeClass(item.detected_language || item.language)}>
                            {item.detected_language || item.language}
                          </span>
                          <span className="archive-time">
                            {new Date(item.created_at).toLocaleString()}
                          </span>
                        </div>
                        <span className="archive-time">
                          {formatTimer(item.duration_seconds)}
                        </span>
                      </div>

                      <h3 className="archive-title">{item.title}</h3>
                      <p className="archive-text">
                        {expandedId === item.id || item.text.length <= 140
                          ? item.text
                          : `${item.text.slice(0, 140)}...`}
                      </p>

                      <div className="archive-actions">
                        <div className="actions-group">
                          <button
                            className="btn btn-secondary btn-icon"
                            onClick={() =>
                              handleSpeak(
                                `item-${item.id}`,
                                item.text,
                                item.detected_language || item.language
                              )
                            }
                            title={
                              speakingKey === `item-${item.id}`
                                ? "Stop audio"
                                : "Listen"
                            }
                          >
                            <Volume2
                              size={14}
                              color={
                                speakingKey === `item-${item.id}`
                                  ? "var(--emerald)"
                                  : undefined
                              }
                            />
                          </button>
                          <button
                            className="btn btn-secondary btn-icon"
                            onClick={() => handleCopy(item.id, item.text)}
                            title="Copy text"
                          >
                            {copiedId === item.id ? (
                              <Check size={14} />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>
                          <button
                            className="btn btn-secondary btn-icon"
                            onClick={() => startEdit(item)}
                            title="Edit"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            className="btn btn-secondary btn-icon"
                            onClick={() => handleToggleBookmark(item)}
                            title={item.is_bookmarked ? "Remove bookmark" : "Bookmark"}
                          >
                            <Bookmark
                              size={14}
                              fill={item.is_bookmarked ? "var(--sky)" : "none"}
                              color={item.is_bookmarked ? "var(--sky)" : undefined}
                            />
                          </button>
                          <button
                            className="btn btn-secondary btn-icon"
                            onClick={() => handleDelete(item.id)}
                            disabled={deletingId === item.id}
                            title="Delete"
                          >
                            <Trash2 size={14} color="var(--danger)" />
                          </button>
                        </div>
                        {item.text.length > 140 && (
                          <button
                            className="view-link"
                            onClick={() =>
                              setExpandedId((cur) => (cur === item.id ? null : item.id))
                            }
                          >
                            {expandedId === item.id
                              ? "Collapse"
                              : "View Full Transcript"}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </article>
              ))
            )}
          </div>

          <div className="archive-footer">
            <span>
              Showing {items.length} of {items.length} transcripts
            </span>
          </div>

          <div className="retro-bottom-spec">
            <span>HONU V1.0 &bull; STEREO 16-BIT 16KHZ</span>
            <span>CONNECTED</span>
          </div>
        </section>
      </div>
    </div>
  );
}

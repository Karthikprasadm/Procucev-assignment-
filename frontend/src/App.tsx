import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  Mic,
  Save,
  Square,
  Volume2,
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
import { SavedTranscriptsPanel } from "./SavedTranscriptsPanel";
import { Topbar, type TopbarPopover } from "./Topbar";

const LANGUAGE_OPTIONS = [
  { value: "auto", label: "Auto · Multilingual (Hindi/Eng/Hinglish)" },
  { value: "hi", label: "Hindi (hi)" },
  { value: "en", label: "English (en)" },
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
  const [activePopover, setActivePopover] = useState<TopbarPopover>(null);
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
      <Topbar
        isRecording={isRecording}
        statusText={statusText}
        theme={theme}
        onToggleTheme={toggleTheme}
        activePopover={activePopover}
        onTogglePopover={(target) => setActivePopover((p) => (p === target ? null : target))}
        onClosePopover={() => setActivePopover(null)}
        itemCount={items.length}
        userName={userName}
        loginDraft={loginDraft}
        onLoginDraftChange={setLoginDraft}
        onLoginSubmit={handleLoginSubmit}
        onSignOut={() => {
          setUserName("");
          localStorage.removeItem("polyglot_user");
          setActivePopover(null);
        }}
      />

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
        <SavedTranscriptsPanel
          items={items}
          hasLoadedOnce={hasLoadedOnce}
          loadingList={loadingList}
          languageOptions={LANGUAGE_OPTIONS}
          showManualForm={showManualForm}
          onToggleManualForm={() => setShowManualForm((v) => !v)}
          onCloseManualForm={() => setShowManualForm(false)}
          manualTitle={manualTitle}
          onManualTitleChange={setManualTitle}
          manualLang={manualLang}
          onManualLangChange={setManualLang}
          manualText={manualText}
          onManualTextChange={setManualText}
          onManualCreate={handleManualCreate}
          onExportAll={handleExportAll}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          filterLang={filterLang}
          onFilterLangChange={setFilterLang}
          editingId={editingId}
          editTitle={editTitle}
          onEditTitleChange={setEditTitle}
          editText={editText}
          onEditTextChange={setEditText}
          onStartEdit={startEdit}
          onSaveEdit={saveEdit}
          onCancelEdit={() => setEditingId(null)}
          expandedId={expandedId}
          onToggleExpand={(id) => setExpandedId((cur) => (cur === id ? null : id))}
          speakingKey={speakingKey}
          onSpeak={handleSpeak}
          copiedId={copiedId}
          onCopy={handleCopy}
          onToggleBookmark={handleToggleBookmark}
          deletingId={deletingId}
          onDelete={handleDelete}
          badgeClass={badgeClass}
          formatTimer={formatTimer}
        />
      </div>
    </div>
  );
}

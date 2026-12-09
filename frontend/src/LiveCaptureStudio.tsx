import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Save, Square, Volume2 } from "lucide-react";
import { buildWsUrl, createTranscription } from "./api";
import { MicStreamer } from "./audioRecorder";
import { DialKnob } from "./DialKnob";

export interface LanguageOption {
  value: string;
  label: string;
}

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

interface LiveCaptureStudioProps {
  languageOptions: LanguageOption[];
  itemCount: number;
  isRecording: boolean;
  onRecordingChange: (recording: boolean) => void;
  onStatusChange: (status: string) => void;
  onError: (message: string | null) => void;
  onSaved: () => Promise<void>;
  speakingKey: string | null;
  onSpeak: (key: string, text: string, lang?: string) => void;
  formatTimer: (seconds: number) => string;
}

export function LiveCaptureStudio({
  languageOptions,
  itemCount,
  isRecording,
  onRecordingChange,
  onStatusChange,
  onError,
  onSaved,
  speakingKey,
  onSpeak,
  formatTimer,
}: LiveCaptureStudioProps) {
  const [language, setLanguage] = useState("auto");
  const [isConnecting, setIsConnecting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [finalSegments, setFinalSegments] = useState<string[]>([]);
  const [partialText, setPartialText] = useState("");
  const [detectedLang, setDetectedLang] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [titleInput, setTitleInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [gainDial, setGainDial] = useState(60);
  const [sensDial, setSensDial] = useState(15);

  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicStreamer | null>(null);
  const tickCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    return () => {
      micRef.current?.stop();
      wsRef.current?.close();
      tickCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const startRecording = async () => {
    if (isRecording || isConnecting) return;
    setIsConnecting(true);
    onError(null);
    setFinalSegments([]);
    setPartialText("");
    setDetectedLang(null);
    setDuration(0);
    onStatusChange("Connecting...");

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
        onRecordingChange(true);
        onStatusChange("Live Connection: Streaming");
      } catch (err) {
        setIsConnecting(false);
        onError(
          err instanceof Error
            ? `Microphone access failed: ${err.message}`
            : "Microphone access denied"
        );
        ws.close();
        onStatusChange("Connected: Ready");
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
          onStatusChange("Connected: Ready");
          ws.close();
        } else if (msg.type === "error") {
          onError(msg.message || "Transcription error");
        }
      } catch {
        // ignore non-JSON messages
      }
    };

    ws.onerror = () => {
      onError("WebSocket connection error");
      setIsConnecting(false);
      onRecordingChange(false);
      onStatusChange("Connection Error");
    };

    ws.onclose = () => {
      micRef.current?.stop();
      micRef.current = null;
      setIsConnecting(false);
      onRecordingChange(false);
      setMicLevel(0);
    };
  };

  const stopRecording = () => {
    micRef.current?.stop();
    micRef.current = null;
    onRecordingChange(false);
    setMicLevel(0);
    onStatusChange("Finalizing...");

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
    onError(null);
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
      onStatusChange("Saved to archive");
      await onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const handleDialTick = useCallback(() => {
    playDialTick(tickCtxRef);
  }, []);

  const barCount = Math.round(24 + (sensDial / 100) * 32);
  const waveWeights = buildWaveWeights(barCount);
  const styleSpectrum = getStyleSpectrum(sensDial);
  const gainScale = 0.4 + (gainDial / 100) * 1.45;

  return (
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
          {languageOptions.map((opt) => (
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
            onSpeak("live", combinedTranscript, detectedLang || language)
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
          Showing {itemCount} of {itemCount} transcripts
        </span>
      </div>

      <div className="retro-bottom-spec">
        <span>HONU V1.0 &bull; STEREO 16-BIT 16KHZ</span>
        <span>CONNECTED</span>
      </div>
    </section>
  );
}

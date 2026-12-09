import { AudioWaveform, Bell, Moon, Settings, Sun, X } from "lucide-react";

export type TopbarPopover = "settings" | "notifications" | null;

interface TopbarProps {
  isRecording: boolean;
  statusText: string;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  activePopover: TopbarPopover;
  onTogglePopover: (target: Exclude<TopbarPopover, null>) => void;
  onClosePopover: () => void;
  itemCount: number;
}

export function Topbar({
  isRecording,
  statusText,
  theme,
  onToggleTheme,
  activePopover,
  onTogglePopover,
  onClosePopover,
  itemCount,
}: TopbarProps) {
  return (
    <>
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
            onClick={onToggleTheme}
            aria-label={theme === "light" ? "Switch to dark hardware mode" : "Switch to light hardware mode"}
            title={theme === "light" ? "Dark mode" : "Light mode"}
          >
            {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
          </button>
          <button
            className="btn btn-secondary btn-icon"
            onClick={() => onTogglePopover("settings")}
            aria-label="Settings"
            title="Settings"
          >
            <Settings size={15} />
          </button>
          <button
            className="btn btn-secondary btn-icon"
            onClick={() => onTogglePopover("notifications")}
            aria-label="Notifications"
            title="Notifications"
          >
            <Bell size={15} />
          </button>
        </div>
      </header>

      {activePopover === "settings" && (
        <div className="header-popover">
          <div className="panel-head" style={{ marginBottom: 8 }}>
            <h3 className="panel-title">Studio Settings</h3>
            <button className="btn btn-secondary btn-icon" onClick={onClosePopover}>
              <X size={14} />
            </button>
          </div>
          <p className="archive-text" style={{ marginBottom: 0 }}>
            Audio Input: 16 kHz Mono PCM16 &bull; Speech Engine: Faster-Whisper (Multilingual) &bull; Voice Playback: Edge Neural + Piper TTS
          </p>
        </div>
      )}

      {activePopover === "notifications" && (
        <div className="header-popover">
          <div className="panel-head" style={{ marginBottom: 8 }}>
            <h3 className="panel-title">Notifications</h3>
            <button className="btn btn-secondary btn-icon" onClick={onClosePopover}>
              <X size={14} />
            </button>
          </div>
          <p className="archive-text" style={{ marginBottom: 0 }}>
            {itemCount > 0
              ? `${itemCount} saved transcript(s) synced with database.`
              : "No new notifications. Start recording to create your first transcript."}
          </p>
        </div>
      )}
    </>
  );
}

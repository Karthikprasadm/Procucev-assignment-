import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  fetchTranscriptions,
  synthesizeSpeech,
  type Transcription,
} from "./api";
import { LiveCaptureStudio } from "./LiveCaptureStudio";
import { SavedTranscriptsPanel } from "./SavedTranscriptsPanel";
import { Topbar, type TopbarPopover } from "./Topbar";

const LANGUAGE_OPTIONS = [
  { value: "auto", label: "Auto · Multilingual (Hindi/Eng/Hinglish)" },
  { value: "hi", label: "Hindi (hi)" },
  { value: "en", label: "English (en)" },
];

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function badgeClass(lang: string): string {
  if (lang === "hi") return "lang-badge is-hi";
  if (lang === "en") return "lang-badge is-en";
  return "lang-badge is-auto";
}

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    return localStorage.getItem("polyglot_retro_theme") === "dark" ? "dark" : "light";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("polyglot_retro_theme", theme);
  }, [theme]);

  const [isRecording, setIsRecording] = useState(false);
  const [statusText, setStatusText] = useState("Connected: Ready");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activePopover, setActivePopover] = useState<TopbarPopover>(null);

  const [items, setItems] = useState<Transcription[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterLang, setFilterLang] = useState("all");
  const [loadingList, setLoadingList] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const listAbortRef = useRef<AbortController | null>(null);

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
      ttsAbortRef.current?.abort();
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);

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
      />

      {errorMsg && <div className="error-banner">{errorMsg}</div>}

      <div className="studio-grid">
        <LiveCaptureStudio
          languageOptions={LANGUAGE_OPTIONS}
          itemCount={items.length}
          isRecording={isRecording}
          onRecordingChange={setIsRecording}
          onStatusChange={setStatusText}
          onError={setErrorMsg}
          onSaved={loadTranscriptions}
          speakingKey={speakingKey}
          onSpeak={handleSpeak}
          formatTimer={formatTimer}
        />

        <SavedTranscriptsPanel
          items={items}
          setItems={setItems}
          hasLoadedOnce={hasLoadedOnce}
          loadingList={loadingList}
          languageOptions={LANGUAGE_OPTIONS}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          filterLang={filterLang}
          onFilterLangChange={setFilterLang}
          onRefresh={loadTranscriptions}
          speakingKey={speakingKey}
          onSpeak={handleSpeak}
          onError={setErrorMsg}
          badgeClass={badgeClass}
          formatTimer={formatTimer}
        />
      </div>
    </div>
  );
}

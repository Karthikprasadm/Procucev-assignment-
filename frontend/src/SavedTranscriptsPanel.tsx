import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import {
  Bookmark,
  Check,
  Copy,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  createTranscription,
  deleteTranscription,
  updateTranscription,
  type Transcription,
} from "./api";

const FILTER_TABS = [
  { value: "all", label: "All" },
  { value: "hi", label: "Hindi" },
  { value: "en", label: "English" },
  { value: "hinglish", label: "Hinglish" },
  { value: "bookmarks", label: "Bookmarks" },
];

interface LanguageOption {
  value: string;
  label: string;
}

interface SavedTranscriptsPanelProps {
  items: Transcription[];
  setItems: Dispatch<SetStateAction<Transcription[]>>;
  hasLoadedOnce: boolean;
  loadingList: boolean;
  languageOptions: LanguageOption[];
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  filterLang: string;
  onFilterLangChange: (value: string) => void;
  onRefresh: () => Promise<void>;
  speakingKey: string | null;
  onSpeak: (key: string, text: string, lang?: string) => void;
  onError: (message: string | null) => void;
  badgeClass: (lang: string) => string;
  formatTimer: (seconds: number) => string;
}

export function SavedTranscriptsPanel({
  items,
  setItems,
  hasLoadedOnce,
  loadingList,
  languageOptions,
  searchQuery,
  onSearchQueryChange,
  filterLang,
  onFilterLangChange,
  onRefresh,
  speakingKey,
  onSpeak,
  onError,
  badgeClass,
  formatTimer,
}: SavedTranscriptsPanelProps) {
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualText, setManualText] = useState("");
  const [manualLang, setManualLang] = useState("auto");

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editText, setEditText] = useState("");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const handleManualCreate = async (e: FormEvent) => {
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
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to create entry");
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
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update");
    }
  };

  const handleDelete = async (id: number) => {
    if (deletingId === id) return;
    onError(null);
    setDeletingId(id);
    try {
      await deleteTranscription(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to delete");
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
      onError(err instanceof Error ? err.message : "Failed to update bookmark");
    }
  };

  const handleCopy = async (id: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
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

  return (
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
              {languageOptions.map((opt) => (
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
            onChange={(e) => onSearchQueryChange(e.target.value)}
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
            onClick={() => onFilterLangChange(tab.value)}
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
                          onSpeak(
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
                        {copiedId === item.id ? <Check size={14} /> : <Copy size={14} />}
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
  );
}

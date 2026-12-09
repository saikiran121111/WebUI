"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { X, Trash2, Loader2, GitMerge } from "lucide-react";
import { cn } from "../lib/utils";
import { DEFAULT_USER_NAME, loadProfileName, saveProfileName } from "../lib/user";
import { RUKE_OPEN_SETTINGS_EVENT } from "../lib/ui/openSettings";
import CapabilityStatusPanel from "./CapabilityStatusPanel";
import EnginesSettings from "./EnginesSettings";
import Placeholder from "./ui/Placeholder";
import { fetchSettings, saveSettings, clearSettingsRemote, LlmSettings } from "../lib/settings/client";
import {
  COMPACT_CUSTOM_MAX,
  COMPACT_CUSTOM_MIN,
  COMPACT_PRESETS,
  compactThresholdsFromSettings,
  isValidCustom,
  primeCompactThresholds,
  type CompactThresholds,
} from "../lib/chat/compactConfig";
import {
  DEFAULT_APPEARANCE,
  loadAppearance,
  saveAppearance,
  applyAppearance,
  loadShowReasoning,
  saveShowReasoning,
  applyShowReasoning,
  type Appearance,
  type Density,
  type MessageWidth,
  type RukeTheme,
  type TextSize,
} from "../lib/ui/appearance";
import "../styles/settings.css";

const URL_RE = /^https?:\/\/\S+$/;

/** The three context presets, shown with their "k" suffix. */
const PRESET_LABELS: Array<{ value: number; label: string }> = [
  { value: 32_000, label: "32k" },
  { value: 64_000, label: "64k" },
  { value: 128_000, label: "128k" },
  { value: 256_000, label: "256k" },
];

/* ── V7 modal navigation ───────────────────────────────────────────────
   The four real tabs keep their exact testids (settings-tab-*); Appearance
   and Profile are new and REAL (frontend-only); Models / Connectors /
   Mods / Ruke Code are V7 surfaces Ruke does not implement yet — they are
   (ph)-marked per the placeholder policy. Shortcuts lists real shortcuts.
   The Reasoning tab was REMOVED on user request 2026-12-09 — effort lives
   under the composer input (EffortControl), not in settings. */
type SettingsTab =
  | "context" | "endpoint" | "capabilities" | "engines"
  | "appearance" | "profile" | "models" | "connectors" | "mods" | "code" | "shortcuts";

const NAV: Array<{ id: SettingsTab; label: string; ph?: boolean }> = [
  { id: "context", label: "Context" },
  { id: "endpoint", label: "Endpoint" },
  { id: "capabilities", label: "Capabilities" },
  { id: "engines", label: "Engines" },
  { id: "appearance", label: "Appearance" },
  { id: "profile", label: "Profile" },
  { id: "models", label: "Models", ph: true },
  { id: "connectors", label: "Connectors", ph: true },
  { id: "mods", label: "Mods", ph: true },
  { id: "code", label: "Ruke Code", ph: true },
  { id: "shortcuts", label: "Shortcuts" },
];

// Dark-only per user request 2026-12-09 (charcoal/beige cards removed).
const THEME_CARDS: Array<{ id: RukeTheme; label: string; desc: string; aria: string }> = [
  { id: "black", label: "Black", desc: "Pure, minimal black", aria: "Black theme" },
];

const DENSITY_OPTIONS: Array<{ id: Density; label: string }> = [
  { id: "compact", label: "Compact" },
  { id: "comfortable", label: "Comfortable" },
  { id: "airy", label: "Airy" },
];

const WIDTH_OPTIONS: Array<{ value: MessageWidth; label: string }> = [
  { value: "820", label: "Focused · 820px" },
  { value: "980", label: "Comfortable · 980px" },
  { value: "1180", label: "Wide · 1180px" },
  { value: "fluid", label: "Fluid · Screen aware" },
];

const TEXT_SIZE_OPTIONS: Array<{ id: TextSize; label: string }> = [
  { id: "small", label: "Small" },
  { id: "default", label: "Default" },
  { id: "large", label: "Large" },
];

/* Real shortcuts only — verified against the handlers in page.tsx,
   useSidebarResize, Sidebar and ChatInput. No invented bindings. */
const SHORTCUT_GROUPS: Array<{ group: string; rows: Array<[string, string]> }> = [
  {
    group: "Chat",
    rows: [
      ["Send message", "Enter — Shift+Enter adds a new line."],
      ["Skill menu", "Type / to open it; Up/Down to move, Tab or Enter to complete."],
      ["Compact now", "/compact folds the open conversation."],
    ],
  },
  {
    group: "Workspace",
    rows: [
      ["New chat", "Ctrl+Shift+N (Cmd+Shift+N on Mac)."],
      ["Toggle sidebar", "Ctrl+B (Cmd+B on Mac) — desktop."],
      ["Resize sidebar", "Drag the right edge; focus the handle for arrows (±8, Shift ±32) or Home/End. Double-click resets the width."],
    ],
  },
  {
    group: "Dialogs",
    rows: [
      ["Close menus and dialogs", "Escape."],
    ],
  },
];

interface SettingsMenuProps {
  /** Manual "Compact now" trigger (the hook's compact()). */
  onCompactNow?: () => void;
}

/**
 * The top-right settings surface — V7 centered modal (styles/settings.css).
 * Houses the five REAL tabs (reasoning effort, auto-compact context, LLM
 * endpoint, capabilities, engines) with their exact testids, the new REAL
 * Appearance panel (theme/density/message-width/text-size/outlines/glass/
 * show-reasoning — frontend-only via lib/ui/appearance), (ph)-marked V7
 * panels, and a Shortcuts panel listing real bindings.
 */
export default function SettingsMenu({ onCompactNow }: SettingsMenuProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<SettingsTab>("context");
  const [profileName, setProfileName] = useState<string>(DEFAULT_USER_NAME);
  const [settings, setSettings] = useState<LlmSettings>({});
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<"ok" | "err" | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<"ok" | "fail" | null>(null);
  // Auto-compact context state
  const [compact, setCompact] = useState<CompactThresholds>({ auto: 0, tokens: 0 });
  const [customInput, setCustomInput] = useState<string>("");
  // Appearance (frontend-only; lib/ui/appearance persists + applies it)
  const [appearance, setAppearance] = useState<Appearance>(DEFAULT_APPEARANCE);
  const [showReasoning, setShowReasoning] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  // True once the user touched any compact control this menu-open cycle. The
  // load-on-open fetch can resolve AFTER a fast first click (cold dev-server
  // compile makes /api/settings slow); without this guard that fetch clobbers
  // the just-clicked preset/toggle back to the on-disk value.
  const compactDirtyRef = useRef(false);

  // Load settings once the menu is opened.
  useEffect(() => {
    if (!open) return;
    compactDirtyRef.current = false;
    setProfileName(loadProfileName());
    let ignore = false;
    fetchSettings().then((s) => {
      if (ignore) return;
      setSettings(s);
      setUrl(s.llm_api_url ?? "");
      setKey(s.llm_api_key ?? "");
      if (compactDirtyRef.current) return; // user already chose — don't overwrite
      const t = compactThresholdsFromSettings(s as Record<string, unknown>);
      setCompact(t);
      // Seed the input from the saved threshold; empty (not "0") when unset,
      // otherwise "0" trips the 8k–1M validator on every open and Save is
      // permanently disabled.
      setCustomInput(t.tokens > 0 ? String(t.tokens) : "");
    });
    return () => { ignore = true; };
  }, [open]);

  // Sync appearance state on open (AppearanceInit applied the stored values
  // at mount; this keeps the panel in step with anything changed elsewhere).
  useEffect(() => {
    if (!open) return;
    setAppearance(loadAppearance());
    setShowReasoning(loadShowReasoning());
  }, [open]);

  // Persist + apply every appearance change live.
  useEffect(() => {
    if (!open) return;
    saveAppearance(appearance);
    applyAppearance(appearance);
  }, [appearance, open]);

  const updateAppearance = useCallback((patch: Partial<Appearance>) => {
    setAppearance((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateShowReasoning = useCallback((on: boolean) => {
    setShowReasoning(on);
    saveShowReasoning(on);
    applyShowReasoning(on);
  }, []);

  const commitProfileName = useCallback(() => {
    saveProfileName(profileName);
  }, [profileName]);

  // The sidebar account gear opens the modal through this event; the
  // topbar gear was removed 2026-12-09 (single entry point).
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(RUKE_OPEN_SETTINGS_EVENT, on);
    return () => window.removeEventListener(RUKE_OPEN_SETTINGS_EVENT, on);
  }, []);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const flashClear = useCallback(() => {
    setTimeout(() => setFlash(null), 2000);
  }, []);

  const handleSave = useCallback(async () => {
    setSaving(true);
    setFlash(null);
    try {
      const patch: LlmSettings = {};
      const trimmedUrl = url.trim();
      if (trimmedUrl) {
        if (!URL_RE.test(trimmedUrl)) {
          setFlash("err");
          setSaving(false);
          return;
        }
        patch.llm_api_url = trimmedUrl;
      } else if (settings.llm_api_url) {
        // Explicitly clear: fall back to env / hardcoded default.
        patch.llm_api_url = undefined as unknown as string;
      }
      const trimmedKey = key.trim();
      if (trimmedKey !== (settings.llm_api_key ?? "")) {
        patch.llm_api_key = trimmedKey;
      }
      await saveSettings(patch);
      setFlash("ok");
      flashClear();
    } catch {
      setFlash("err");
      flashClear();
    } finally {
      setSaving(false);
    }
  }, [url, key, settings, flashClear]);

  const handleReset = useCallback(async () => {
    setSaving(true);
    setFlash(null);
    try {
      await clearSettingsRemote();
      setUrl("");
      setKey("");
      setSettings({});
      setFlash("ok");
      flashClear();
    } catch {
      setFlash("err");
      flashClear();
    } finally {
      setSaving(false);
    }
  }, [flashClear]);

  const handleTest = useCallback(async () => {
    if (!url.trim() || !URL_RE.test(url.trim())) return;
    setTesting(true);
    setTestResult(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(url.trim(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(key.trim() ? { Authorization: "Bearer " + key.trim() } : {}),
        },
        body: JSON.stringify({
          model: "default",
          messages: [{ role: "user", content: "Reply with exactly: OK" }],
          max_tokens: 4,
          stream: false,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        setTestResult("ok");
      } else {
        setTestResult("fail");
      }
    } catch {
      clearTimeout(timer);
      setTestResult("fail");
    } finally {
      setTesting(false);
    }
  }, [url, key]);

  /* ── Auto-compact context ──────────────────────────────────────────── */

  const customError = (() => {
    const n = parseInt(customInput, 10);
    if (customInput !== "" && (isNaN(n) || n < COMPACT_CUSTOM_MIN || n > COMPACT_CUSTOM_MAX)) {
      return `Enter ${COMPACT_CUSTOM_MIN.toLocaleString()} – ${COMPACT_CUSTOM_MAX.toLocaleString()}`;
    }
    return null;
  })();

  const handleCompactPreset = useCallback((tokens: number) => {
    compactDirtyRef.current = true;
    setCompact((prev) => ({ ...prev, tokens, auto: 1 }));
    // Keep the custom input in sync with the preset; a stale out-of-range
    // value would keep the validator error up and block Save.
    setCustomInput(String(tokens));
  }, []);

  const handleCompactCustom = useCallback(() => {
    const n = parseInt(customInput, 10);
    if (!isValidCustom(n)) return; // out of range: error is visible, keep last valid value
    compactDirtyRef.current = true;
    setCompact({ auto: 1, tokens: n });
  }, [customInput]);

  const handleCompactToggle = useCallback(() => {
    compactDirtyRef.current = true;
    if (compact.auto === 1) {
      setCompact({ auto: 0, tokens: compact.tokens });
      return;
    }
    // Turning on with no usable threshold would write "On · 0k" (a no-op the
    // send gate ignores); arm the default preset instead.
    const tokens = isValidCustom(compact.tokens) ? compact.tokens : COMPACT_PRESETS[0];
    setCompact({ auto: 1, tokens });
    setCustomInput(String(tokens));
  }, [compact]);

  const handleSaveCompact = useCallback(async () => {
    if (customError) return;
    setSaving(true);
    setFlash(null);
    try {
      await saveSettings({ compact_thresholds: compact } as unknown as LlmSettings);
      // Keep the chat hook's gate fresh: fetchCompactThresholds() returns
      // the module cache once primed, so a mid-session save must push
      // through here or auto-compact would keep the stale threshold.
      primeCompactThresholds(compact);
      setFlash("ok");
      flashClear();
    } catch {
      setFlash("err");
      flashClear();
    } finally {
      setSaving(false);
    }
  }, [compact, customError, flashClear]);

  const statusLine = (() => {
    if (flash === "ok") return <span className="set-status is-ok">Saved ✓</span>;
    if (flash === "err") return <span className="set-status">Invalid URL</span>;
    if (testResult === "ok") return <span className="set-status is-ok">Connected</span>;
    if (testResult === "fail") return <span className="set-status">Unreachable</span>;
    return null;
  })();

  // Topbar gear removed on user request 2026-12-09 — nothing renders while
  // closed so the top bar keeps no empty slot; the modal is fixed-position,
  // so hosting it inside the topbar flex is harmless.
  if (!open) return null;

  return (
    <div className="relative" ref={ref}>
      {open && (
        <div className="modal-backdrop" onClick={() => setOpen(false)}>
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Settings"
          >
            <aside className="modal-side">
              <div className="modal-title">Settings</div>
              <nav className="settings-nav">
                {NAV.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => setTab(n.id)}
                    data-testid={`settings-tab-${n.id}`}
                    className={cn(tab === n.id && "active")}
                    aria-current={tab === n.id ? "page" : undefined}
                  >
                    {n.label}
                    {n.ph && <Placeholder />}
                  </button>
                ))}
              </nav>
            </aside>

            <main className="modal-main">
              {tab === "context" && (
                /* ── Context panel: auto-compact threshold ───────────── */
                <section className="panel" data-testid="settings-context-tab">
                  <h2>Context</h2>
                  <p className="lead">
                    When the conversation reaches the threshold, older turns are folded
                    into a single summary before the next reply.
                  </p>
                  <div className="setting-group">
                    <h3>Auto-compact</h3>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Auto-compact context</strong>
                        <small>Fold older turns into one summary when the threshold is reached.</small>
                      </div>
                      <button
                        type="button"
                        onClick={handleCompactToggle}
                        role="switch"
                        aria-checked={compact.auto === 1}
                        aria-label="Auto-compact context"
                        data-testid="compact-toggle"
                        data-state={compact.auto === 1 ? "on" : "off"}
                        className="switch"
                      />
                    </div>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Presets</strong>
                        <small>32k, 64k, 128k or 256k tokens.</small>
                      </div>
                      <div className="seg" role="group" aria-label="Compact threshold presets">
                        {PRESET_LABELS.map((p) => (
                          <button
                            key={p.value}
                            type="button"
                            onClick={() => handleCompactPreset(p.value)}
                            data-testid={`compact-preset-${p.label}`}
                            aria-pressed={compact.auto === 1 && compact.tokens === p.value}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Custom threshold</strong>
                        <small>Applied when you leave the field or press Enter.</small>
                        {customError ? (
                          <p className="set-error" data-testid="compact-custom-error">{customError}</p>
                        ) : (
                          <p className="set-hint">
                            {COMPACT_CUSTOM_MIN.toLocaleString()} – {COMPACT_CUSTOM_MAX.toLocaleString()} tokens
                          </p>
                        )}
                      </div>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={COMPACT_CUSTOM_MIN}
                        max={COMPACT_CUSTOM_MAX}
                        step={1000}
                        value={customInput}
                        onChange={(e) => setCustomInput(e.target.value)}
                        onBlur={handleCompactCustom}
                        onKeyDown={(e) => { if (e.key === "Enter") handleCompactCustom(); }}
                        placeholder={`${COMPACT_CUSTOM_MIN} – ${COMPACT_CUSTOM_MAX}`}
                        data-testid="compact-custom-input"
                        className={cn("set-input set-input-mono", customError && "has-error")}
                      />
                    </div>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Current threshold</strong>
                        <small className="set-status" data-testid="compact-status">
                          {compact.auto === 1
                            ? `On · ${Math.round(compact.tokens / 1000)}k`
                            : "Off"}
                        </small>
                      </div>
                      <button
                        type="button"
                        onClick={handleSaveCompact}
                        disabled={saving || !!customError}
                        data-testid="compact-save"
                        className="set-btn set-btn-primary"
                      >
                        {saving ? <Loader2 className="ui-icon animate-spin" /> : null}
                        Save
                      </button>
                    </div>

                    {/* Manual compaction of the open conversation (same as /compact). */}
                    <div className="setting-row">
                      <div className="grow">
                        <strong>Manual compaction</strong>
                        <small>Fold the open conversation now — same as the /compact command.</small>
                      </div>
                      <button
                        type="button"
                        onClick={() => { onCompactNow?.(); setOpen(false); }}
                        disabled={!onCompactNow}
                        data-testid="compact-now"
                        className="set-btn"
                      >
                        <GitMerge className="ui-icon" />
                        Compact now
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {tab === "capabilities" && (
                <section className="panel">
                  <h2>Capabilities</h2>
                  <p className="lead">Live status of Ruke's ML capability backend.</p>
                  <CapabilityStatusPanel active={open && tab === "capabilities"} />
                </section>
              )}

              {tab === "engines" && (
                <section className="panel">
                  <h2>Engines</h2>
                  <p className="lead">OCR engine choice; speech is fixed to Parakeet.</p>
                  <EnginesSettings active={open && tab === "engines"} />
                </section>
              )}

              {tab === "endpoint" && (
                <section className="panel">
                  <h2>Endpoint</h2>
                  <p className="lead">The LLM endpoint Ruke uses — saved to settings.json.</p>

                  <div className="setting-group">
                    <h3>API Endpoint</h3>
                    <input
                      type="url"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") handleSave(); }}
                      placeholder="http://127.0.0.1:8080/v1/chat/completions"
                      className={cn("set-input set-input-mono", url && !URL_RE.test(url.trim()) && "has-error")}
                      data-testid="settings-endpoint-input"
                    />
                    {url && !URL_RE.test(url.trim()) && (
                      <p className="set-error">Enter a full URL (http:// or https://)</p>
                    )}
                  </div>

                  <div className="setting-group">
                    <h3>API Key</h3>
                    <input
                      type="password"
                      value={key}
                      onChange={(e) => setKey(e.target.value)}
                      placeholder="no-key"
                      className="set-input set-input-mono"
                      data-testid="settings-key-input"
                    />
                  </div>

                  {/* Status line */}
                  {statusLine && <div className="mb-3">{statusLine}</div>}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={saving}
                      data-testid="settings-save"
                      className="set-btn set-btn-primary"
                    >
                      {saving ? <Loader2 className="ui-icon animate-spin" /> : null}
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={handleTest}
                      disabled={testing || !url.trim() || !URL_RE.test(url.trim())}
                      data-testid="settings-test"
                      className="set-btn"
                    >
                      {testing ? <Loader2 className="ui-icon animate-spin" /> : "Test"}
                    </button>
                    <button
                      type="button"
                      onClick={handleReset}
                      title="Delete settings.json — revert to .env / defaults"
                      className="set-btn set-btn-icon"
                      aria-label="Reset settings"
                      data-testid="settings-reset"
                    >
                      <Trash2 className="ui-icon" />
                    </button>
                  </div>
                </section>
              )}

              {tab === "appearance" && (
                <section className="panel">
                  <h2>Appearance</h2>
                  <p className="lead">Minimal by default. No decorative gradients or unnecessary chrome.</p>

                  <div className="setting-group">
                    <h3>Theme</h3>
                    <div className="theme-preview">
                      {THEME_CARDS.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          aria-label={t.aria}
                          aria-pressed={appearance.theme === t.id}
                          className={cn("theme-card", appearance.theme === t.id && "active")}
                          onClick={() => updateAppearance({ theme: t.id })}
                        >
                          <span className={cn("theme-card-sample", `theme-${t.id}`)} aria-hidden="true">
                            <i className="sample-sidebar" />
                            <i className="sample-content" />
                            <i className="sample-text" />
                            <i className="sample-bubble" />
                          </span>
                          <span className="theme-card-label">
                            <strong>{t.label}</strong>
                            <small>{t.desc}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="setting-group">
                    <h3>Density & Reading</h3>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Interface density</strong>
                        <small>Controls spacing throughout the app.</small>
                      </div>
                      <div className="seg" role="group" aria-label="Interface density">
                        {DENSITY_OPTIONS.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            aria-pressed={appearance.density === d.id}
                            onClick={() => updateAppearance({ density: d.id })}
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Message width</strong>
                        <small>Maximum width for reading long responses.</small>
                      </div>
                      <select
                        className="select"
                        aria-label="Message width"
                        value={appearance.messageWidth}
                        onChange={(e) => updateAppearance({ messageWidth: e.target.value as MessageWidth })}
                      >
                        {WIDTH_OPTIONS.map((w) => (
                          <option key={w.value} value={w.value}>{w.label}</option>
                        ))}
                      </select>
                    </div>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Text size</strong>
                        <small>Changes chat and interface text together while preserving hierarchy.</small>
                      </div>
                      <div className="seg" role="group" aria-label="Text size">
                        {TEXT_SIZE_OPTIONS.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            aria-pressed={appearance.textSize === s.id}
                            onClick={() => updateAppearance({ textSize: s.id })}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Reduce outlines</strong>
                        <small>Use tonal surfaces instead of borders where possible.</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={appearance.reduceOutlines}
                        aria-label="Reduce outlines"
                        className="switch"
                        onClick={() => updateAppearance({ reduceOutlines: !appearance.reduceOutlines })}
                      />
                    </div>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Subtle glass</strong>
                        <small>Allow restrained blur only for overlays and floating UI.</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={appearance.glass}
                        aria-label="Subtle glass"
                        className="switch"
                        onClick={() => updateAppearance({ glass: !appearance.glass })}
                      />
                    </div>

                    <div className="setting-row">
                      <div className="grow">
                        <strong>Show reasoning</strong>
                        <small>Show the reasoning blocks on assistant replies.</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={showReasoning}
                        aria-label="Show reasoning blocks"
                        className="switch"
                        onClick={() => updateShowReasoning(!showReasoning)}
                      />
                    </div>
                  </div>
                </section>
              )}

              {tab === "profile" && (
                <section className="panel">
                  <h2>Profile</h2>
                  <p className="lead">Your display name across Ruke.</p>
                  <div className="setting-group">
                    <h3>Name</h3>
                    <div className="setting-row">
                      <div className="grow">
                        <strong>Display name</strong>
                        <small>
                          Shown in the sidebar row and the greeting. Saved when
                          you leave the field or press Enter.
                        </small>
                      </div>
                      <input
                        type="text"
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                        onBlur={commitProfileName}
                        onKeyDown={(e) => { if (e.key === "Enter") commitProfileName(); }}
                        placeholder={DEFAULT_USER_NAME}
                        aria-label="Display name"
                        data-testid="profile-name-input"
                        className="set-input"
                      />
                    </div>
                  </div>
                </section>
              )}

              {/* ── V7 panels Ruke does not implement yet — (ph)-marked ── */}
              {tab === "models" && (
                <section className="panel">
                  <h2>Models <Placeholder /></h2>
                  <p className="lead">Local-first routing with optional cloud escalation.</p>
                </section>
              )}

              {tab === "connectors" && (
                <section className="panel">
                  <h2>Connectors <Placeholder /></h2>
                  <p className="lead">Placeholder integrations for future implementation.</p>
                </section>
              )}

              {tab === "mods" && (
                <section className="panel">
                  <h2>Mods <Placeholder /></h2>
                  <p className="lead">Small interface and workflow add-ons. Toggle them without changing the core UI.</p>
                </section>
              )}

              {tab === "code" && (
                <section className="panel">
                  <h2>Ruke Code <Placeholder /></h2>
                  <p className="lead">Session execution, remote access, and long-running work.</p>
                </section>
              )}

              {tab === "shortcuts" && (
                <section className="panel">
                  <h2>Keyboard shortcuts</h2>
                  <p className="lead">Common commands for navigation and session control.</p>
                  {SHORTCUT_GROUPS.map((g) => (
                    <div className="setting-group" key={g.group}>
                      <h3>{g.group}</h3>
                      {g.rows.map(([label, detail]) => (
                        <div className="setting-row" key={label}>
                          <div className="grow">
                            <strong>{label}</strong>
                            <small>{detail}</small>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </section>
              )}
            </main>

            {/* Close X anchored to the modal frame, NOT inside the scrolling
                main — it stays reachable at any scroll depth (user report
                2026-12-09). */}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="icon-btn close-modal"
              aria-label="Close settings"
            >
              <X className="ui-icon" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
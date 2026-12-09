"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Paperclip, X, StopCircle, SlidersHorizontal, Loader2, AlertCircle, Check, Blocks, ChevronDown, Plus, Mic, AudioWaveform, Sparkles, ArrowUp, RotateCw } from "lucide-react";
import type { Attachment } from "../lib/types";
import type { EffortLevel } from "../lib/types";
import type { SkillRecord } from "../lib/skills/types";
import { meterText, meterTooltip, type TokenMeterSnapshot } from "../lib/chat/tokenMeter";
import { canRemove, canRetry, canSend, chipPhase, composerPhase } from "../lib/chat/composerGate";
import { fetchSkills } from "../lib/skills/client-cache";
import { validateAttachment, processAttachment, ACCEPT_EXTENSIONS } from "../lib/files";
import SkillsModal from "./SkillsModal";
import { cn } from "../lib/utils";
import { RUKE_OPEN_ANNOTATION_EVENT } from "../lib/browser-client/browserClient";
import { RUKE_COMPOSER_PREFILL_EVENT } from "../lib/chat/composerPrefill";
import "../styles/composer.css";
import pLimit from "p-limit";

/**
 * I15c: file reads run at most THREE at a time. N pasted files used to fire
 * N simultaneous server extractions, each spinning up its own ffmpeg/whisper
 * on the same laptop — the upload queue starved the model and the machine.
 */
const readLimit = pLimit(3);

const EFFORT_LEVELS: EffortLevel[] = ["off", "low", "medium", "high", "max"];
const EFFORT_LABEL: Record<EffortLevel, string> = {
  off: "Off", low: "Low", medium: "Medium", high: "High", max: "Max",
};

interface ChatInputProps {
  /** Returns ACCEPTANCE: true = the turn started, false = the send owner
   *  refused (busy, nothing sendable). The draft and tray clear only on
   *  acceptance (F153) — a refused send leaves both exactly as they were. */
  onSend: (text: string, attachments: Attachment[]) => boolean | Promise<boolean>;
  onStop: () => void;
  isLoading: boolean;
  effort: EffortLevel;
  onEffortChange: (effort: EffortLevel) => void;
  isResearchMode: boolean;
  onModeToggle: () => void;
  onAttachmentsChange: (attachments: Attachment[]) => void;
  /**
   * Fired when the user types `/compact` (the manual context-compaction
   * command). Absent = the command is not offered in this surface.
   */
  onCompactCommand?: () => void;
  /** Render as centered hero input (empty state) or bottom bar (chat active) */
  variant?: "hero" | "bar";
  /**
   * Live token stats (speed + context filled / max) shown in the bar's meta
   * row. All values come from /api/model-stats and the stream's own server
   * usage frames — never fabricated. Absent = meter hidden.
   */
  tokenMeter?: TokenMeterSnapshot;
}

/**
 * RUKE composer — one flat token shell (styles/composer.css carries the V7
 * .composer / .true-home-composer laws). All control slots keep a fixed
 * footprint so the layout never shifts while typing / streaming / loading;
 * the input grows with content up to a max height, then scrolls internally.
 */
export default function ChatInput({
  onSend, onStop, isLoading,
  effort, onEffortChange, isResearchMode, onModeToggle,
  onAttachmentsChange, onCompactCommand, variant = "bar", tokenMeter,
}: ChatInputProps) {
  const [value, setValue] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [showSkillsModal, setShowSkillsModal] = useState(false);
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const plusRef = useRef<HTMLDivElement>(null);
  const dragCounter = useRef(0);
  // I15c: in-flight read per attachment id (queued or running) so removing
  // the chip aborts the work instead of letting it finish for nothing.
  const attachAborts = useRef<Map<string, AbortController>>(new Map());
  // B11: the picked File behind each attachment id — a failed read is
  // RETRYABLE, and the browser gives no way back to the File once the
  // picker closes, so the reference is retained here for the chip's Retry.
  const attachFiles = useRef<Map<string, File>>(new Map());

  // Shared cross-component cache with in-flight dedup: the hero + bar
  // instances (and their remounts on view swaps) used to fire 2–4 identical
  // GET /api/skills back-to-back per page load; concurrent callers now share
  // one request, and a later mount reuses its fresh result.
  const refreshSkills = useCallback((force = false) => {
    fetchSkills(force).then(setSkills);
  }, []);

  useEffect(() => { refreshSkills(); }, [refreshSkills]);

  // The skills modal owns install/save/delete, which invalidate the shared
  // cache — re-read it when the modal closes so slash autocomplete stays
  // current without polling on every keystroke.
  const skillsModalWasOpen = useRef(false);
  useEffect(() => {
    if (skillsModalWasOpen.current && !showSkillsModal) refreshSkills(true);
    skillsModalWasOpen.current = showSkillsModal;
  }, [showSkillsModal, refreshSkills]);

  // Slash autocomplete: only while the whole value is one "/word" token.
  const slashCandidates = useMemo(() => {
    const partial = /^\/([a-z0-9._-]*)$/i.exec(value);
    if (!partial) return [];
    const query = partial[1].toLowerCase();
    return skills
      .filter(s => s.enabled && s.skillName.toLowerCase().startsWith(query))
      .slice(0, 8);
  }, [value, skills]);

  useEffect(() => { setSlashDismissed(false); setSlashIndex(0); }, [value]);

  // Hero "+" popover dismissal (outside click / Escape), same contract as the
  // other popovers so two menus can never be open at once.
  useEffect(() => {
    if (!plusOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!plusRef.current?.contains(e.target as Node)) setPlusOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPlusOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [plusOpen]);

  const pickSlashSkill = useCallback((skillName: string) => {
    setValue("/" + skillName + " ");
    setTimeout(() => textareaRef.current?.focus(), 0);
  }, []);

  // Browser Use (Phase 12): the Browser Panel hands a parked comment to
  // the composer through this event. The text arrives fully assembled
  // (grammar pinned in lib/browser-client/annotationPrompt) and already
  // ends on "## My request:" — the block is PREPENDED so the human's
  // typed request stays the governing instruction and every page-derived
  // detail above it sits under the untrusted-evidence marker.
  useEffect(() => {
    const onAnnotation = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as { text?: unknown } | undefined;
      const text = detail?.text;
      if (typeof text !== "string" || !text) return;
      setValue((prev) => (prev.trim() ? `${text}\n${prev}` : text));
      setTimeout(() => textareaRef.current?.focus(), 0);
    };
    document.addEventListener(RUKE_OPEN_ANNOTATION_EVENT, onAnnotation);
    return () => document.removeEventListener(RUKE_OPEN_ANNOTATION_EVENT, onAnnotation);
  }, []);

  // V7 true-home quiet-actions (suggestion chips): removed from the landing
  // on 2026-12-09 per user request ("will add later") — the listener stays
  // so re-adding the chips only needs the page.tsx markup back. The chip
  // text REPLACES the draft (the hero state is a fresh chat) and the caret
  // lands in the textarea.
  useEffect(() => {
    const onPrefill = (ev: Event) => {
      const text = (ev as CustomEvent).detail?.text;
      if (typeof text !== "string" || !text) return;
      setValue(text);
      setTimeout(() => textareaRef.current?.focus(), 0);
    };
    document.addEventListener(RUKE_COMPOSER_PREFILL_EVENT, onPrefill);
    return () => document.removeEventListener(RUKE_COMPOSER_PREFILL_EVENT, onPrefill);
  }, []);

  const isHero = variant === "hero";

  // Grow the textarea with content, capped — then it scrolls internally so
  // the composer's footprint (and the app) never gets pushed out of place.
  // Caps match composer.css max-heights (hero 145, bar 112) so JS never
  // fights the CSS.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, isHero ? 145 : 112) + "px";
  }, [value, isHero]);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current++;
    setIsDragging(true);
  }, []);
  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current--;
    if (dragCounter.current <= 0) { setIsDragging(false); dragCounter.current = 0; }
  }, []);
  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    dragCounter.current = 0;
    addFiles(Array.from(e.dataTransfer.files));
  }, []);

  const updateAttachment = useCallback((id: string, next: Attachment) => {
    setAttachments(prev => {
      const u = prev.map(a => (a.id === id ? next : a));
      onAttachmentsChange(u);
      return u;
    });
  }, [onAttachmentsChange]);

  const addFiles = useCallback((files: File[]) => {
    const accepted: { att: Attachment; file: File }[] = [];
    for (const f of files) {
      try { accepted.push({ att: validateAttachment(f), file: f }); }
      catch (err: any) { console.warn("Skipped:", err.message); }
    }
    if (!accepted.length) return;

    setAttachments(prev => {
      const u = [...prev, ...accepted.map(a => a.att)];
      onAttachmentsChange(u);
      return u;
    });

    // Read each file into something the model can be shown — text, an image,
    // a transcript, sampled frames — and move its chip along as that lands.
    // The read is bound to an AbortController: removing the chip (or a
    // future cancel affordance) stops the server-side extraction mid-grind.
    for (const { att, file } of accepted) {
      attachFiles.current.set(att.id, file);
      const ctrl = new AbortController();
      attachAborts.current.set(att.id, ctrl);
      void readLimit(() => {
        // F91 (2026-11-23): "Queued" is the readLimit queue; the moment a slot
        // opens the read is LIVE, and the chipPhase law (composerGate) says the
        // chip shows "Reading…" for that window. The F91 browser rows grade the
        // handoff milestones queued -> processing -> ready, so the chip must
        // carry the processing phase the whole time the server read runs —
        // a chip stuck at "Queued" through a 36 s GPU handoff shows the user
        // a queue state for work that is already on the slot.
        updateAttachment(att.id, { ...att, status: "processing" });
        return processAttachment(file, att, ctrl.signal);
      })
        .then(next => updateAttachment(att.id, next))
        .finally(() => attachAborts.current.delete(att.id));
    }
  }, [onAttachmentsChange, updateAttachment]);

  // B11 Retry: re-run the read of a failed attachment with its retained File.
  // The chip moves back to "processing" — which closes the Send gate again,
  // so a retry can never race a send over evidence that is mid-flight.
  const retryAttachment = useCallback((id: string) => {
    const file = attachFiles.current.get(id);
    const target = attachments.find(a => a.id === id);
    if (!file || !target || !canRetry(target)) return;
    const base: Attachment = { ...target, status: "processing", error: undefined };
    updateAttachment(id, base);
    const ctrl = new AbortController();
    attachAborts.current.set(id, ctrl);
    void readLimit(() => processAttachment(file, base, ctrl.signal))
      .then(next => updateAttachment(id, next))
      .finally(() => attachAborts.current.delete(id));
  }, [attachments, updateAttachment]);

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const imgs = Array.from(e.clipboardData.items)
      .filter(i => i.type.startsWith("image/"))
      .map(i => i.getAsFile()).filter(Boolean) as File[];
    if (imgs.length) { e.preventDefault(); addFiles(imgs); }
  }, [addFiles]);

  // B11: every send decision is the pure gate (lib/chat/composerGate) —
  // Send disabled while a file is being read (on scanned PDFs/audio that
  // window is the exclusive Strata handoff: unload, process, persist
  // evidence, restore the model); Send enables when the extract response
  // lands "ready" = evidence persisted AND restoration done (B10), never
  // by polling. A closed gate leaves the draft UNTOUCHED: the textarea is
  // never disabled and a swallowed Enter edits nothing.
  const gate = { text: value, attachments, isLoading };
  const phase = composerPhase(gate);
  const anyFailed = attachments.some(a => a.status === "error");
  const sendTitle = phase === "reading"
    ? "Reading attached files…"
    : anyFailed
      ? "A file failed to read — Retry or Remove it"
      : "Send";

  const handleSend = useCallback(() => {
    const trimmed = value.trim();
    // The gate: content, no attachment mid-read, no turn generating, no
    // failed chip in the tray. Closed = silent no-op, draft preserved.
    if (!canSend({ text: value, attachments, isLoading })) return;
    // `/compact` is a local command, not a prompt for the model.
    if (/^\/compact\s*$/i.test(trimmed)) {
      onCompactCommand?.();
      setValue("");
      setTimeout(() => textareaRef.current?.focus(), 0);
      return;
    }
    const ready = attachments.filter(a => a.status === "ready");
    // F153 (2026-11-24): clear ONLY on acceptance. The send owner answers
    // true when the turn started and false when it refused (busy); a refused
    // send leaves the draft and tray EXACTLY as they were. Previously the
    // tray emptied before the owner ran, and an attachment-only send — which
    // the gate opens — was silently dropped: the ready file was destroyed
    // and nothing was asked.
    const clear = () => {
      setValue("");
      // The gate only opens with EVERY attachment ready, so the tray empties.
      for (const a of attachments) attachFiles.current.delete(a.id);
      setAttachments([]);
      onAttachmentsChange([]);
      setTimeout(() => textareaRef.current?.focus(), 0);
    };
    const result = onSend(trimmed, ready);
    if (result instanceof Promise) void result.then(accepted => { if (accepted) clear(); });
    else if (result) clear();
  }, [value, isLoading, attachments, onSend, onAttachmentsChange, onCompactCommand]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const menuOpen = slashCandidates.length > 0 && !slashDismissed;
    if (menuOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex(i => (i + 1) % slashCandidates.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex(i => (i - 1 + slashCandidates.length) % slashCandidates.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        pickSlashSkill(slashCandidates[Math.min(slashIndex, slashCandidates.length - 1)].skillName);
        return;
      }
      if (e.key === "Escape") { e.preventDefault(); setSlashDismissed(true); return; }
    }
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }, [handleSend, slashCandidates, slashDismissed, slashIndex, pickSlashSkill]);

  const removeAttachment = useCallback((id: string) => {
    // I15c: a chip removed mid-read aborts its queued/running extraction —
    // ffmpeg/whisper stop for a file nobody asked for anymore.
    attachAborts.current.get(id)?.abort();
    attachAborts.current.delete(id);
    attachFiles.current.delete(id);
    setAttachments(prev => { const u = prev.filter(a => a.id !== id); onAttachmentsChange(u); return u; });
  }, [onAttachmentsChange]);

  const hasContent = value.trim().length > 0 || attachments.length > 0;

  const sendable = canSend(gate);

  // Shared "+" popover (hero and bar): files, skills, plugins (inert).
  // skills.spec pins this entry: button [aria-label="Add"] → menuitem "Skills".
  // Row metrics come from composer.css (.composer-menu, V7 menu law).
  const renderPlusMenu = () => (
    <div role="menu" onClick={e => e.stopPropagation()}
      className="composer-menu absolute bottom-11 left-0 z-30 w-48 py-1"
    >
      <button role="menuitem"
        onClick={() => { setPlusOpen(false); fileInputRef.current?.click(); }}>
        <Paperclip className="ui-icon" /> Add files or photos
      </button>
      <button role="menuitem"
        onClick={() => { setPlusOpen(false); setShowSkillsModal(true); }}>
        <Blocks className="ui-icon" /> Skills
      </button>
      {/* Placeholder — Plugins are not implemented yet. */}
      <button role="menuitem" disabled title="Plugins — coming soon">
        <Sparkles className="ui-icon" /> Plugins
      </button>
    </div>
  );

  return (
    <div
      onDragEnter={handleDragEnter} onDragOver={e => e.preventDefault()}
      onDragLeave={handleDragLeave} onDrop={handleDrop} onPaste={handlePaste}
      data-composer-variant={variant}
    >
      {isDragging && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center">
          <div className="px-10 py-5 rounded-2xl bg-[var(--theme-panel-2)] border border-[var(--theme-border)] text-[var(--theme-text)] text-base font-medium">
            Drop files to attach
          </div>
        </motion.div>
      )}

      <input ref={fileInputRef} type="file" multiple data-testid="file-input" accept={ACCEPT_EXTENSIONS}
        onChange={e => { const files = Array.from(e.target.files ?? []); if (files.length) addFiles(files); e.target.value = ""; }}
        className="hidden" />

      {attachments.length > 0 && (
        <div className="max-w-3xl mx-auto mb-2 px-4">
          <div className="flex flex-wrap gap-2">
            {attachments.map(att => { const chip = chipPhase(att); return (
              <div key={att.id} data-testid="attachment-chip" data-status={att.status}
                title={att.error ?? att.name}
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors duration-[120ms]",
                  att.status === "error"
                    ? "bg-[var(--theme-surface)] border-[var(--theme-border-strong)]"
                    : "bg-[var(--theme-surface-2)] border-[var(--theme-border)]",
                )}>
                <AttachmentStatusIcon status={att.status} />
                <span className="max-w-40 truncate text-[var(--theme-text-soft)]">
                  {att.name}
                </span>
                {/* B11 "phases shown": the visible read phase of this chip. */}
                {chip.label && (
                  <span data-testid="chip-phase"
                    className="text-[var(--theme-muted)] text-[10px] whitespace-nowrap">
                    {chip.label}
                  </span>
                )}
                <span className="text-[var(--theme-muted-2)] text-[10px]">{(att.size / 1024).toFixed(0)}K</span>
                {att.indexed && (
                  <span data-testid="indexed-badge"
                    className="px-1.5 py-0.5 rounded bg-[var(--theme-surface-3)] border border-[var(--theme-border)] text-[var(--theme-muted-2)] text-[10px] whitespace-nowrap">
                    indexed · {att.chunkCount ?? 0} chunks
                  </span>
                )}
                {canRetry(att) && (
                  <button onClick={() => retryAttachment(att.id)}
                    className="p-0.5 rounded text-[var(--theme-muted)] hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text-soft)] transition-colors duration-[120ms]"
                    aria-label={`Retry reading ${att.name}`} title={att.error ?? "Retry"}>
                    <RotateCw className="w-3 h-3" />
                  </button>
                )}
                {canRemove(att) && (
                  <button onClick={() => removeAttachment(att.id)}
                    className="p-0.5 rounded text-[var(--theme-muted)] hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text-soft)] transition-colors duration-[120ms]"
                    aria-label={`Remove ${att.name}`}>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ); })}
          </div>
        </div>
      )}

      <div className={cn("max-w-3xl mx-auto", isHero ? "px-0" : "px-4 pb-4")}>
        <div className={cn("relative", isHero ? "true-home-composer" : "composer")}>
          {slashCandidates.length > 0 && !slashDismissed && (
            <div
              data-testid="slash-skill-menu"
              className="composer-menu absolute bottom-full left-0 right-0 mb-2 z-30 py-1"
            >
              <div className="px-3 py-1.5 text-[10px] text-[var(--theme-muted-2)] uppercase tracking-widest font-medium">
                Skills — Enter or Tab to insert
              </div>
              {slashCandidates.map((s, i) => (
                <button
                  key={s.skillName}
                  onClick={() => pickSlashSkill(s.skillName)}
                  className={cn(
                    "w-full text-left px-3 py-1.5 text-xs transition-colors duration-[120ms] flex items-center gap-2",
                    i === Math.min(slashIndex, slashCandidates.length - 1)
                      ? "bg-[var(--theme-hover)] text-[var(--theme-text)]"
                      : "text-[var(--theme-muted)]",
                  )}
                >
                  <span className="font-mono text-[var(--theme-text-soft)]">/{s.skillName}</span>
                  {s.autoUse && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-[var(--theme-surface-3)] text-[var(--theme-muted-2)]">
                      auto
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-end gap-1.5">
            <textarea
              ref={textareaRef}
              value={value}
              onChange={e => setValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={isHero ? "How can I help you today?" : "Reply"}
              rows={1}
              aria-label="Message Ruke"
            />

            {/* Bar variant: single send affordance — the up-arrow glyph
                doubles as the send button (Enter sends too). Stable footprint. */}
            {!isHero && (isLoading ? (
              <button onClick={onStop}
                className="send"
                aria-label="Stop generating">
                <StopCircle className="ui-icon" />
              </button>
            ) : (
              <button onClick={handleSend} data-testid="send-button"
                disabled={!sendable}
                title={sendTitle === "Send" ? "Send (Enter)" : sendTitle}
                className="send"
                aria-label="Send message">
                <ArrowUp className="ui-icon" />
              </button>
            ))}
          </div>

          {/* Hero variant bottom row: "+" popover on the left, send/stop and
              inert voice placeholders on the right. */}
          {isHero && (
            <div className="home-composer-bottom justify-between">
              <div className="relative" ref={plusRef}>
                <button
                  onClick={() => setPlusOpen(v => !v)}
                  className="home-round-action"
                  aria-label="Add" aria-haspopup="menu" aria-expanded={plusOpen}
                >
                  <Plus className="ui-icon w-4 h-4" />
                </button>
                {plusOpen && renderPlusMenu()}
              </div>

              <div className="flex items-center gap-1">
                {isLoading ? (
                  <button onClick={onStop}
                    className="send"
                    aria-label="Stop generating">
                    <StopCircle className="ui-icon" />
                  </button>
                ) : hasContent ? (
                  <button onClick={handleSend} data-testid="send-button"
                    disabled={!sendable}
                    title={sendTitle}
                    className="send"
                    aria-label="Send message">
                    <ArrowUp className="ui-icon" />
                  </button>
                ) : null}

                {/* Voice controls — inert placeholders until a speech backend
                    is wired up; kept visible to match the target layout. */}
                <button disabled
                  className="home-inline-action icon-pair"
                  aria-label="Voice input" title="Voice input — coming soon">
                  <Mic className="ui-icon w-4 h-4" />
                  <ChevronDown className="w-3 h-3" />
                </button>
                <button disabled
                  className="home-inline-action"
                  aria-label="Voice settings" title="Dictation — coming soon">
                  <AudioWaveform className="ui-icon w-4 h-4" />
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Bar meta row (below the shell): add/voice cluster on the left,
            the live token meter centered, model / effort / mode on the right.
            Model shows the real alias ("Local" until read or offline); mode
            stays an inert placeholder. */}
        {!isHero && (
          <div className="composer-meta">
            <div className="relative flex items-center gap-0.5 justify-self-start" ref={plusRef}>
              <button
                onClick={() => setPlusOpen(v => !v)}
                className="meta-icon-btn"
                aria-label="Add" aria-haspopup="menu" aria-expanded={plusOpen}
              >
                <Plus className="ui-icon w-4 h-4" />
              </button>
              {plusOpen && renderPlusMenu()}
              {/* Voice controls — inert placeholders until a speech backend
                  is wired up; kept visible to match the target layout. */}
              <button disabled
                className="meta-icon-btn"
                aria-label="Voice input" title="Voice input — coming soon">
                <Mic className="ui-icon w-4 h-4" />
              </button>
              <button disabled
                className="meta-icon-btn icon-pair"
                aria-label="Voice settings" title="Dictation — coming soon">
                <AudioWaveform className="ui-icon w-4 h-4" />
                <ChevronDown className="w-3 h-3" />
              </button>
            </div>

            {/* Live token meter (replaces the old static safety note). Fixed
                footprint + tabular digits so the meta row never jitters while
                numbers tick. */}
            <span
              data-testid="token-meter"
              title={tokenMeter ? meterTooltip(tokenMeter) : undefined}
              className="select-none text-center tabular-nums whitespace-nowrap min-w-[15rem]"
            >
              {tokenMeter ? meterText(tokenMeter) : ""}
            </span>

            <div className="flex items-center gap-1.5 justify-self-end">
              <button className="meta-pill"
                title="Model selection — coming soon">
                {tokenMeter?.modelAlias || "Local"}
              </button>
              <EffortControl effort={effort} onEffortChange={onEffortChange} variant="text" />
              <button onClick={onModeToggle}
                aria-pressed={isResearchMode}
                title="Interaction mode — coming soon"
                className="meta-pill">
                {isResearchMode ? "Research" : "Manual"}
              </button>
            </div>
          </div>
        )}
      </div>

      <SkillsModal
        open={showSkillsModal}
        onClose={() => { setShowSkillsModal(false); refreshSkills(); }}
      />
    </div>
  );
}

/** Spinner / check / bang showing where an attachment is in its read. */
function AttachmentStatusIcon({ status }: { status: Attachment["status"] }) {
  if (status === "processing" || status === "pending")
    return <Loader2 className="w-3 h-3 animate-spin text-[var(--theme-muted)]" />;
  if (status === "error")
    return <AlertCircle className="w-3 h-3 text-[var(--theme-text-soft)]" />;
  return <Check className="w-3 h-3 text-[var(--theme-muted)]" />;
}

/**
 * Reasoning-effort selector: compact pill + popover. The pill keeps a stable
 * width (tabular, min-width) so the row never reflows when the label changes.
 */
export function EffortControl({ effort, onEffortChange, variant = "pill" }: {
  effort: EffortLevel;
  onEffortChange: (e: EffortLevel) => void;
  /** "pill" = composer control row; "text" = bare label for the landing row. */
  variant?: "pill" | "text";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        onEffortChange(EFFORT_LEVELS[Math.min(EFFORT_LEVELS.indexOf(effort) + 1, EFFORT_LEVELS.length - 1)]);
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        onEffortChange(EFFORT_LEVELS[Math.max(EFFORT_LEVELS.indexOf(effort) - 1, 0)]);
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, effort, onEffortChange]);

  const active = effort !== "off";

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        data-testid="effort-toggle"
        className={cn(
          "effort-trigger flex items-center justify-center gap-1 font-medium transition-colors duration-[120ms]",
          variant === "pill"
            ? "h-8 min-w-[4.5rem] px-2 rounded-lg text-[11px]"
            : "h-6 px-1 rounded text-[12px]",
          active && "is-active",
        )}
        aria-label={`Reasoning effort: ${EFFORT_LABEL[effort]}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {variant === "pill" && <SlidersHorizontal className="w-3 h-3" />}
        <span className="tabular-nums">{EFFORT_LABEL[effort]}</span>
        {variant === "pill" && (
          <ChevronDown className={cn("w-2.5 h-2.5 text-[var(--theme-muted-2)] transition-transform duration-[150ms]", open && "rotate-180")} />
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="composer-menu absolute bottom-9 right-0 z-30 w-36 py-1"
            role="menu"
          >
            <div className="px-3 py-1.5 text-[10px] text-[var(--theme-muted-2)] uppercase tracking-widest font-medium">
              Reasoning effort
            </div>
            {EFFORT_LEVELS.map(e => (
              <button
                key={e}
                role="menuitemradio"
                aria-checked={effort === e}
                onClick={() => { onEffortChange(e); setOpen(false); }}
                className={cn(
                  "w-full text-left px-3 py-1.5 text-xs transition-colors duration-[120ms] flex items-center gap-2",
                  effort === e ? "bg-[var(--theme-hover)] text-[var(--theme-text)]" : "text-[var(--theme-muted)]",
                )}>
                {effort === e && <span className="w-1 h-1 rounded-full bg-[var(--theme-text-soft)]" />}
                {EFFORT_LABEL[e]}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

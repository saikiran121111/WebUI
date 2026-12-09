"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowDown, AlertCircle, RefreshCw } from "lucide-react";
import ChatMessage from "../components/ChatMessage";
import ChatInput, { EffortControl } from "../components/ChatInput";
import SettingsMenu from "../components/SettingsMenu";
import TopBar from "../components/TopBar";
import ProgressChip from "../components/ProgressChip";
import { useProfileName } from "../lib/user";
import Sidebar from "../components/ui/Sidebar";
import RukeMark from "../components/ui/RukeMark";
import { cn } from "../lib/utils";
import { useSidebarResize } from "../hooks/useSidebarResize";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import RecentsModal from "../components/ui/RecentsModal";
import CompactDividerBadge from "../components/ui/CompactDividerBadge";
import "../styles/home.css";

// Browser Panel (Browser Use, Phase 3): lazy chunk, client-only — the
// panel decides its own visibility from lib/browser-client/browserStore,
// so the page mount is unconditional and cheap. Never in the initial
// bundle (CLAUDE.md §5.1).
const BrowserPanel = dynamic(() => import("../components/browser/BrowserPanel"), { ssr: false });
import type { Attachment, Conversation, ConversationMeta, EffortLevel } from "../lib/types";
import { useChat } from "../hooks/useChat";
import { createNavOwner } from "../lib/chat/navOwner";
import { showRetryBanner } from "../lib/chat/errorSurface";
import { useTokenMeter } from "../hooks/useTokenMeter";
import { listConversations, getConversation, saveConversation, deleteConversation as deleteConv, requestTitleGeneration } from "../lib/persistence";
import { buildDemoConversation } from "../lib/render/demoShowcase";
import {
  initialFollowState, reduceFollow, shouldPin, pinTarget, anchorTarget, PIN_TOLERANCE_PX,
  type FollowAction, type FollowState, type ScrollerGeometry,
} from "../lib/ui/scrollFollow";
import { getBrowserState } from "../lib/browser-client/browserStore";

function uid(prefix = ""): string {
  return prefix + Math.random().toString(36).slice(2, 11) + Date.now().toString(36);
}

export default function HomePage() {
  const [conversations, setConversations] = useState<ConversationMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  // Read at send time by the browser-session getter below (never re-renders).
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // V7 sidebar geometry (width / collapse / drag) — owned here so the .app
  // grid shell and the sidebar share one source of truth (sidebar.css).
  const resize = useSidebarResize();
  const [hasScrolledUp, setHasScrolledUp] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ id: string } | null>(null);
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(null);
  // Full-screen Recents browser (sidebar "View all" / browse icon).
  const [viewAllOpen, setViewAllOpen] = useState(false);
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  const {
    messages, status, error,
    send, stop, retry, edit, load, clear, setEffort, effort,
    turnProgress, dismissProgress,
    compact, compactState, activeTokenCount,
  } = useChat({
    model: process.env.NEXT_PUBLIC_MODEL_ID ?? "",
    // Browser Use routing law (brief #2 + user rescope 2026-11-07):
    // `browser_session` tags EVERY chat send with the conversation
    // identity; `browser_armed` is true ONLY while the Browser Panel is
    // OPEN at send time — opening it through the TopBar toggle IS the
    // human's explicit "open browser" action. The server combines both
    // with the turn's own words via task_scope::browser_activates
    // (OPERATE fold ∧ (armed ∨ the words naming the harness browser));
    // when the engine runs, the panel AUTO-OPENS on the first
    // `browser:preparing` frame (browserStore law). Plain web search
    // NEVER opens it. Read non-reactively (activeIdRef) — panel state
    // must never re-render the chat tree.
    // Research-journal + browser-session identity: a fresh conversation
    // MUST own a real id BEFORE its first POST. The old `?? "default"`
    // fallback keyed the first turn of every chat ever to one shared
    // journal (default.research.json), so the WS05 journal rehydration
    // injected OTHER chats' research into unrelated first turns and the
    // model replayed their queries (P7 search-gate contamination,
    // 2026-11-07). Claim a real uid on first send; the render-time sync
    // at `activeIdRef.current = activeId` and the persist effect (which
    // sees this state by the time the stream settles) then keep the
    // conversation document, journal, and panel under the same id.
    getBrowserSession: () => {
      if (!activeIdRef.current) {
        const id = uid("c_");
        activeIdRef.current = id;
        setActiveId(id);
      }
      return activeIdRef.current;
    },
    // Armed = the Browser Panel is OPEN at send time (user rescope
    // 2026-11-07). The in-memory store is the source of truth; reading it
    // here (not a hook value) keeps the chat tree non-reactive to panel
    // state.
    getBrowserArmed: () => getBrowserState().open,
  });

  // Live "Speed: … tk/s · Context: …/…" meter for the composer footer.
  const tokenMeter = useTokenMeter({ status, messages });

  // Manual compaction command: `/compact` in the composer (and a TopBar pill)
  // runs the sliding-window pipeline over the active LLM history right now,
  // instead of waiting for the auto threshold.
  const runCompact = useCallback(() => {
    if (compactState.isCompacting || status === "streaming") return;
    void compact("manual");
  }, [compact, compactState.isCompacting, status]);

  // ---- F19: ONE following/free controller ---------------------------------
  // The decision LAW lives in the pure reducer lib/ui/scrollFollow.ts and is
  // pinned by __tests__/ui/scroll-follow.test.ts (no browser needed). This
  // layer only (a) reads real geometry, (b) dispatches actions, (c) projects
  // `following` into React state for the jump-to-latest pill. React state is
  // never an INPUT to the decision: the old code kept a mirror ref written
  // during render, which lost to any unrelated re-render and let a queued rAF
  // pin yank the reader back to the bottom mid-generation.
  const messagesContentRef = useRef<HTMLDivElement | null>(null);
  const followRef = useRef<FollowState>(initialFollowState(true));
  const pinRafRef = useRef<number | null>(null);
  // F77 ANCHOR LAW (pure side in lib/ui/scrollFollow.ts): the element a
  // pointer landed on, with its viewport offset at that moment. The reducer
  // owns the lifetime (anchorTop); this ref only carries the DOM element the
  // pure law cannot hold. Cleared whenever the reducer releases the anchor.
  const anchorRef = useRef<{ el: HTMLElement; top: number } | null>(null);

  const dispatchFollow = useCallback((action: FollowAction) => {
    const next = reduceFollow(followRef.current, action);
    followRef.current = next;
    if (next.anchorTop == null) anchorRef.current = null;
    setHasScrolledUp(!next.following);          // projection for the pill ONLY
  }, []);

  const geometryOf = (el: HTMLElement): ScrollerGeometry => ({
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  });

  // One rAF-coalesced pin per frame. The write is TAGGED before it lands, so
  // the scroll event it produces is consumed as programmatic and can never be
  // read as reader intent (and can never unpin itself). While the reducer
  // holds an ANCHOR (a user-initiated pointer action on content), the pin
  // preserves that element's viewport offset instead of the bottom — an
  // in-place expansion must not throw the element the human is acting on out
  // of view. The anchor target is computed from LIVE geometry inside the rAF,
  // so a detached element or a cleared anchor falls back to the bottom.
  const pinToBottom = useCallback(() => {
    if (pinRafRef.current != null) return;
    pinRafRef.current = requestAnimationFrame(() => {
      pinRafRef.current = null;
      const c = messagesContainerRef.current;
      if (!c || !shouldPin(followRef.current)) return;   // re-read at run time
      const anchor = anchorRef.current;
      const anchored = anchor && c.contains(anchor.el);
      if (!anchored) anchorRef.current = null;
      const target = anchored
        ? anchorTarget(geometryOf(c), anchor.top, anchor.el.getBoundingClientRect().top - c.getBoundingClientRect().top)
        : pinTarget(geometryOf(c));
      if (Math.abs(c.scrollTop - target) <= PIN_TOLERANCE_PX) return;
      followRef.current = reduceFollow(followRef.current, { type: "pin_request", target });
      c.scrollTop = target;
    });
  }, []);

  // Explicitly (re)engage following: jump-to-latest, new chat, chat switch.
  // Synchronous, so the rAF write scheduled right after sees `following`.
  const followNow = useCallback(() => {
    dispatchFollow({ type: "reset" });
    pinToBottom();
  }, [dispatchFollow, pinToBottom]);

  // Content grew (stream delta): re-pin while following. The following check is
  // read INSIDE the rAF, so an unpin that happens in between is honoured.
  // A streamed delta also releases any ANCHOR: the answer the human asked for
  // owns the view again (the anchor law is for in-place controls only, and it
  // never overrides the frame-batched streaming bottom-pin).
  useEffect(() => {
    dispatchFollow({ type: "stream_delta" });
    if (shouldPin(followRef.current)) pinToBottom();
  }, [messages, dispatchFollow, pinToBottom]);

  // Async layout growth (images finishing, lazily mounted viewers, table
  // reflow) and viewport resizes change geometry WITHOUT a `messages` change.
  // Geometry is dispatched as intent-free; the reducer turns a SHRINK into an
  // explanation budget, so the browser's compensating scroll event (an upward
  // scrollTop change of the same size) is never mistaken for reader intent.
  useEffect(() => {
    const wrap = messagesContentRef.current;
    const c = messagesContainerRef.current;
    if (typeof ResizeObserver === "undefined" || !c) return;
    const ro = new ResizeObserver(() => {
      dispatchFollow({ type: "geometry", geo: geometryOf(c) });
      if (shouldPin(followRef.current)) pinToBottom();
    });
    if (wrap) ro.observe(wrap);              // content height
    ro.observe(c);                           // viewport height
    return () => ro.disconnect();
  }, [dispatchFollow, pinToBottom]);

  // Cleanup law: a pin scheduled in the last frame before unmount must not fire
  // against a detached container.
  useEffect(() => () => {
    if (pinRafRef.current != null) cancelAnimationFrame(pinRafRef.current);
    pinRafRef.current = null;
  }, []);

  // Reader intent. Wheel-up and touch-drag unpin SYNCHRONOUSLY so a pin already
  // scheduled this frame cannot land afterwards. Keyboard paging and scrollbar
  // drags produce REAL scroll events, which the reducer judges by geometry; a
  // synthetic key handler would invent intent the browser never expressed.
  useEffect(() => {
    const c = messagesContainerRef.current;
    if (!c) return;
    const onScroll = () => dispatchFollow({ type: "scroll", geo: geometryOf(c) });
    // Nested-scroll boundary: scrollers marked data-nested-scroll (the
    // reasoning box) own their wheel/touch intent - the bubbled event must NOT
    // unpin the list; the inner controller follows the box itself.
    const inNested = (t: EventTarget | null): boolean =>
      t instanceof Element && !!t.closest("[data-nested-scroll]");
    const onWheel = (e: WheelEvent) => {
      if (inNested(e.target)) return;
      // Upward intent only counts when the scroller can actually move up: on
      // a non-scrollable view (or parked at the top) a wheel-up moves nothing,
      // so it must not unpin or surface the jump pill (user report 2026-12-09).
      if (e.deltaY < 0 && c.scrollTop > 0) dispatchFollow({ type: "wheel_up" });
      else onScroll();
    };
    // Touch parity: dragging a finger DOWN the screen moves content UP - the
    // same upward intent as wheel-up.
    let lastTouchY: number | null = null;
    const onTouchStart = (e: TouchEvent) => {
      lastTouchY = inNested(e.target) ? null : (e.touches[0]?.clientY ?? null);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (inNested(e.target)) return;
      const y = e.touches[0]?.clientY ?? null;
      if (lastTouchY != null && y != null && y > lastTouchY + 4 && c.scrollTop > 0)
        dispatchFollow({ type: "touch_up" });
      if (y != null) lastTouchY = y;
    };
    const onTouchEnd = () => { lastTouchY = null; };
    // F77 ANCHOR LAW: a pointer landing on content records the acted element
    // as the pin anchor (pure lifetime in the reducer). Any element, any
    // control — the law is the gesture, not the widget. A pointer on the
    // scroller itself (scrollbar, padding) is a view gesture, not a content
    // action: no anchor.
    const onPointerDown = (e: PointerEvent) => {
      const c2 = messagesContainerRef.current;
      if (!c2) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (!t || t === c2) { dispatchFollow({ type: "release_anchor" }); return; }
      const top = t.getBoundingClientRect().top - c2.getBoundingClientRect().top;
      anchorRef.current = { el: t, top };
      dispatchFollow({ type: "interact", anchorTop: top });
    };
    c.addEventListener("pointerdown", onPointerDown, { passive: true });
    c.addEventListener("scroll", onScroll, { passive: true });
    c.addEventListener("wheel", onWheel, { passive: true });
    c.addEventListener("touchstart", onTouchStart, { passive: true });
    c.addEventListener("touchmove", onTouchMove, { passive: true });
    c.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      c.removeEventListener("pointerdown", onPointerDown);
      c.removeEventListener("scroll", onScroll);
      c.removeEventListener("wheel", onWheel);
      c.removeEventListener("touchstart", onTouchStart);
      c.removeEventListener("touchmove", onTouchMove);
      c.removeEventListener("touchend", onTouchEnd);
    };
  }, [dispatchFollow]);
  // Demo showcase: `?demo=ui` on load or the `/demo-ui` command injects a
  // deterministic interactive sample via load() — no model server needed.
  // (A `?demo=anatomy` / `/demo-anatomy` trigger existed until the anatomy
  // mode retired on 2026-11-07 by user directive.)
  const loadDemo = useCallback(() => {
    load(buildDemoConversation());
    followNow();
  }, [load, followNow]);
  useEffect(() => {
    const demo = new URLSearchParams(window.location.search).get("demo");
    if (demo === "ui") loadDemo();
  }, [loadDemo]);
  const runSend = useCallback((text: string, attachments: Attachment[] = []): Promise<boolean> => {
    // The boolean is ACCEPTANCE (F153): ChatInput clears the draft and tray
    // only when the send owner started the turn.
    if (text.trim() === "/demo-ui") { loadDemo(); return Promise.resolve(true); }
    // F19: a NEW turn starts following, synchronously, before the first delta
    // arrives - an unpin the reader made while reading older messages must not
    // suppress the view of the answer they just asked for.
    followNow();
    return send(text, { attachments });
  }, [send, loadDemo, followNow]);


  // Ids deleted this session — a stale in-flight list refresh must never
  // resurrect them in the sidebar.
  const deletedRef = useRef<Set<string>>(new Set());
  const refreshList = useCallback(() => {
    listConversations().then(rows =>
      setConversations(rows.filter(c => !deletedRef.current.has(c.id))));
  }, []);

  // Load conversations from disk on mount.
  useEffect(() => { refreshList(); }, [refreshList]);

  // Mirror of `conversations` so the persist effect can read the latest
  // meta (title/pin/archive) without re-subscribing to it.
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  // Snapshot of the messages exactly as last loaded from / saved to disk for
  // the active conversation. Merely *opening* a chat must not count as an
  // update: without this guard the persist effect below re-saves on load,
  // bumping updatedAt and yanking the row to the top of the sidebar.
  const syncedMessagesRef = useRef<string>("");

  // I03: a failed save is VISIBLE state, never a swallowed rejection. Bounded
  // recovery: exactly one automatic retry per failure, then an honest banner
  // with a manual retry. Nothing is ever lost in the meantime — the in-memory
  // `messages` still hold everything; only the disk copy is missing.
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveTick, setSaveTick] = useState(0);
  const saveAttemptsRef = useRef(0);
  const saveRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retrySaveNow = useCallback(() => {
    setSaveError(null);
    saveAttemptsRef.current = 0;
    setSaveTick(t => t + 1);
  }, []);

  // Meta-only saves (pin/archive/rename/unread) go through here: a failed
  // write must not leave the UI presenting the change as persisted (I03).
  // Resetting the sync guard lets the next settle re-persist the meta from
  // `conversationsRef` alongside the messages. `silent: true` covers purely
  // cosmetic writes (the unread dot) where a banner would be noise — the
  // guard reset still self-heals on the next save.
  const persistMetaSave = useCallback(async (conv: Conversation, opts?: { silent?: boolean }) => {
    try {
      await saveConversation(conv);
    } catch {
      syncedMessagesRef.current = "";
      if (!opts?.silent) {
        setSaveError(`Failed to save "${conv.meta.title || "conversation"}" — the change is not persisted. Use "Retry save" when the backend is available.`);
      }
    }
  }, []);

  // Persist messages when they settle — NOT on every streamed token.
  // While a reply is streaming, `messages` changes on every SSE chunk; saving
  // there fired a POST /api/conversations + GET refresh per token (log flood +
  // disk thrash). Gating on `status` means exactly ONE save (and one list
  // refresh) per turn, written when the stream completes, errors, or aborts.
  // A tab closed mid-stream loses only the partial reply — same as before,
  // since the old per-token saves were racing the stream anyway.
  useEffect(() => {
    if (messages.length === 0) return;
    if (status === "streaming") return;
    const snapshot = JSON.stringify(messages);
    // Opened but not edited — skip the save so updatedAt (and the sidebar
    // row order, which sorts by it) stays untouched until a real change.
    if (snapshot === syncedMessagesRef.current) return;
    const convId = activeId ?? uid("c_");
    if (!activeId) setActiveId(convId);

    // Preserve user-set metadata (rename, pin, archive) across saves —
    // only fall back to defaults for a brand-new conversation.
    const existing = conversationsRef.current.find(c => c.id === convId);
    const meta: ConversationMeta = {
      id: convId,
      // Placeholder title for brand-new chats only — the server-side title
      // job replaces it with a full-conversation semantic title once a
      // meaningful reply exists. Title bookkeeping fields ride along so a
      // client save never erases the server's generation state.
      title: existing?.title ?? (messages[0]?.content?.slice(0, 40) || "New conversation"),
      titleSource: existing?.titleSource,
      titleGenCount: existing?.titleGenCount,
      titleGenAt: existing?.titleGenAt,
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
      pinned: existing?.pinned ?? false,
      archived: existing?.archived ?? false,
      // Group / unread are user-set like pin/archive — this rebuild would
      // silently erase them on the next save if not carried across.
      group: existing?.group,
      unread: existing?.unread,
      mode: existing?.mode ?? "chat",
      preview: messages[messages.length - 1]?.content?.slice(0, 80) ?? "",
      messageCount: messages.length,
    };
    syncedMessagesRef.current = snapshot;
    // One title nudge per settled turn, after the save lands. The SERVER
    // decides eligibility (debounced cadence, manual guard) and does the
    // generation from the full stored history through the shared model queue.
    // The POST response carries the title whenever the job actually wrote
    // one, so the sidebar row is patched locally — a second GET of the whole
    // list used to fire on EVERY turn even when the policy skipped the job
    // or it yielded to inference (no title ever changed). A title failure can
    // never affect the conversation itself.
    saveConversation({ id: convId, meta, messages })
      .then(() => {
        saveAttemptsRef.current = 0;
        setSaveError(null);
        refreshList();
        return requestTitleGeneration(convId, process.env.NEXT_PUBLIC_MODEL_ID ?? "");
      })
      .then((t) => {
        if (t?.ok && t.title) {
          setConversations(prev => prev.map(c =>
            c.id === convId ? { ...c, title: t.title!, titleSource: "auto" } : c));
        }
      })
      .catch(() => {
        // Bounded recovery (I03): ONE automatic retry coalesced through the
        // effect (never a stale payload), then the visible banner. The guard
        // reset is what re-arms the save — the unsaved snapshot differs.
        syncedMessagesRef.current = "";
        const attempts = ++saveAttemptsRef.current;
        if (attempts === 1) {
          if (saveRetryTimerRef.current) clearTimeout(saveRetryTimerRef.current);
          saveRetryTimerRef.current = setTimeout(() => {
            saveRetryTimerRef.current = null;
            setSaveTick(t => t + 1);
          }, 1500);
        } else {
          setSaveError("Failed to save this conversation — your messages are safe in memory but NOT on disk. Use \"Retry save\" when the backend is available.");
        }
      });
    return () => {
      // A newer settle supersedes a pending auto-retry (this effect re-runs
      // and saves the latest snapshot itself).
      if (saveRetryTimerRef.current) {
        clearTimeout(saveRetryTimerRef.current);
        saveRetryTimerRef.current = null;
      }
    };
  }, [messages, activeId, status, refreshList, saveTick]);

  // F153 (2026-11-24): the navigation-ownership law — the LATEST navigation
  // owns the screen. Opening a chat awaits IndexedDB; a resolution from a
  // superseded navigation (a slower chat opened first, a New pressed while it
  // loaded) is discarded whole: no load, no setActiveId, no badge write.
  const navOwner = useRef(createNavOwner()).current;

  const handleNew = useCallback(() => {
    navOwner.cancel(); // New owns the screen; a load in flight is superseded.
    // Clear messages too — leaving them in state with a null activeId makes
    // the persist effect re-save them under a brand-new id (a phantom clone).
    clear();
    setActiveId(null);
    followNow();
  }, [clear, followNow, navOwner]);

  // Cmd/Ctrl+Shift+N → new chat.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "n") { e.preventDefault(); handleNew(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleNew]);

  const handleSelect = useCallback(async (id: string) => {
    const gen = navOwner.begin();
    const conv = await getConversation(id);
    // F153: a superseded navigation is discarded WHOLE — the chat opened
    // after this one (or the New pressed while this load ran) owns the
    // screen, and its histories own the next request.
    if (!navOwner.isCurrent(gen)) return;
    if (conv) {
      // Mark the loaded messages as "in sync" so the persist effect doesn't
      // treat opening the chat as an edit (which would reorder the sidebar).
      syncedMessagesRef.current = JSON.stringify(conv.messages ?? []);
      load(conv);
      setActiveId(id);
      followNow();
      // Opening an unread chat clears the flag (Claude parity: the dot is a
      // user-set marker, so persist it; no updatedAt bump → no reorder).
      if (conv.meta.unread) {
        conv.meta.unread = false;
        // Cosmetic badge write: failure self-heals via the guard reset, no
        // banner noise (persistMetaSave never rejects).
        persistMetaSave(conv, { silent: true });
        setConversations(prev => prev.map(c =>
          c.id === id ? { ...c, unread: false } : c));
      }
    }
    // On small screens the sidebar is a drawer — close it after navigating.
    // On desktop (sm+) it's a permanent column; collapsing it on chat select
    // was jarring, so leave the user's layout choice untouched.
    if (window.matchMedia("(max-width: 639px)").matches) setSidebarOpen(false);
  }, [load, followNow, navOwner]);

  const handleDelete = useCallback(async (id: string) => {
    setConfirmDelete({ id });
  }, []);

  const confirmDeleteConv = useCallback(async () => {
    if (!confirmDelete) return;
    const id = confirmDelete.id;
    setConfirmDelete(null);
    const ok = await deleteConv(id);
    if (!ok) return;
    deletedRef.current.add(id);
    setConversations(prev => prev.filter(c => c.id !== id));
    if (activeId === id) {
      clear();
      setActiveId(null);
      followNow();
    }
  }, [confirmDelete, activeId, clear, followNow]);

  const handleDeleteSelected = useCallback((ids: string[]) => {
    if (ids.length > 0) setConfirmDeleteIds(ids);
  }, []);

  const confirmDeleteMany = useCallback(async () => {
    if (!confirmDeleteIds) return;
    const ids = confirmDeleteIds;
    setConfirmDeleteIds(null);
    const results = await Promise.all(ids.map(id => deleteConv(id)));
    const deleted = ids.filter((_, i) => results[i]);
    if (deleted.length === 0) return;
    deleted.forEach(id => deletedRef.current.add(id));
    setConversations(prev => prev.filter(c => !deleted.includes(c.id)));
    if (activeId && deleted.includes(activeId)) {
      clear();
      setActiveId(null);
      followNow();
    }
  }, [confirmDeleteIds, activeId, clear, followNow]);

  const handleTogglePin = useCallback(async (id: string) => {
    const conv = await getConversation(id);
    if (!conv) return;
    conv.meta.pinned = !conv.meta.pinned;
    conv.meta.updatedAt = Date.now();
    await persistMetaSave(conv);
    refreshList();
  }, [refreshList]);

  const handleToggleArchive = useCallback(async (id: string) => {
    const conv = await getConversation(id);
    if (!conv) return;
    conv.meta.archived = !conv.meta.archived;
    conv.meta.updatedAt = Date.now();
    await persistMetaSave(conv);
    listConversations().then(setConversations);
  }, []);

  const handleRename = useCallback(async (id: string) => {
    const conv = await getConversation(id);
    if (!conv) return;
    const next = window.prompt("Rename:", conv.meta.title);
    if (next && next.trim()) {
      conv.meta.title = next.trim();
      // Manual ownership: the server's title job and merge rule both refuse
      // to overwrite a title the user renamed.
      conv.meta.titleSource = "manual";
      await persistMetaSave(conv);
      listConversations().then(setConversations);
    }
  }, []);

  // Bulk meta edits for the Recents modal: one GET→mutate→POST per chat,
  // then a SINGLE list refresh (mirrors confirmDeleteMany's batching).
  // bumpUpdatedAt=false keeps activity sorts stable for unread/group marks.
  const applyMetaBulk = useCallback(async (
    ids: string[], mutate: (m: ConversationMeta) => void, bumpUpdatedAt = true,
  ) => {
    for (const id of ids) {
      const conv = await getConversation(id);
      if (!conv) continue;
      mutate(conv.meta);
      if (bumpUpdatedAt) conv.meta.updatedAt = Date.now();
      await persistMetaSave(conv);
    }
    refreshList();
  }, [refreshList]);

  const handleBulkPin = useCallback((ids: string[], pinned: boolean) => {
    applyMetaBulk(ids, m => { m.pinned = pinned; });
  }, [applyMetaBulk]);

  const handleBulkArchive = useCallback((ids: string[], archived: boolean) => {
    applyMetaBulk(ids, m => { m.archived = archived; });
  }, [applyMetaBulk]);

  const handleBulkUnread = useCallback((ids: string[], unread: boolean) => {
    applyMetaBulk(ids, m => { m.unread = unread; }, false);
  }, [applyMetaBulk]);

  const handleBulkMoveGroup = useCallback((ids: string[], group: string | null) => {
    applyMetaBulk(ids, m => { if (group) m.group = group; else delete m.group; }, false);
  }, [applyMetaBulk]);

  return (
    <div
      className={cn("app", resize.collapsed && "sidebar-collapsed", resize.isDragging && "sidebar-resizing")}
      style={{ "--sidebar-width": `${resize.width}px` } as CSSProperties}
    >
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        onSelect={handleSelect}
        onNew={handleNew}
        onDelete={handleDelete}
        onDeleteSelected={handleDeleteSelected}
        onTogglePin={handleTogglePin}
        onToggleArchive={handleToggleArchive}
        onRename={handleRename}
        onSearch={() => {}}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onViewAll={() => setViewAllOpen(true)}
        resize={resize}
      />
      <div className="workspace">
      <TopBar
        onToggleSidebar={() => setSidebarOpen(v => !v)}
        onExpandSidebar={() => resize.setCollapsed(false)}
        settings={<SettingsMenu onCompactNow={runCompact} />}
        progress={<ProgressChip progress={turnProgress} onDismiss={dismissProgress} />}
        browserConversation={activeId ?? "default"}
      />

      {/* min-h-0 lets the scroller shrink inside the column flex — without it
          long turns push the composer bar out of the clip and the list stops
          scrolling internally (user report 2026-12-09). */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 relative">
        {/* Scrollable message area */}
        <div ref={messagesContainerRef} data-testid="messages-scroll" className="chat-messages-scroll flex-1 overflow-y-auto">
          <div ref={messagesContentRef} className={`chat-column px-4 py-8 ${messages.length === 0 ? "min-h-full flex flex-col pb-[14vh]" : "pb-40"}`}>
            {messages.length === 0 ? (
              <EmptyState
                onSend={(text, atts) => runSend(text, atts)}
                effort={effort}
                onEffortChange={setEffort}
                isLoading={status === "streaming"}
                onStop={stop}
                modelAlias={tokenMeter.modelAlias}
              />
            ) : (
              <AnimatePresence mode="popLayout">
                {messages.map((m, i) => (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <ChatMessage
                      message={m}
                      onEdit={edit}
                      onSend={(text) => runSend(text)}
                    />
                    {/* Context-compaction divider: marks where the model-facing
                        history was folded into a summary. The original
                        messages above stay fully readable. */}
                    {compactState.badgeAt === i + 1 && (
                      <CompactDividerBadge
                        result={compactState.lastRun}
                        compacting={compactState.isCompacting}
                      />
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>
            )}

            {/* F153 single-visible-status law (lib/chat/errorSurface): the
                bubble is the single visible status for a turn that ended in
                error; this banner stays only for the banner-only outcomes
                (truncation, mid-stream failure, preflight refusal) and as
                the Retry carrier. */}
            {showRetryBanner(error, messages) && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                className="mt-3 flex items-start gap-2.5 px-4 py-3 rounded-xl bg-[color:var(--bg-surface)] border border-[color:var(--theme-border)]">
                <AlertCircle className="w-4 h-4 text-[color:var(--theme-muted)] flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-[13px] text-[color:var(--theme-text-soft)]">{error}</p>
                </div>
                <button onClick={retry}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md
                    text-[color:var(--theme-text-soft)] hover:bg-[color:var(--theme-hover)]
                    border border-[color:var(--theme-border)] transition-colors duration-[120ms] flex items-center gap-1">
                  <RefreshCw className="w-3 h-3" /> Retry
                </button>
              </motion.div>
            )}

            {saveError && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                className="mt-3 flex items-start gap-2.5 px-4 py-3 rounded-xl bg-[color:var(--bg-surface)] border border-[color:var(--theme-border)]">
                <AlertCircle className="w-4 h-4 text-[color:var(--theme-muted)] flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-[13px] text-[color:var(--theme-text-soft)]">{saveError}</p>
                </div>
                <button onClick={retrySaveNow}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md
                    text-[color:var(--theme-text-soft)] hover:bg-[color:var(--theme-hover)]
                    border border-[color:var(--theme-border)] transition-colors duration-[120ms] flex items-center gap-1">
                  <RefreshCw className="w-3 h-3" /> Retry save
                </button>
              </motion.div>
            )}

          </div>
        </div>

        {/* Jump-to-latest pill — centering lives on a PLAIN wrapper: a
            motion.button's inline transform overrides Tailwind's
            -translate-x-1/2 and would drop the pill off the composer's
            center (user report 2026-12-09). */}
        <div className="pointer-events-none absolute bottom-[130px] left-1/2 -translate-x-1/2 z-30">
          <AnimatePresence>
            {hasScrolledUp && messages.length > 0 && (
              <motion.button
                initial={{ opacity: 0, y: 14, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 14, scale: 0.95 }}
                transition={{ duration: 0.18 }}
                onClick={() => { followNow(); }}
                className="pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full
                  surface-glass text-[color:var(--theme-text-soft)] text-[11px] font-medium shadow-lg
                  transition-colors duration-[120ms] hover:bg-[color:var(--theme-hover)]">
                <ArrowDown className="w-3 h-3" /> Jump to latest
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        {/* Bottom composer bar — only visible when there are messages */}
        <AnimatePresence>
          {messages.length > 0 && (
            <motion.div
              key="composer-bar"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
              className="pointer-events-none flex-shrink-0"
            >
              <div className="pointer-events-auto chat-column px-4 pb-4 pt-1">
                <ChatInput
                  onSend={(text, atts) => runSend(text, atts)}
                  onStop={stop}
                  isLoading={status === "streaming"}
                  effort={effort}
                  onEffortChange={setEffort}
                  isResearchMode={false}
                  onModeToggle={() => {}}
                  onAttachmentsChange={() => {}}
                  onCompactCommand={runCompact}
                  variant="bar"
                  tokenMeter={tokenMeter}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
      </div>
      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete conversation?"
        message="This cannot be undone."
        confirmLabel="Delete"
        danger
        onConfirm={confirmDeleteConv}
        onCancel={() => setConfirmDelete(null)}
      />
      <ConfirmDialog
        open={!!confirmDeleteIds}
        title={`Delete ${confirmDeleteIds?.length ?? 0} conversation${confirmDeleteIds?.length === 1 ? "" : "s"}?`}
        message="This cannot be undone."
        confirmLabel="Delete"
        danger
        onConfirm={confirmDeleteMany}
        onCancel={() => setConfirmDeleteIds(null)}
      />
      {viewAllOpen && (
        <RecentsModal
          conversations={conversations}
          activeId={activeId}
          onClose={() => setViewAllOpen(false)}
          onOpenChat={(id) => { setViewAllOpen(false); handleSelect(id); }}
          onNew={() => { setViewAllOpen(false); handleNew(); }}
          onDeleteSelected={handleDeleteSelected}
          onBulkPin={handleBulkPin}
          onBulkArchive={handleBulkArchive}
          onBulkUnread={handleBulkUnread}
          onBulkMoveGroup={handleBulkMoveGroup}
        />
      )}
      <BrowserPanel sessionId={activeId ?? "default"} />
    </div>
  );
}

/**
 * Landing (no active chat) — V7 true-home (styles/home.css): the stroke
 * mark over a time-aware greeting, the hero composer, and a Project /
 * model / effort / mode meta row. Project and Manual are (ph)-marked
 * future hooks; effort is live; the model pill shows the real alias
 * ("Local" until read or offline). The V7 quiet suggestion chips were
 * removed on 2026-12-09 per user request ("will add later") — the prefill
 * plumbing (lib/chat/composerPrefill + ChatInput's listener) stays.
 */
function EmptyState({
  onSend, effort, onEffortChange, isLoading, onStop, modelAlias,
}: {
  onSend: (text: string, attachments: Attachment[]) => boolean | Promise<boolean>;
  effort: EffortLevel;
  onEffortChange: (effort: EffortLevel) => void;
  isLoading: boolean;
  onStop: () => void;
  modelAlias?: string | null;
}) {
  const [fadeIn, setFadeIn] = useState(false);
  const name = useProfileName();

  useEffect(() => { requestAnimationFrame(() => setFadeIn(true)); }, []);

  const hour = new Date().getHours();
  const greeting = hour < 5 || hour >= 23
    ? `Up late, ${name}?`
    : hour < 12
      ? `Good morning, ${name}`
      : hour < 17
        ? `Good afternoon, ${name}`
        : `Good evening, ${name}`;

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: fadeIn ? 1 : 0 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col items-center my-auto select-none"
    >
      {/* Center mark + greeting (V7 .home-center-mark / .true-home-greeting;
          the V7 date eyebrow is display:none in the final layer — not
          rendered). */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col items-center"
      >
        <div className="home-center-mark" aria-hidden="true">
          <RukeMark />
        </div>
        <div className="true-home-greeting">
          <h1>{greeting}</h1>
          <p>What would you like to do?</p>
        </div>
      </motion.div>

      {/* Composer + meta row (V7's 720px true-home column) */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.14, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-[720px]"
      >
        <ChatInput
          onSend={onSend}
          onStop={onStop}
          isLoading={isLoading}
          effort={effort}
          onEffortChange={onEffortChange}
          isResearchMode={false}
          onModeToggle={() => {}}
          onAttachmentsChange={() => {}}
          variant="hero"
        />

        {/* Meta row: Project (ph) left; model / effort / mode right. Effort
            is fully live; the model pill shows the real alias ("Local" until
            read or offline). */}
        {/* Project / Manual pills removed on user request 2026-12-09 (they were
            (ph)-marked future hooks); the real model + effort pills stay. */}
        <div className="true-home-meta">
          <div className="home-meta-spacer" />
          <button
            className="home-meta-pill"
            title="Model selection — coming soon"
          >
            {modelAlias || "Local"}
          </button>
          <EffortControl effort={effort} onEffortChange={onEffortChange} variant="text" />
        </div>
      </motion.div>
    </motion.div>
  );
}

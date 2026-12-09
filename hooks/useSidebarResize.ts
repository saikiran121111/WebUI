"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// V7 sidebar law: drag bounds 216–420px (default 264). The grid additionally
// clamps the effective column to (100vw − 420px) so the workspace always keeps
// at least 420px; the floor wins on narrow windows. Collapse is a separate,
// persisted DESKTOP state — at ≤800px the sidebar is a drawer whose open/close
// lives in page state, and collapse stays inert there.
export const SIDEBAR_MIN = 216;
export const SIDEBAR_MAX = 420;
export const SIDEBAR_DEFAULT = 264;
const WIDTH_KEY = "sidebar-width";
const COLLAPSED_KEY = "sidebar-collapsed";

/** Desktop breakpoint — at or below it the sidebar is a drawer. */
export const isDesktopSidebar = () => window.innerWidth > 800;

/** Ceiling: 420 hard max minus the 420px workspace reserve, floor at 216. */
const maxWidth = () => Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, window.innerWidth - SIDEBAR_MAX));

const clampW = (w: number) => Math.min(maxWidth(), Math.max(SIDEBAR_MIN, Math.round(w)));

/**
 * V7 sidebar geometry + collapse. Width persists under the historical
 * "sidebar-width" key (bounds changed to 216–420, default 264); the collapsed
 * flag persists under "sidebar-collapsed". Ctrl/Cmd+B toggles collapse on
 * desktop (ignored while typing). The drag handle also supports double-click
 * reset and Arrow/Home/End/Enter keys — see the handle in Sidebar.tsx.
 */
export function useSidebarResize() {
  const [width, setWidthState] = useState(SIDEBAR_DEFAULT);
  const [collapsed, setCollapsedState] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const widthRef = useRef(width);
  widthRef.current = width;
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;

  // Restore persisted width + collapsed state once on the client (SSR-safe defaults).
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= SIDEBAR_MIN) setWidthState(clampW(saved));
      setCollapsedState(localStorage.getItem(COLLAPSED_KEY) === "true");
    } catch { /* storage blocked — defaults apply */ }
  }, []);

  const setWidth = useCallback((next: number, persist = true) => {
    const w = clampW(next);
    setWidthState(w);
    if (persist) {
      try { localStorage.setItem(WIDTH_KEY, String(w)); } catch { /* ignore */ }
    }
  }, []);

  /** Double-click reset target (V7: back to the 264px default). */
  const resetWidth = useCallback(() => setWidth(SIDEBAR_DEFAULT), [setWidth]);

  const setCollapsed = useCallback((v: boolean) => {
    if (!isDesktopSidebar()) return; // mobile drawer open/close lives in page state
    setCollapsedState(v);
    try { localStorage.setItem(COLLAPSED_KEY, String(v)); } catch { /* ignore */ }
  }, []);

  const toggleCollapsed = useCallback(() => setCollapsed(!collapsedRef.current), [setCollapsed]);

  // Ctrl/Cmd+B — desktop collapse toggle, never while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "b" || !isDesktopSidebar()) return;
      const t = e.target as HTMLElement | null;
      if (t && typeof t.closest === "function" && t.closest("input,textarea,[contenteditable]")) return;
      e.preventDefault();
      setCollapsed(!collapsedRef.current);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setCollapsed]);

  // Re-clamp the width when the window crosses either bound.
  useEffect(() => {
    const onResize = () => setWidthState(w => (w === clampW(w) ? w : clampW(w)));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    return () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [isDragging]);

  const beginDrag = useCallback((clientX: number) => {
    const startX = clientX;
    const startW = widthRef.current;
    let live = startW;
    setIsDragging(true);

    const onMove = (e: PointerEvent) => {
      live = clampW(startW + (e.clientX - startX));
      setWidthState(live);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setIsDragging(false);
      try { localStorage.setItem(WIDTH_KEY, String(live)); } catch { /* ignore */ }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }, []);

  // SSR-safe ceiling for aria-valuemax and the End key.
  const maxWidthNow = typeof window === "undefined" ? SIDEBAR_MAX : maxWidth();

  return {
    width, collapsed, isDragging, maxWidth: maxWidthNow,
    setWidth, resetWidth, setCollapsed, toggleCollapsed, beginDrag,
  };
}
"use client";
import type { ReactNode } from "react";
import { PanelLeft, Globe } from "lucide-react";
import { cn } from "../lib/utils";
import {
  useBrowserState, openBrowserPanel, closeBrowserPanel,
} from "../lib/browser-client/browserStore";
import "../styles/topbar.css";

interface TopBarProps {
  onToggleSidebar: () => void;
  /** Desktop collapse exit — re-expands the rail (button shows only when
   *  the sidebar is collapsed at ≥801px, via styles/sidebar.css). */
  onExpandSidebar: () => void;
  /** The SettingsMenu trigger, hosted by the page and dropped in here. */
  settings: ReactNode;
  /** The turn progress chip (ProgressChip), hosted by the page. */
  progress?: ReactNode;
  /** Conversation whose Browser Panel this toggle opens (matches the
   *  chat-send `browser_session` marker: active id, or "default" on a
   *  fresh chat). */
  browserConversation?: string | null;
}

/**
 * RUKE workspace top bar — V7 migration (styles/topbar.css): a slim
 * transparent in-flow bar above the chat. Left: the desktop collapse exit,
 * the ≤800px drawer toggle, and the "Local workspace" crumb. Right: the
 * real controls only — browser panel toggle and progress chip. The
 * SettingsMenu modal is hosted here but renders no trigger (the sidebar
 * account gear opens it; topbar gear removed 2026-12-09).
 * The prototype's inert Back/Forward arrows and History/Plugins pills are
 * dropped (V7 has no such buttons; both were disabled placeholders).
 */
export default function TopBar({
  onToggleSidebar, onExpandSidebar, settings, progress, browserConversation,
}: TopBarProps) {
  // Browser Use: the human-facing entry to the Browser Panel. Opening the
  // panel ARMS the next send (`browser_armed`) — per the user rescope
  // (2026-11-07) this toggle IS the human's explicit "open browser"
  // action; the server combines it with the task-scope fold and the
  // turn's own words (task_scope::browser_activates) to decide whether
  // the engine runs. Plain web search never opens the panel by itself.
  const { open: browserOpen } = useBrowserState();
  return (
    <header data-testid="topbar" className="topbar">
      {/* ── Left: sidebar controls + workspace crumb ─────────────────── */}
      <div className="top-left">
        {/* Desktop collapse exit: shown only while .app.sidebar-collapsed
            at ≥801px (styles/sidebar.css). */}
        <button
          id="sidebarExpand"
          className="icon-btn"
          onClick={onExpandSidebar}
          aria-controls="sidebar"
          aria-expanded="false"
          aria-label="Expand sidebar"
          title="Expand sidebar (Ctrl+B)"
        >
          <PanelLeft className="ui-icon" />
        </button>
        {/* ≤800px drawer toggle (visibility gated by styles/sidebar.css). */}
        <button
          id="mobileMenu"
          className="icon-btn"
          onClick={onToggleSidebar}
          aria-label="Toggle sidebar"
          title="Toggle sidebar"
        >
          <PanelLeft className="ui-icon" />
        </button>
        <div className="crumb">Local workspace</div>
      </div>

      <div className="top-spacer" />

      {/* ── Right: browser panel toggle / progress chip / settings ───── */}
      <div className="top-actions">
        <button
          onClick={() =>
            browserOpen
              ? closeBrowserPanel()
              : openBrowserPanel(browserConversation ?? "default")
          }
          className={cn("icon-btn", browserOpen && "is-open")}
          aria-label={browserOpen ? "Close browser panel" : "Open browser panel"}
          title="Browser panel"
        >
          <Globe className="ui-icon" />
        </button>
        {progress}
        {settings}
      </div>
    </header>
  );
}
"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  Search, SquarePen, Pin, Archive, Check, SquareCheck,
  MoreHorizontal, ChevronRight, ChevronDown, Settings,
  Folder, Boxes, Settings2, Maximize2, Trash2, PanelLeft,
} from "lucide-react";
import type { ConversationMeta } from "../../lib/types";
import { cn } from "../../lib/utils";
import { useProfileName } from "../../lib/user";
import { openSettings } from "../../lib/ui/openSettings";
import { SIDEBAR_MIN, isDesktopSidebar, useSidebarResize } from "../../hooks/useSidebarResize";
import RukeMark from "./RukeMark";
import Placeholder from "./Placeholder";
import RecentsFilterMenu from "./RecentsFilterMenu";
import {
  DEFAULT_RECENTS_FILTERS, filterConversations, groupConversations, listGroups,
  loadRecentsCollapsed, loadRecentsFilters,
  saveRecentsCollapsed, saveRecentsFilters,
} from "../../lib/chat/recentsFilters";
import type { RecentsFilters } from "../../lib/chat/recentsFilters";
import "../../styles/sidebar.css";

interface SidebarProps {
  conversations: ConversationMeta[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onDeleteSelected: (ids: string[]) => void;
  onTogglePin: (id: string) => void;
  onToggleArchive: (id: string) => void;
  onRename: (id: string) => void;
  onSearch: (q: string) => void;
  isOpen: boolean;
  onClose: () => void;
  /** Open the full-screen Recents browser modal (View all / browse icon). */
  onViewAll: () => void;
  /** Shared resize state owned by the page (grid column + collapse classes). */
  resize: ReturnType<typeof useSidebarResize>;
}

/**
 * RUKE sidebar — V7 migration (styles/sidebar.css). Brand mark, new chat,
 * search, placeholder nav (Projects / Artifacts carry (ph); Customize is
 * inert), the Recents list with its controls, and the account row. Geometry
 * comes from the shared resize hook owned by the page: the right-edge drag
 * handle (#sidebarResize — 216–420px, double-click reset, Arrow/Home/End/
 * Enter keys), desktop collapse (#sidebarCollapse → .app.sidebar-collapsed,
 * focus moves to the TopBar's #sidebarExpand), and a ≤800px drawer
 * (.mobile-open + backdrop).
 */
export default function Sidebar({
  conversations, activeId, onSelect, onNew, onDelete, onDeleteSelected,
  onTogglePin, onToggleArchive, onRename, onSearch, isOpen, onClose, onViewAll,
  resize,
}: SidebarProps) {
  const name = useProfileName();
  const [query, setQuery] = useState("");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Recents controls (Claude-desktop parity): collapse/expand and the
  // Status / Last activity / Group by / Sort by filters. Persisted per user.
  const [filters, setFilters] = useState<RecentsFilters>(DEFAULT_RECENTS_FILTERS);
  const [recentsOpen, setRecentsOpen] = useState(true);
  useEffect(() => {
    setFilters(loadRecentsFilters());
    setRecentsOpen(!loadRecentsCollapsed());
  }, []);
  useEffect(() => { saveRecentsFilters(filters); }, [filters]);
  useEffect(() => { saveRecentsCollapsed(!recentsOpen); }, [recentsOpen]);

  const filteredAll = filterConversations(conversations, filters, query);
  // status="archived" flips the main list to the archived pool and hides the
  // bottom Archived disclosure; status="all" keeps the legacy disclosure.
  const activePool = filteredAll.filter(c => filters.status === "archived" ? c.archived : !c.archived);
  const archivedPool = filters.status === "all" ? filteredAll.filter(c => c.archived) : [];
  const sections = groupConversations(activePool, filters.group);
  const groupNames = listGroups(conversations);

  // Conversations deleted elsewhere (bulk confirm, single delete) vanish from
  // `conversations` — drop them from the selection so counts stay truthful.
  useEffect(() => {
    setSelected(prev => {
      if (prev.size === 0) return prev;
      const alive = new Set(conversations.map(c => c.id));
      const next = new Set([...prev].filter(id => alive.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [conversations]);

  const selectableIds = [
    ...sections.flatMap(s => s.items),
    ...(showArchived ? archivedPool : []),
  ].map(c => c.id);
  const allSelected = selectableIds.length > 0 && selectableIds.every(id => selected.has(id));

  const toggleSelect = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const toggleSelectAll = () =>
    setSelected(allSelected ? new Set() : new Set(selectableIds));

  const exitSelectMode = () => { setSelectMode(false); setSelected(new Set()); };

  const itemProps = {
    onDelete, onTogglePin, onToggleArchive, onRename,
    menuOpen: openMenu, setMenuOpen: setOpenMenu,
  };

  // Collapse is desktop-only state; on the drawer breakpoint it just closes.
  // Focus lands on the TopBar's #sidebarExpand (the visible collapse target).
  const handleCollapse = () => {
    if (!isDesktopSidebar()) { onClose(); return; }
    resize.setCollapsed(true);
    requestAnimationFrame(() =>
      document.getElementById("sidebarExpand")?.focus({ preventScroll: true }),
    );
  };

  const onResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 32 : 8;
    if (e.key === "ArrowLeft") { e.preventDefault(); resize.setWidth(resize.width - step); }
    else if (e.key === "ArrowRight") { e.preventDefault(); resize.setWidth(resize.width + step); }
    else if (e.key === "Home") { e.preventDefault(); resize.setWidth(SIDEBAR_MIN); }
    else if (e.key === "End") { e.preventDefault(); resize.setWidth(resize.maxWidth); }
    else if (e.key === "Enter") { e.preventDefault(); handleCollapse(); }
  };

  return (
    <>
      {/* Mobile drawer backdrop (CSS hides it at ≥801px). */}
      {isOpen && <div className="sidebar-backdrop" onClick={onClose} />}

      <aside
        id="sidebar"
        data-testid="sidebar"
        className={cn("sidebar", isOpen && "mobile-open")}
        aria-label="Navigation"
      >
        {/* ── Brand / new chat / search ──────────────────────────────── */}
        <div className="side-top">
          <div className="brand-row">
            <div className="brand">
              <div className="brand-mark" aria-hidden="true"><RukeMark /></div>
              <span>Ruke</span>
            </div>
            <button
              id="sidebarCollapse"
              className="icon-btn"
              onClick={handleCollapse}
              aria-controls="sidebar"
              aria-expanded={true}
              aria-label="Collapse sidebar"
              title="Collapse sidebar (Ctrl+B)"
            >
              <PanelLeft className="ui-icon" />
            </button>
          </div>

          <button
            id="newChatTop"
            className="icon-btn"
            onClick={onNew}
            aria-label="New conversation"
            data-testid="sidebar-new-chat"
          >
            <SquarePen className="ui-icon" />
            <span>New chat</span>
          </button>

          <div className="search-wrap">
            <Search className="ui-icon" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
              className="search"
            />
          </div>
        </div>

        {/* ── Placeholder navigation (Projects / Artifacts are (ph);
              Customize is inert — not in V7, kept with its title) ────── */}
        <nav className="nav" aria-label="Primary">
          <NavItem
            icon={<Folder className="ui-icon" />}
            label={<span>Projects <Placeholder /></span>}
            title="Projects — coming soon"
          />
          <NavItem
            icon={<Boxes className="ui-icon" />}
            label={<span>Artifacts <Placeholder /></span>}
            title="Artifacts — coming soon"
          />
          <NavItem
            icon={<Settings2 className="ui-icon" />}
            label="Customize"
            title="Customize — coming soon"
          />
        </nav>

        <div className="side-rule" />

        {/* ── Recents header (collapse/expand, View all, select, filter) ── */}
        <div className="section-head">
          {recentsOpen ? (
            <button
              data-testid="recents-toggle"
              className="sh-btn text-btn"
              onClick={() => setRecentsOpen(false)}
              aria-expanded={true}
              title="Collapse recents"
            >
              Recents
              <ChevronDown className="ui-icon" />
            </button>
          ) : (
            // Collapsed: the pill opens the full-screen browser (Claude
            // parity); a separate chevron just expands the inline list.
            <>
              <button
                data-testid="recents-view-all"
                className="sh-btn text-btn"
                onClick={onViewAll}
                title="Browse all chats"
              >
                View all
              </button>
              <button
                data-testid="recents-expand"
                className="sh-btn"
                onClick={() => setRecentsOpen(true)}
                aria-label="Expand recents"
                title="Expand recents"
              >
                <ChevronDown className="ui-icon" />
              </button>
            </>
          )}
          <span className="grow" />
          <div className="section-actions">
            {recentsOpen && (
              <button
                data-testid="recents-browse"
                className="sh-btn"
                onClick={onViewAll}
                aria-label="Browse all chats"
                title="Browse all chats"
              >
                <Maximize2 className="ui-icon" />
              </button>
            )}
            <button
              data-testid="select-mode-toggle"
              className={cn("sh-btn", selectMode && "text-btn")}
              onClick={() => {
                if (!selectMode) { setRecentsOpen(true); setSelectMode(true); return; }
                if (selected.size === 0) { exitSelectMode(); return; }
                onDeleteSelected([...selected]);
              }}
              aria-label={selectMode ? (selected.size > 0 ? `Delete ${selected.size}` : "Cancel select mode") : "Select chats"}
            >
              {/* Claude parity: while deleting (selection non-empty) the
                  Select icon is replaced by a red trash glyph. */}
              {selectMode && selected.size > 0
                ? <Trash2 className="ui-icon text-red-400" />
                : <SquareCheck className="ui-icon" />}
              {/* Label is present for text contracts; visually hidden until
                  select mode actually needs the word. */}
              <span className={cn(!selectMode && "sr-only")}>
                {selectMode && selected.size > 0
                  ? `Delete ${selected.size}`
                  : selectMode ? "Cancel" : "Select"}
              </span>
            </button>
            <RecentsFilterMenu
              filters={filters} onChange={setFilters} groupNames={groupNames}
              onStartSelect={() => { setRecentsOpen(true); setSelectMode(true); }}
            />
          </div>
        </div>

        {/* ── Select mode strip ─────────────────────────────────────── */}
        {selectMode && (
          <div className="select-strip">
            <button onClick={toggleSelectAll} data-testid="select-all" className="sh-btn">
              <SelectCheckbox checked={allSelected} />
              {allSelected ? "Deselect all" : "Select all"}
            </button>
          </div>
        )}

        {/* ── Recent conversations (independently scrollable) ───────── */}
        {recentsOpen ? (
          <div
            data-testid="conversation-list"
            className="chat-list"
            onScroll={e => e.currentTarget.classList.toggle("is-scrolling", e.currentTarget.scrollTop > 0)}
          >
            {sections.map(section => (
              <Fragment key={section.key}>
                {section.label && (
                  <div className="folder-title"><span>{section.label}</span></div>
                )}
                {section.items.map(c => (
                  <ConversationItem key={c.id} c={c} activeId={activeId} onSelect={onSelect}
                    selectMode={selectMode} selected={selected.has(c.id)} onToggleSelect={toggleSelect} {...itemProps} />
                ))}
              </Fragment>
            ))}
            {archivedPool.length > 0 && (
              <button
                className="archived-toggle"
                onClick={() => setShowArchived(v => !v)}
                aria-expanded={showArchived}
              >
                <Archive className="ui-icon" />
                Archived · {archivedPool.length}
                <ChevronRight className={cn("ui-icon chev", showArchived && "is-open")} />
              </button>
            )}
            {showArchived && (
              <div data-testid="archived-items">
                {archivedPool.map(c => (
                  <ConversationItem key={c.id} c={c} activeId={activeId} onSelect={onSelect}
                    selectMode={selectMode} selected={selected.has(c.id)} onToggleSelect={toggleSelect} {...itemProps} />
                ))}
              </div>
            )}
            {filteredAll.length === 0 && (
              <div className="chat-empty">
                {query ? "No matches." : "No chats yet."}
              </div>
            )}
          </div>
        ) : (
          <div className="chat-spacer" aria-hidden="true" />
        )}

        {/* ── Account row (anchored, does not scroll) ───────────────── */}
        {/* V7 :1711–1715 profile row: avatar, the live display name (rename in
            Settings → Profile), and the settings gear where the old Apps grid
            sat (user request 2026-12-09; "· Free" removed — name centers in
            the row now). */}
        <div className="profile">
          <div className="avatar">{name.charAt(0).toUpperCase()}</div>
          <button
            className="grow profile-account"
            aria-label="Account"
            title="Account — coming soon"
          >
            <div>{name}</div>
          </button>
          <button className="icon-btn" aria-label="Settings" title="Settings" onClick={openSettings}>
            <Settings className="ui-icon" />
          </button>
        </div>

        {/* ── Resize handle (desktop only — CSS hides it ≤800px) ────── */}
        <div
          id="sidebarResize"
          role="separator"
          aria-label="Resize sidebar"
          aria-orientation="vertical"
          aria-valuemin={SIDEBAR_MIN}
          aria-valuemax={resize.maxWidth}
          aria-valuenow={resize.width}
          tabIndex={0}
          title="Drag to resize · Double-click to reset"
          onPointerDown={e => {
            if (e.button !== 0 || !isDesktopSidebar()) return;
            e.preventDefault();
            e.stopPropagation();
            resize.beginDrag(e.clientX);
          }}
          onDoubleClick={() => resize.resetWidth()}
          onKeyDown={onResizeKeyDown}
        />
      </aside>
    </>
  );
}

function NavItem({ icon, label, title }: {
  icon: React.ReactNode; label: React.ReactNode; title: string;
}) {
  return (
    <button title={title} className="nav-item">
      <span>{icon}</span>
      <span className="grow">{label}</span>
    </button>
  );
}

function SelectCheckbox({ checked }: { checked: boolean }) {
  return (
    <span className={cn("select-checkbox", checked && "is-checked")}>
      {checked && <Check className="ui-icon select-check" />}
    </span>
  );
}

function ConversationItem({
  c, activeId, onSelect, onDelete, onTogglePin, onToggleArchive, onRename, menuOpen, setMenuOpen,
  selectMode, selected, onToggleSelect,
}: {
  c: ConversationMeta;
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onTogglePin: (id: string) => void;
  onToggleArchive: (id: string) => void;
  onRename: (id: string) => void;
  menuOpen: string | null;
  setMenuOpen: (id: string | null) => void;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
}) {
  const open = menuOpen === c.id;
  const menuRef = useRef<HTMLDivElement>(null);

  // Dismiss on any outside click / Escape so this menu and the composer's
  // effort menu can never be open at the same time. The trigger button lives
  // inside menuRef, so clicking it again still toggles through onClick.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(null); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setMenuOpen]);

  return (
    <div
      data-testid="conversation-item"
      data-conversation-id={c.id}
      onClick={() => selectMode ? onToggleSelect(c.id) : onSelect(c.id)}
      className={cn("chat-item", activeId === c.id && "active", selected && "is-selected")}
    >
      {selectMode && <SelectCheckbox checked={selected} />}
      {c.unread && (
        <span
          data-testid="unread-dot" title="Unread"
          className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] flex-shrink-0"
        />
      )}
      <span className="label">{c.title}</span>
      {c.pinned && !selectMode && <Pin className="ui-icon pin-icon" />}
      {!selectMode && (
        <div className={cn("more", open && "is-open")} ref={menuRef}>
          <button
            onClick={e => { e.stopPropagation(); setMenuOpen(open ? null : c.id); }}
            className="more-btn"
            aria-label="More actions"
          >
            <MoreHorizontal className="ui-icon" />
          </button>
          {open && (
            <div
              className="item-menu animate-in fade-in slide-in-from-top-1 duration-[140ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
              onClick={e => e.stopPropagation()}
            >
              <button onClick={() => { onRename(c.id); setMenuOpen(null); }}>
                Rename
              </button>
              <button onClick={() => { onTogglePin(c.id); setMenuOpen(null); }}>
                {c.pinned ? "Unpin" : "Pin"}
              </button>
              <button onClick={() => { onToggleArchive(c.id); setMenuOpen(null); }}>
                {c.archived ? "Unarchive" : "Archive"}
              </button>
              <div className="sep" />
              <button onClick={() => { onDelete(c.id); setMenuOpen(null); }}>
                Delete
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
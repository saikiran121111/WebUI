"use client";
import { Fragment, useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, SlidersHorizontal, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils";
import {
  ACTIVITY_OPTIONS, GROUP_OPTIONS, SORT_OPTIONS, STATUS_OPTIONS, optionLabel,
} from "../../lib/chat/recentsFilters";
import type {
  FilterOption, RecentsFilters,
} from "../../lib/chat/recentsFilters";

type RowKey = "status" | "activity" | "group" | "sort" | "groups";

const ROWS: { key: RowKey; label: string }[] = [
  { key: "status", label: "Status" },
  { key: "activity", label: "Last activity" },
  { key: "group", label: "Group by" },
  { key: "sort", label: "Sort by" },
];

/**
 * The Recents filter control (Claude-desktop parity): a popover with Status /
 * Last activity / Group by / Sort by rows, each opening a flyout of radio
 * options to its RIGHT via a body portal (V7 rf-* styling — styles/sidebar.css;
 * .sidebar overflow:hidden clips in-DOM right-side flyouts). The flyout opens
 * on a CLICK on the row — hover no longer opens or closes it (user request
 * 2026-12-09); it closes on picking an option, an outside click or Escape.
 * Follows the sidebar menu convention: plain buttons, no ARIA roles. Icons
 * keep Tailwind sizes and lucide stroke 2 — they deliberately do NOT carry
 * .ui-icon (the section-head 15px rule would override their sizing).
 */
export default function RecentsFilterMenu({ filters, onChange, groupNames, onStartSelect }: {
  filters: RecentsFilters;
  onChange: (f: RecentsFilters) => void;
  /** Existing group names; the Groups flyout row appears only when non-empty. */
  groupNames: string[];
  /** "Delete" action row: close the popover, enter the sidebar's select mode. */
  onStartSelect: () => void;
}) {
  const [open, setOpen] = useState(false);
  /** Open flyout: row key + the row's viewport rect (the portal flyout is
   *  fixed-positioned from it — .sidebar overflow would clip it in-DOM). */
  const [sub, setSub] = useState<{ key: RowKey; rect: DOMRect } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      // The flyout lives in a body portal — count it as inside, or every
      // option click would read as an outside click and close the menu.
      if (!ref.current?.contains(e.target as Node)
        && !flyoutRef.current?.contains(e.target as Node)) {
        setOpen(false); setSub(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); setSub(null); }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => { setOpen(false); setSub(null); };

  const valueFor = (key: RowKey) =>
    key === "status" ? filters.status :
    key === "activity" ? filters.activity :
    key === "group" ? filters.group : filters.sort;

  const optionsFor = (key: RowKey): FilterOption<string>[] =>
    key === "status" ? STATUS_OPTIONS :
    key === "activity" ? ACTIVITY_OPTIONS :
    key === "group" ? GROUP_OPTIONS : SORT_OPTIONS;

  const openSub = (key: RowKey, e: MouseEvent<HTMLButtonElement>) =>
    setSub({ key, rect: e.currentTarget.getBoundingClientRect() });

  const optionsForSub = (key: RowKey): FilterOption<string>[] =>
    key === "groups"
      ? [{ value: "all", label: "All" }, ...groupNames.map(g => ({ value: g, label: g }))]
      : optionsFor(key);

  const selectedFor = (key: RowKey): string =>
    key === "groups" ? filters.groupFilter : valueFor(key);

  const pick = (key: RowKey, value: string) => {
    // "groups" is the free-form Groups flyout — it writes groupFilter, not a
    // typed enum key, so it cannot go through the generic [key] spread.
    onChange(key === "groups"
      ? { ...filters, groupFilter: value }
      : { ...filters, [key]: value } as RecentsFilters);
    setSub(null);
  };

  return (
    <div className="rf-root" ref={ref}>
      <button
        data-testid="recents-filter-toggle"
        onClick={() => { setOpen(v => !v); setSub(null); }}
        aria-label="Filter chats"
        title="Filter"
        className={cn("sh-btn", open && "is-open")}
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          data-testid="recents-filter-menu"
          className="rf-menu animate-in fade-in slide-in-from-top-1 duration-[140ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          {ROWS.map(row => (
            <Fragment key={row.key}>
              <div className="relative">
                <button
                  data-testid={`recents-filter-row-${row.key}`}
                  onClick={(e) => openSub(row.key, e)}
                  className={cn("rf-row", sub?.key === row.key && "is-active")}
                >
                  <span className="rf-label">{row.label}</span>
                  <span className="rf-value">{optionLabel(optionsFor(row.key), valueFor(row.key))}</span>
                  <ChevronRight className="rf-chev" />
                </button>
              </div>
              {/* Delete action sits directly below Status (Claude parity): it
                  is an action, not a flyout — it hands off to select mode.
                  Kept OUTSIDE the row wrapper so the Status flyout opens
                  below the Status row, not below the Delete group. */}
              {row.key === "status" && (
                <>
                  <button
                    data-testid="recents-filter-delete"
                    onClick={() => { close(); onStartSelect(); }}
                    className="rf-row"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-400/85" />
                    Delete
                  </button>
                  <div className="rf-sep" />
                </>
              )}
              {row.key === "activity" && <div className="rf-sep" />}
            </Fragment>
          ))}

          {/* Groups filter: only meaningful once at least one chat has a
              group (assigned via the full-screen browser's move-to-group). */}
          {groupNames.length > 0 && (
            <div className="relative">
              <button
                data-testid="recents-filter-row-groups"
                onClick={(e) => openSub("groups", e)}
                className={cn("rf-row", sub?.key === "groups" && "is-active")}
              >
                <span className="rf-label">Groups</span>
                <span className="rf-value trunc">
                  {filters.groupFilter === "all" ? "All" : filters.groupFilter}
                </span>
                <ChevronRight className="rf-chev" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Right-side flyout, portaled to <body> so .sidebar overflow:hidden
          cannot clip it; fixed at the row's rect, flush against its right
          edge so hover travel from row into the flyout never crosses a gap. */}
      {sub && createPortal(
        <div
          ref={flyoutRef}
          data-testid={`recents-filter-${sub.key}`}
          className="rf-flyout"
          style={{ left: sub.rect.right, top: sub.rect.top }}
        >
          {optionsForSub(sub.key).map(opt => (
            <button
              key={opt.value}
              onClick={() => pick(sub.key, opt.value)}
              className={cn("rf-option", selectedFor(sub.key) === opt.value && "is-selected")}
            >
              <span className={cn("rf-check", selectedFor(sub.key) !== opt.value && "invisible")}>
                <Check className="w-3 h-3" />
              </span>
              <span className="truncate">{opt.label}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

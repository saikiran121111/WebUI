/**
 * Appearance settings (V7 migration): theme, density, message width, text
 * size, reduce-outlines and subtle glass — persisted in localStorage under
 * `rukeAppearance` and applied as html data-attributes plus an inline
 * --reading-max. The Reasoning-status switch is stored separately under
 * `rukeShowReasoning` (string "true"/"false"), mirroring the prototype.
 *
 * Styles consume the attributes in styles/tokens.css; components call
 * load/save/apply from the Appearance panel (SettingsMenu).
 */

/** Dark-only per user request 2026-12-09 — charcoal/beige removed; stored
 *  legacy values coerce to the default through pick() on load. */
export type RukeTheme = "black";
export type Density = "compact" | "comfortable" | "airy";
export type MessageWidth = "820" | "980" | "1180" | "fluid";
export type TextSize = "small" | "default" | "large";

export interface Appearance {
  theme: RukeTheme;
  density: Density;
  messageWidth: MessageWidth;
  textSize: TextSize;
  reduceOutlines: boolean;
  glass: boolean;
}

export const APPEARANCE_KEY = "rukeAppearance";
export const SHOW_REASONING_KEY = "rukeShowReasoning";

/** Prototype defaults (ruke_ui_refined_v7.html appearance system). */
export const DEFAULT_APPEARANCE: Appearance = {
  theme: "black",
  density: "comfortable",
  messageWidth: "980",
  textSize: "default",
  reduceOutlines: true,
  glass: true,
};

const THEMES: RukeTheme[] = ["black"];
const DENSITIES: Density[] = ["compact", "comfortable", "airy"];
const WIDTHS: MessageWidth[] = ["820", "980", "1180", "fluid"];
const TEXT_SIZES: TextSize[] = ["small", "default", "large"];

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export function loadAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    const parsed = JSON.parse(raw) as Partial<Appearance>;
    return {
      theme: pick(parsed.theme, THEMES, DEFAULT_APPEARANCE.theme),
      density: pick(parsed.density, DENSITIES, DEFAULT_APPEARANCE.density),
      messageWidth: pick(parsed.messageWidth, WIDTHS, DEFAULT_APPEARANCE.messageWidth),
      textSize: pick(parsed.textSize, TEXT_SIZES, DEFAULT_APPEARANCE.textSize),
      reduceOutlines:
        typeof parsed.reduceOutlines === "boolean" ? parsed.reduceOutlines : DEFAULT_APPEARANCE.reduceOutlines,
      glass: typeof parsed.glass === "boolean" ? parsed.glass : DEFAULT_APPEARANCE.glass,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearance(appearance: Appearance): void {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance));
  } catch {
    /* storage blocked (private mode) — the applied state still works in-session */
  }
}

export function applyAppearance(appearance: Appearance): void {
  const html = document.documentElement;
  html.dataset.theme = appearance.theme;
  html.dataset.density = appearance.density;
  html.dataset.messageWidth = appearance.messageWidth;
  html.dataset.textSize = appearance.textSize;
  html.dataset.reduceOutlines = String(appearance.reduceOutlines);
  html.dataset.glass = String(appearance.glass);
  html.style.setProperty(
    "--reading-max",
    appearance.messageWidth === "fluid" ? "1180px" : `${appearance.messageWidth}px`,
  );
}

/** Load persisted appearance and apply it to <html>. Returns the state. */
export function applyStoredAppearance(): Appearance {
  const appearance = loadAppearance();
  applyAppearance(appearance);
  return appearance;
}

/* ── Reasoning status (separate key, stringly typed like the prototype) ── */

export function loadShowReasoning(): boolean {
  try {
    return localStorage.getItem(SHOW_REASONING_KEY) !== "false";
  } catch {
    return true;
  }
}

export function saveShowReasoning(on: boolean): void {
  try {
    localStorage.setItem(SHOW_REASONING_KEY, String(on));
  } catch {
    /* storage blocked — in-session state still applies */
  }
}

export function applyShowReasoning(on: boolean): void {
  document.documentElement.dataset.showReasoning = String(on);
}
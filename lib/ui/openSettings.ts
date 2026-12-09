/** Open the settings modal from anywhere in the app (sidebar account gear,
 *  V7 :1714 puts the gear on the profile row). SettingsMenu listens on
 *  window, so the dispatch must be on window too — a document dispatch of a
 *  non-bubbling Event never reaches the window listener (fixed 2026-12-09).
 *  Frontend-only — nothing is sent or persisted, matching the composer-prefill
 *  / annotation handoff idiom. */
export const RUKE_OPEN_SETTINGS_EVENT = "ruke:open-settings";

export function openSettings(): void {
  window.dispatchEvent(new Event(RUKE_OPEN_SETTINGS_EVENT));
}
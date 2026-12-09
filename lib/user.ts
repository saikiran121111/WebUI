import { useEffect, useState } from "react";

/** Display name used by the landing greeting and the sidebar account row.
 *
 * Default comes from NEXT_PUBLIC_USER_NAME in .env.local; the user can
 * override it at runtime from Settings → Profile (persisted in localStorage,
 * applied live through RUKE_PROFILE_NAME_EVENT). User request 2026-12-09:
 * the name must not be static hardcoding. */
export const DEFAULT_USER_NAME = process.env.NEXT_PUBLIC_USER_NAME || "SaiKiran";

export const USER_NAME_KEY = "rukeProfileName";
export const RUKE_PROFILE_NAME_EVENT = "ruke:profile-name";

export function loadProfileName(): string {
  try {
    const raw = localStorage.getItem(USER_NAME_KEY);
    if (raw && raw.trim()) return raw.trim();
  } catch {
    /* storage blocked (private mode) — the default still applies */
  }
  return DEFAULT_USER_NAME;
}

export function saveProfileName(name: string): void {
  const trimmed = name.trim();
  try {
    if (trimmed) localStorage.setItem(USER_NAME_KEY, trimmed);
    else localStorage.removeItem(USER_NAME_KEY);
  } catch {
    /* storage blocked — the in-session state still applies */
  }
  document.dispatchEvent(new Event(RUKE_PROFILE_NAME_EVENT));
}

/** Subscribe a component to live profile-name changes (sidebar row, greeting). */
export function useProfileName(): string {
  const [name, setName] = useState<string>(DEFAULT_USER_NAME);
  useEffect(() => {
    setName(loadProfileName());
    const onChange = () => setName(loadProfileName());
    window.addEventListener(RUKE_PROFILE_NAME_EVENT, onChange);
    return () => window.removeEventListener(RUKE_PROFILE_NAME_EVENT, onChange);
  }, []);
  return name;
}
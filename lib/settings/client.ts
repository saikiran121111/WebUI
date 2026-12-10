/**
 * Client-side settings bridge. Reads the shared settings.json values that the
 * server has already merged (via /api/settings) and exposes an optimistic
 * update() so the Settings UI feels instant.
 */

import type { CompactThresholds } from "../chat/compactConfig";

export interface LlmSettings {
  llm_api_url?: string;
  llm_api_key?: string;
  /** Auto-compact threshold + on/off flag (see lib/chat/compactConfig.ts). */
  compact_thresholds?: CompactThresholds;
}

let cached: LlmSettings | null = null;
let inFlight: Promise<LlmSettings> | null = null;

/** Returns the current settings (fetched once, cached for the session). */
export function fetchSettings(force = false): Promise<LlmSettings> {
  if (!force && cached) return Promise.resolve(cached);
  if (!force && inFlight) return inFlight;
  inFlight = fetch("/api/settings")
    .then((r) => r.json())
    .then((data: any) => {
      cached = (data?.settings ?? {}) as LlmSettings;
      inFlight = null;
      return cached;
    })
    .catch(() => {
      cached = {};
      inFlight = null;
      return {} as LlmSettings;
    });
  return inFlight;
}

/**
 * F153 (2026-11-24) — the settings/client STATUS law. On HEAD saveSettings
 * never looked at `res.ok`: a failed PUT committed the optimistic patch to
 * the session cache and RESOLVED, so every caller's success path ran while
 * settings.json kept the old value. A non-2xx response is a FAILED
 * save: throw before touching any cache state; the caller's catch is the
 * honest outcome.
 */
export class SettingsSaveError extends Error {
  constructor(public readonly status: number) {
    super(`Settings save failed: HTTP ${status}`);
    this.name = "SettingsSaveError";
  }
}

/**
 * Saves settings (PUT) and updates the in-memory cache immediately so the UI
 * reflects the change without re-fetching. Throws SettingsSaveError on a
 * non-2xx response WITHOUT committing the cache (F153 status law).
 */
export async function saveSettings(patch: LlmSettings): Promise<LlmSettings> {
  const res = await fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new SettingsSaveError(res.status);
  cached = (data?.settings ?? patch) as LlmSettings;
  return cached;
}

/** Deletes settings.json and clears the local cache. Same status law. */
export async function clearSettingsRemote(): Promise<void> {
  const res = await fetch("/api/settings", { method: "DELETE" });
  if (!res.ok) throw new SettingsSaveError(res.status);
  cached = {};
}

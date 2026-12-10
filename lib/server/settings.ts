import fs from "node:fs";
import path from "node:path";

/**
 * Project-root settings.json â€” the ONE source of truth for the custom model
 * API endpoint. Written by the Settings UI (top-right "Reasoning" menu) and
 * read by every server-side call that touches the LLM. Persists across
 * restarts until the user deletes it.
 *
 * Priority: settings.json > process.env.LLM_API_URL > hardcoded fallback.
 * Reads are stat-gated and only re-parse when the file's mtime changes.
 *
 * F44 (amendment 8 Â§B): the project's own `.env.local` is now a real layer in this
 * resolver, not a private Python source. Before this, TypeScript resolved
 * settings.json > env > fallback while the Python lifecycle resolver read
 * env/.env.local first â€” two resolvers over one setting. One chain, one
 * order, in every language:
 *   settings.json > process.env > .env.local > fallback.
 * 2026-12-10: the unload/reload lifecycle belonged to the Python media
 * backend, so the derived lifecycle URLs and their env names left with it;
 * the chain now resolves only the chat URL and key.
 */

const SETTINGS_FILE = path.join(process.cwd(), "settings.json");
const DOTENV_FILE = path.join(process.cwd(), ".env.local");
const LLM_FALLBACK = "http://127.0.0.1:8080/v1/chat/completions";
const LLM_KEY_FALLBACK = "no-key";

const ENV_PROVIDER = "RUKE_LLM_PROVIDER";
const ENV_MODEL = "RUKE_LLM_MODEL";

export interface SettingsShape {
  llm_api_url?: string;
  llm_api_key?: string;
  /**
   * Auto-compact threshold + on/off flag, written by the SettingsMenu "Context"
   * tab (see lib/chat/compactConfig.ts). The chat UI is the sole reader â€” the
   * server only persists it; it never touches the LLM endpoint.
   */
  compact_thresholds?: { auto: 0 | 1; tokens: number };
  // `speech_model`, `ocr_engine`, `model_mirror` and `hf_token` are REMOVED
  // (final-decision addendum 2026-11-22 + 2026-12-10 media-backend
  // removal): the Hugging Face surface and the Python ASR/OCR engines are
  // gone, and the settings routes purge any stored value on read.
}

let cachedMtimeMs: number | null = null;
let cachedData: SettingsShape = {};

function readSettings(): SettingsShape {
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(SETTINGS_FILE).mtimeMs;
  } catch {
    // Absent: nothing on disk can be more authoritative than env/fallback.
    if (cachedMtimeMs !== null) {
      cachedMtimeMs = null;
      cachedData = {};
    }
    return cachedData;
  }
  if (mtimeMs !== cachedMtimeMs) {
    try {
      cachedData = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")) as SettingsShape;
    } catch {
      // Corrupt file: keep whatever we last parsed and retry next call.
      mtimeMs = cachedMtimeMs as number;
    }
    cachedMtimeMs = mtimeMs;
  }
  return cachedData;
}

let dotenvMtimeMs: number | null = null;
let dotenvData: Record<string, string> = {};

/** KEY=VALUE lines of the gitignored local overrides. Corrupt stays as the last parse. */
function readDotenv(): Record<string, string> {
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(DOTENV_FILE).mtimeMs;
  } catch {
    if (dotenvMtimeMs !== null) {
      dotenvMtimeMs = null;
      dotenvData = {};
    }
    return dotenvData;
  }
  if (mtimeMs !== dotenvMtimeMs) {
    try {
      const parsed: Record<string, string> = {};
      for (const raw of fs.readFileSync(DOTENV_FILE, "utf8").split(/\r?\n/)) {
        let line = raw.trim();
        if (!line || line.startsWith("#") || !line.includes("=")) continue;
        if (line.toLowerCase().startsWith("export ")) line = line.slice("export ".length).trim();
        const eq = line.indexOf("=");
        const key = line.slice(0, eq).trim();
        let value = line.slice(eq + 1).trim();
        if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) {
          value = value.slice(1, -1).trim();
        }
        if (key && value) parsed[key] = value;
      }
      dotenvData = parsed;
    } catch {
      // Unreadable/corrupt: keep the previous parse and do not accept the mtime.
      return dotenvData;
    }
    dotenvMtimeMs = mtimeMs;
  }
  return dotenvData;
}

/** One key through the shared chain. Returns undefined when nothing sets it. */
function resolveLayer(settingsValue: string | undefined, envName: string): {
  value: string;
  source: string;
} | null {
  if (typeof settingsValue === "string" && settingsValue.trim()) {
    return { value: settingsValue.trim(), source: `settings.json(${envName})` };
  }
  const fromEnv = process.env[envName];
  if (typeof fromEnv === "string" && fromEnv.trim()) {
    return { value: fromEnv.trim(), source: `process.env(${envName})` };
  }
  const fromFile = readDotenv()[envName];
  if (typeof fromFile === "string" && fromFile.trim()) {
    return { value: fromFile.trim(), source: `.env.local(${envName})` };
  }
  return null;
}

/**
 * The live model server URL. settings.json wins, env is next-best,
 * then the project's own .env.local, then the hardcoded fallback.
 */
export function llmApiUrl(): string {
  return (
    resolveLayer(readSettings().llm_api_url, "LLM_API_URL")?.value ?? LLM_FALLBACK
  );
}

export function llmApiKey(): string {
  return resolveLayer(readSettings().llm_api_key, "LLM_API_KEY")?.value ?? LLM_KEY_FALLBACK;
}

export interface ProviderConfig {
  chatUrl: string;
  apiKey: string;
  providerHint: string;
  modelId: string;
  configSource: Record<string, string>;
}

/**
 * The ONE provider configuration for this process. Any code that talks to the
 * main model â€” chat, titles, compaction â€” resolves it here so they can
 * never disagree about which server is being used. (2026-12-10: the
 * unload/reload lifecycle fields left with the Python media backend.)
 */
export function providerConfig(): ProviderConfig {
  const settings = readSettings();
  const source: Record<string, string> = {};

  const chat = resolveLayer(settings.llm_api_url, "LLM_API_URL");
  const chatUrl = chat?.value ?? LLM_FALLBACK;
  source.chatUrl = chat?.source ?? "fallback(LLM_API_URL)";

  const key = resolveLayer(settings.llm_api_key, "LLM_API_KEY");
  const apiKey = key?.value ?? LLM_KEY_FALLBACK;
  source.apiKey = key?.source ?? "fallback(LLM_API_KEY)";

  const providerHint = resolveLayer(undefined, ENV_PROVIDER)?.value ?? "";
  const modelId = resolveLayer(undefined, ENV_MODEL)?.value ?? "";

  return { chatUrl, apiKey, providerHint, modelId, configSource: source };
}

/**
 * Reads settings.json (used by the settings API routes). Returns {} when
 * the file does not exist yet.
 */
export function getSettings(): SettingsShape {
  return readSettings();
}

/**
 * Merges a patch into settings.json atomically (write-tmp + rename),
 * preserving every field not mentioned. Invalidates the read cache so
 * this process sees the new value on its next call.
 */
export function updateSettings(patch: Partial<SettingsShape>): SettingsShape {
  const next = { ...readSettings(), ...patch };
  const tmp = SETTINGS_FILE + ".tmp";
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, SETTINGS_FILE);
  cachedMtimeMs = null; // force a re-stat on the next read
  cachedData = next;
  return next;
}

/**
 * Replaces the whole stored object. The engine-preference migration purges
 * retired keys, which a merge-patch cannot express. Atomic, with the same
 * cache invalidation as updateSettings. Parity: SettingsStore::replace_settings
 * in rust-backend/crates/ruke-core/src/settings.rs.
 */
export function replaceSettings(next: SettingsShape): SettingsShape {
  const tmp = SETTINGS_FILE + ".tmp";
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, SETTINGS_FILE);
  cachedMtimeMs = null; // force a re-stat on the next read
  cachedData = next;
  return next;
}

/** Removes the file (user deleted settings â€” back to env/fallback). */
export function clearSettings(): void {
  cachedMtimeMs = null;
  cachedData = {};
  try {
    fs.rmSync(SETTINGS_FILE, { force: true });
  } catch {
    // nothing to clear
  }
}

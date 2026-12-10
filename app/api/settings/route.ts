import { NextRequest, NextResponse } from "next/server";
import {
  getSettings,
  updateSettings,
  replaceSettings,
  clearSettings,
  type SettingsShape,
} from "../../../lib/server/settings";
import { rustEnabled, rustProxy } from "../../../lib/server/rustProxy";

/**
 * FINAL DECISION addendum 2026-11-22: the Hugging Face model-manager surface
 * (search / picker / token / mirror / download) is REMOVED. 2026-12-09: the
 * Python capability backend (ASR + OCR engines) left too, so `speech_model`
 * and `ocr_engine` are retired keys, purged with the HF pair.
 *
 * RETIRED KEYS ARE PURGED, not hidden: a stored value is deleted from
 * settings.json on the first read, and a PUT writing them is ignored —
 * the only write that cannot resurrect a dead surface. The old
 * `hf_token_set` shadow view is gone from every response.
 */
const RETIRED_KEYS = ["hf_token", "model_mirror", "hf_token_set", "speech_model", "ocr_engine"] as const;

/** Purge, persisted through one atomic replace when anything changed. */
function migrateEngines(settings: Record<string, unknown>): Record<string, unknown> {
  const next = { ...settings };
  let changed = false;
  for (const k of RETIRED_KEYS) {
    if (k in next) {
      delete next[k];
      changed = true;
    }
  }
  return changed ? (replaceSettings(next as SettingsShape) as Record<string, unknown>) : next;
}

function settingsResponse(settings: Record<string, unknown>) {
  return NextResponse.json({ settings: publicSettings(settings) });
}

function publicSettings(settings: Record<string, unknown>): Record<string, unknown> {
  const out = { ...settings };
  for (const k of RETIRED_KEYS) delete out[k];
  return out;
}

// GET/DELETE gained an optional `req` purely for the Part-8 proxy branch;
// direct in-process callers (vitest goldens) keep working argument-less.
export async function GET(req?: NextRequest) {
  if (rustEnabled() && req) return rustProxy(req, "/api/ruke/settings");
  return settingsResponse(migrateEngines(getSettings() as Record<string, unknown>));
}

export async function PUT(req: Request) {
  if (rustEnabled()) return rustProxy(req, "/api/ruke/settings");
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const patch: Parameters<typeof updateSettings>[0] = {};
  if (typeof body.llm_api_url === "string" && body.llm_api_url.trim()) {
    patch.llm_api_url = body.llm_api_url.trim();
  }
  if (typeof body.llm_api_key === "string") {
    patch.llm_api_key = body.llm_api_key;
  }
  // Auto-compact threshold (the chat UI's own setting — server persists it,
  // never reads it into the LLM path).
  const ct = body.compact_thresholds;
  if (ct && typeof ct === "object" && "auto" in ct && "tokens" in ct) {
    const auto = (ct as { auto?: unknown }).auto;
    const tokens = (ct as { tokens?: unknown }).tokens;
    patch.compact_thresholds = {
      auto: auto === 1 ? 1 : 0,
      tokens: typeof tokens === "number" && Number.isFinite(tokens)
        ? Math.max(0, Math.round(tokens))
        : 0,
    };
  }
  // The retired engine keys (hf_token/model_mirror/speech_model/ocr_engine)
  // are IGNORED on write — they never reach the store (purge law above;
  // settings_routes.rs parity).
  updateSettings(patch);
  return settingsResponse(migrateEngines(getSettings() as Record<string, unknown>));
}

export async function DELETE(req?: NextRequest) {
  if (rustEnabled() && req) return rustProxy(req, "/api/ruke/settings");
  clearSettings();
  return NextResponse.json({ ok: true });
}

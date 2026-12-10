/**
 * One authoritative provider configuration (amendment 8 section B).
 *
 * The defect: chat resolved settings.json > env > fallback while the Python lifecycle
 * resolver read env/.env.local first. These tests pin the shared chain
 * (settings.json > process.env > .env.local > fallback) for the chat URL and key.
 *
 * 2026-12-10: the unload/reload lifecycle (controlOrigin, lifecycleBase,
 * unloadUrl/reloadUrl, automaticHandoff) belonged to the Python media
 * backend, so those fields and their env names left; the chain now resolves
 * only chatUrl/apiKey plus the provider hint and model id.
 *
 * Resolution is exercised against a throwaway cwd so this never reads or writes the real
 * repo settings.json / .env.local, and never needs a live model endpoint.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ENV_KEYS = [
  "LLM_API_URL",
  "LLM_API_KEY",
  "RUKE_LLM_PROVIDER",
  "RUKE_LLM_MODEL",
] as const;

type SettingsModule = typeof import("../../lib/server/settings");

async function loadSettingsAt(cwd: string): Promise<SettingsModule> {
  const previous = process.cwd();
  const saved: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  process.chdir(cwd);
  try {
    // Fresh module instances: the file caches are mtime-gated per module.
    vi.resetModules();
    return await import("../../lib/server/settings");
  } finally {
    process.chdir(previous);
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function sandbox(write?: (dir: string) => void): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruke-provider-"));
  write?.(dir);
  return dir;
}

const CHAT = "http://127.0.0.1:9099/v1/chat/completions";

describe("one provider chain (settings.json > process.env > .env.local > fallback)", () => {
  const cleanups: string[] = [];
  afterEach(() => {
    while (cleanups.length) {
      try {
        fs.rmSync(cleanups.pop()!, { recursive: true, force: true });
      } catch {
        /* best effort */
      }
    }
  });

  it("settings.json wins over both env layers", async () => {
    const dir = sandbox((d) => {
      fs.writeFileSync(path.join(d, "settings.json"), JSON.stringify({ llm_api_url: CHAT, llm_api_key: "from-settings" }));
      fs.writeFileSync(path.join(d, ".env.local"), "LLM_API_URL=http://dotenv-host:1/v1/chat/completions\n");
    });
    cleanups.push(dir);
    process.env.LLM_API_URL = "http://env-host:1/v1/chat/completions";
    try {
      const m = await loadSettingsAt(dir);
      expect(m.llmApiUrl()).toBe(CHAT);
      expect(m.llmApiKey()).toBe("from-settings");
      const cfg = m.providerConfig();
      expect(cfg.chatUrl).toBe(CHAT);
      expect(cfg.configSource.chatUrl).toBe("settings.json(LLM_API_URL)");
      expect(cfg.configSource.apiKey).toBe("settings.json(LLM_API_KEY)");
    } finally {
      delete process.env.LLM_API_URL;
    }
  });

  it("process.env beats .env.local, and .env.local is a real layer at all", async () => {
    const dir = sandbox((d) => {
      fs.writeFileSync(path.join(d, ".env.local"), 'LLM_API_URL="http://127.0.0.1:8080/v1/chat/completions"\nLLM_API_KEY=dotenv-key\n');
    });
    cleanups.push(dir);
    const a = await loadSettingsAt(dir);
    expect(a.llmApiUrl()).toBe("http://127.0.0.1:8080/v1/chat/completions");
    expect(a.llmApiKey()).toBe("dotenv-key");
    expect(a.providerConfig().configSource.chatUrl).toBe(".env.local(LLM_API_URL)");

    process.env.LLM_API_URL = CHAT;
    try {
      const b = await loadSettingsAt(dir);
      expect(b.llmApiUrl()).toBe(CHAT);
      expect(b.providerConfig().configSource.chatUrl).toBe("process.env(LLM_API_URL)");
    } finally {
      delete process.env.LLM_API_URL;
    }
  });

  it("an explicit URL prefix survives verbatim", async () => {
    const dir = sandbox((d) => {
      fs.writeFileSync(path.join(d, "settings.json"), JSON.stringify({ llm_api_url: "https://gw.example.com/tenant/v1/chat/completions" }));
    });
    cleanups.push(dir);
    const m = await loadSettingsAt(dir);
    expect(m.providerConfig().chatUrl).toBe("https://gw.example.com/tenant/v1/chat/completions");
  });

  it("the provider hint and model id resolve from env", async () => {
    const dir = sandbox();
    cleanups.push(dir);
    process.env.RUKE_LLM_PROVIDER = "strata";
    process.env.RUKE_LLM_MODEL = "ruke-main";
    try {
      const m = await loadSettingsAt(dir);
      const cfg = m.providerConfig();
      expect(cfg.providerHint).toBe("strata");
      expect(cfg.modelId).toBe("ruke-main");
      expect(cfg.configSource.chatUrl).toBe("fallback(LLM_API_URL)");
    } finally {
      delete process.env.RUKE_LLM_PROVIDER;
      delete process.env.RUKE_LLM_MODEL;
    }
  });

  it("nothing configured still resolves, with no personal absolute path", async () => {
    const dir = sandbox();
    cleanups.push(dir);
    const m = await loadSettingsAt(dir);
    const cfg = m.providerConfig();
    expect(cfg.chatUrl).toBe("http://127.0.0.1:8080/v1/chat/completions");
    expect(cfg.configSource.chatUrl).toBe("fallback(LLM_API_URL)");
    expect(cfg.apiKey).toBe("no-key");
    expect(cfg.configSource.apiKey).toBe("fallback(LLM_API_KEY)");
  });
});

/**
 * Task-scope parity harness (task-scope audit 2026-11-02, brief items #1/#3/#4/#5/#6).
 *
 * "The corpus is the contract": this vitest suite and the Rust `#[cfg(test)]`
 * tests in `rust-backend/crates/ruke-server/src/task_scope.rs` both replay
 * the SAME fixture file — `rust-backend/fixtures/task-scope/cases.json`.
 * Either side drifting without the other fails its suite. No brand lists, no
 * TLD guessing, no fabricated domains — the corpus pins exactly that.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  deriveTaskScope,
  foldTaskScope,
  mergeTaskScope,
  resolveTarget,
  resolveTaskScope,
  isFollowUp,
  carriesOwnTask,
  isEnforceableScope,
  isOperationalScope,
  scopeHosts,
  registrableHost,
  type SiteTarget,
  type TaskScope,
} from "../../lib/decision/task-scope";

// ── Corpus loader (shared with the Rust test suite) ────────────────────────

interface FixtureCase {
  name: string;
  prompt: string;
  intent: TaskScope["intent"];
  targets: SiteTarget[];
  excludedPhrases: string[];
  authorizedHosts: string[];
}
interface FixtureResolution {
  name: string;
  phrase: string;
  max: number;
  candidates: string[];
  expect: SiteTarget;
}
interface FixtureMerge {
  name: string;
  prev: TaskScope;
  prompt: string;
  expect: TaskScope;
}
interface Fixture {
  cases: FixtureCase[];
  resolutions: FixtureResolution[];
  merges: FixtureMerge[];
}

const CORPUS_PATH = new URL(
  "../../rust-backend/fixtures/task-scope/cases.json",
  import.meta.url,
);
const CORPUS = JSON.parse(
  readFileSync(fileURLToPath(CORPUS_PATH), "utf8"),
) as Fixture;

/** Exact-shape comparison (field-for-field; key order irrelevant to toEqual). */
const targetShape = (t: SiteTarget) => ({
  phrase: t.phrase,
  state: t.state,
  host: t.host,
  url: t.url,
  candidates: t.candidates,
  provenance: t.provenance,
});
const scopeShape = (s: TaskScope) => ({
  intent: s.intent,
  targets: s.targets.map(targetShape),
  excludedPhrases: s.excludedPhrases,
  authorizedHosts: s.authorizedHosts,
});

describe("task-scope corpus (parity with ruke-server task_scope.rs)", () => {
  it("corpus is present and substantial", () => {
    expect(CORPUS.cases.length).toBeGreaterThanOrEqual(30);
    expect(CORPUS.resolutions.length).toBeGreaterThanOrEqual(5);
    expect(CORPUS.merges.length).toBeGreaterThanOrEqual(3);
  });

  for (const c of CORPUS.cases) {
    it(`derive: ${c.name}`, () => {
      const got = deriveTaskScope(c.prompt);
      expect(scopeShape(got)).toEqual({
        intent: c.intent,
        targets: c.targets.map(targetShape),
        excludedPhrases: c.excludedPhrases,
        authorizedHosts: c.authorizedHosts,
      });
    });
  }

  for (const r of CORPUS.resolutions) {
    it(`resolve: ${r.name}`, () => {
      const input: SiteTarget = {
        phrase: r.phrase,
        state: "unresolved",
        host: "",
        url: "",
        candidates: [],
        provenance: "none",
      };
      const got = resolveTarget(input, r.candidates, r.max, "resolved_search");
      expect(targetShape(got)).toEqual(targetShape(r.expect));
    });
  }

  for (const m of CORPUS.merges) {
    it(`merge: ${m.name}`, () => {
      expect(scopeShape(mergeTaskScope(m.prev, m.prompt))).toEqual(
        scopeShape(m.expect),
      );
    });
  }
});

// ── TS-side law tests (mirrored inline by the Rust #[cfg(test)] module) ────

describe("task-scope laws (TS side)", () => {
  it("registrableHost is PSL-aware (registrable domain, not suffix)", () => {
    expect(registrableHost("https://www.zepto.com/x")).toBe("zepto.com");
    expect(registrableHost("docs.example.dev")).toBe("example.dev");
    expect(registrableHost("foo.community")).toBe("foo.community");
    expect(registrableHost("blinkit.com")).toBe("blinkit.com");
    expect(registrableHost("")).toBeNull();
  });

  it("no sentence-initial word can become a site ('what.com' bug family)", () => {
    const s = deriveTaskScope(
      "What is the price of kingfisher beer 650ml on the official site?",
    );
    expect(s.targets).toHaveLength(0);
    expect(s.intent).not.toBe("operate");
    for (const t of s.targets) {
      expect(t.host).not.toBe("what.com");
      expect(t.phrase.toLowerCase()).not.toBe("what");
    }
  });

  it("bare operational targets are NEVER given a guessed domain", () => {
    const s = deriveTaskScope("Order milk on Zepto");
    expect(s.intent).toBe("operate");
    expect(s.targets[0].phrase).toBe("Zepto");
    expect(s.targets[0].host).toBe("");
    expect(s.targets[0].state).toBe("unresolved");
    expect(isEnforceableScope(s)).toBe(true);
    // resolution ONLY from real retrieval candidates, never fabricated
    const r = resolveTaskScope(s, ["https://zepto.com/brand/x"], {
      max: 8,
      provenance: "resolved_search",
    });
    expect(r.targets[0].host).toBe("zepto.com");
    expect(scopeHosts(r)).toEqual(["zepto.com"]);
  });

  it("resolveTarget returns the input untouched when no candidate matches", () => {
    const input: SiteTarget = {
      phrase: "milkman",
      state: "unresolved",
      host: "",
      url: "",
      candidates: [],
      provenance: "none",
    };
    const got = resolveTarget(input, ["dmart.com", "jio.com"], 8, "resolved_search");
    expect(got).toEqual(input);
  });

  it("follow-up inheritance needs a real previous scope", () => {
    // §4c (2026-11-13): "now" is a temporal adverb, NOT anaphora — this
    // pin was the legacy brittle-cue leg (fixture "followup-inherits-
    // previous-scope"); the predicate is now false AND the no-previous
    // merge still lands scope-free, as before.
    expect(isFollowUp("now find the price")).toBe(false);
    const got = mergeTaskScope(null, "now find the price");
    expect(got.intent).toBe("none");
    expect(got.targets).toHaveLength(0);
  });

  it("§4c continuation cues: anaphora, not connectives (⇔ rust follow_up_cues_are_anaphora_not_connectives)", () => {
    // Counterexamples first: bare connectives and temporals alone are NOT
    // continuation evidence — "now"/"and" once carried the wrong subject
    // across turns...
    expect(isFollowUp("now find the price")).toBe(false);
    expect(isFollowUp("and find the price")).toBe(false);
    expect(isFollowUp("Write a short poem")).toBe(false);
    // ...then the positive controls: the SAME connective before a verbless
    // interrogative fragment still resolves against the previous scope
    // (leading scaffold stripped, interrogative head), the additive "too"
    // refers back to the previous proposition, and "its" is anaphora.
    expect(isFollowUp("and what about the delivery fee")).toBe(true);
    expect(isFollowUp("add bread too")).toBe(true);
    expect(isFollowUp("find its price")).toBe(true);
    // The predicate proves NOTHING without an antecedent: with no previous
    // scope, a pronoun-headed research ask stands on its own.
    expect(mergeTaskScope(null, "what is its rating?").intent).toBe("research");
    // The reset law (fixture leg "bare-now-ask-resets-scope", inline
    // double): a fresh "now" ask against an operate session drops it.
    const prev: TaskScope = {
      intent: "operate",
      targets: [{ phrase: "Zepto", state: "unresolved", host: "", url: "", candidates: [], provenance: "none" }],
      excludedPhrases: [],
      authorizedHosts: [],
    };
    const reset = mergeTaskScope(prev, "now find the price");
    expect(reset.intent).toBe("none");
    expect(reset.targets).toHaveLength(0);
  });

  it("§4c evidence-wall split: site_info resolves, only operate walls (⇔ rust enforce_ladder)", () => {
    const op = deriveTaskScope("order milk on Zepto");
    expect(isEnforceableScope(op)).toBe(true);
    // Only OPERATE scopes carry the evidence wall (mandatory-host drop /
    // read gates). Operate is always also enforceable (one direction).
    expect(isOperationalScope(op)).toBe(true);
    // Counterexample: site_info PASSES the enforceable gate (its resolved
    // target drives resolution, gate carry, and ordering) but is NOT
    // operational — outside corroboration is never banned there.
    const si = deriveTaskScope("what's the price of milk on blinkit");
    expect(isEnforceableScope(si)).toBe(true);
    expect(isOperationalScope(si)).toBe(false);
    expect(
      isOperationalScope({ intent: "none", targets: [], excludedPhrases: [], authorizedHosts: [] }),
    ).toBe(false);
  });

  it("fold carries scope across short follow-ups", () => {
    // ⇔ Rust fold_carries_scope_across_followups (brief #6).
    const s = foldTaskScope([
      "Order milk on Zepto",
      "what about the delivery fee",
    ]);
    expect(s.targets.length).toBeGreaterThan(0);
    expect(s.targets.some((t) => t.phrase.toLowerCase() === "zepto")).toBe(true);
  });

  it("fold: an unrelated fresh ask REPLACES the old scope", () => {
    // ⇔ Rust fold_unrelated_fresh_ask_replaces_scope — the merge replace
    // law holds through the fold; old constraints never leak forward.
    const s = foldTaskScope([
      "Order milk on Zepto",
      "compare amazon.com vs flipkart.com laptops",
    ]);
    expect(s.targets.every((t) => t.phrase.toLowerCase() !== "zepto")).toBe(true);
    expect(s.targets.length).toBeGreaterThan(0);
  });

  it("fold: empty/blank prompt lists yield the empty scope", () => {
    // ⇔ Rust fold_blank_and_empty_prompts_yield_empty_scope.
    const empty: TaskScope = { intent: "none", targets: [], excludedPhrases: [], authorizedHosts: [] };
    expect(foldTaskScope([])).toEqual(empty);
    expect(foldTaskScope(["", "   "])).toEqual(empty);
  });

  it("operate implies a target; verbs alone derive none", () => {
    const s = deriveTaskScope("order milk on Zepto");
    expect(s.intent).toBe("operate");
    expect(s.targets.length).toBeGreaterThan(0);
    const n = deriveTaskScope("please do it now");
    expect(n.intent).toBe("none");
    expect(n.targets).toHaveLength(0);
  });

  it("scope hosts keep first-seen order and include authorized hosts", () => {
    const s = deriveTaskScope(
      "you can use paytm.com to pay on the blinkit order",
    );
    expect(s.intent).toBe("operate");
    const resolved = {
      ...s,
      targets: s.targets.map((t) =>
        t.phrase.toLowerCase() === "blinkit" ? { ...t, state: "resolved" as const, host: "blinkit.com" } : t,
      ),
    };
    expect(scopeHosts(resolved)).toEqual(["blinkit.com", "paytm.com"]);
  });

  // F04 (2026-11-15 audit): an old task scope leaking into an unrelated request.
  // One law, two languages: carriesOwnTask (TS) == carries_own_task (Rust).
  it("F04 self-task predicate: own action + own matter beats a pronoun cue", () => {
    for (const p of [
      "Write a poem about it",
      "Translate this into French",
      "Summarize it in three bullet points for my landlord",
      "Draw a picture of this",
    ]) {
      expect(carriesOwnTask(p), `expected own task: ${p}`).toBe(true);
    }
    for (const p of [
      "add bread too",
      "on the checkout page",
      "the chargers again",
      "What is its rating?",
      "and what about the delivery fee",
      "find its price",
      "pizza too",
      "",
    ]) {
      expect(carriesOwnTask(p), `expected continuation: ${p}`).toBe(false);
    }
  });

  it("F04 a pronoun inside a fresh request is not action authorization", () => {
    const session = ["Order milk on Zepto"];
    for (const follow of ["Write a poem about it", "Translate this into French"]) {
      const scope = foldTaskScope([...session, follow]);
      expect(scope.intent, `intent leaked from: ${follow}`).toBe("none");
      expect(scope.targets, `destination leaked from: ${follow}`).toEqual([]);
      expect(isOperationalScope(scope), `operational wall from: ${follow}`).toBe(false);
    }
    // Separation law: a fresh ask that borrows this domain's OWN research verb
    // legitimately derives that intent, and its pronoun may keep the previous
    // SUBJECT as evidence scope - what must not survive is the ACTION: no
    // operate intent, no mandatoryHosts wall, no browser routing.
    const explain = foldTaskScope([...session, "Explain it in simple words for a five year old"]);
    expect(explain.intent).toBe("research");
    expect(explain.targets.map((t) => t.phrase)).toEqual(["Zepto"]);
    expect(isOperationalScope(explain), "a research carry must never become a wall").toBe(false);
  });

  it("F04 positive controls: real continuation still carries the site task", () => {
    const session = ["Order milk on Zepto"];
    for (const follow of ["add bread too", "the chargers again", "on the checkout page"]) {
      const scope = foldTaskScope([...session, follow]);
      expect(scope.intent, `continuity lost: ${follow}`).toBe("operate");
      expect(scope.targets.map((t) => t.phrase), `destination lost: ${follow}`).toEqual(["Zepto"]);
    }
    const subject = foldTaskScope([...session, "What is its rating?"]);
    expect(subject.intent).toBe("research");
    expect(subject.targets.map((t) => t.phrase)).toEqual(["Zepto"]);
    expect(isOperationalScope(subject), "research carry must not become a wall").toBe(false);
  });
});

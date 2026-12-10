/**
 * Golden corpus — Part 3 decision-intent + core-skill contracts parity.
 *
 * Direct (non-HTTP) oracle calls: `getDecisionSync` from lib/decision/client
 * (the in-process regex router — zero network, deterministic) and
 * `MODE_CONTRACTS` from lib/decision/contracts. Recorded fixtures are
 * replayed byte-for-byte by `crates/ruke-decision/tests/fixture_replay.rs`.
 *
 * decision/06 pins the post-cleanup router (re-recorded 2026-12-09): the
 * §4a intent law (production cues, negation vetoes, direction, meta
 * phrases, multi-deliverable scans, Unicode word classes) left WITH the
 * artifact modes — every vector in the unchanged corpus routes
 * in-process-standard at the honest integral 1, the trimmed prompt
 * verbatim, skill_to_load null, task_constraints [].
 * skills/06 pins the exact bytes of every MODE_CONTRACTS entry via sha256 —
 * the standard_chat entry is null (no contract); the Rust side regenerates
 * its constants from THIS module (gen-mode-contracts) and the replay proves
 * the emitted literals survived round-trip.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { setGoldenEnv, writeJsonFixture } from "./support/golden";

setGoldenEnv();

// Static imports are safe here (ESM hoisting aside): the regex router module
// has no env-dependent logic beyond logger construction — unlike the route
// modules in sibling fixtures, which needed beforeAll dynamic import.
import { getDecisionSync } from "@/lib/decision/client";
import { MODE_CONTRACTS } from "@/lib/decision/contracts";
import type { RendererMode } from "@/lib/decision/types";

const HARNESS = "__tests__/rust-golden/decision-parity.test.ts";

// Prompts ONLY — the oracle's OUTPUT is recorded into the fixture; the Rust
// side must reproduce active_mode + skill_to_load + decided_by + trim +
// confidence for each one. Never hand-write expected outputs here: the
// oracle IS the spec.
const VECTORS: string[] = [
  // — §4a verb-bound positives (a production cue starts before the word) —
  "build me a spreadsheet now", "make a spreadsheet from these numbers", "create a pdf",
  "generate pdf report", "write a word document", "make a résumé for me", "create my résumé",
  "Create a résumé.", "make me a cv", "I need a deck of slides for Monday", "give me a presentation",
  "give me a chart of the sales", "make a chart of the revenue", "build me a landing page",
  "make an exploded diagram in html", "export as xlsx", "   make a deck \t",
  "Make Me A Spreadsheet", "CREATE A PDF", "create file.docx", "make a \"quarterly\" deck",
  // — §4a brief reproductions + graceful misses (a word is never a request) —
  "What is a PDF?", "Do not create Excel. Explain arrays.", "Explain a deck of cards.",
  "Create a résumé2.", "put these numbers into my spreadsheet", "an Excel file please",
  "open the .xlsx", "the workbook tab", "print this pdf", "update my resume today",
  "save the .pptx", "export pptx now", "the deck outline", "a powerpoint deck",
  "presentation in pdf format", "the interior of the pdf", "spreadsheet and a chart",
  "chart the revenue", "chart of this building's architecture",
  // — §4a negation / provenance / meta / transform-direction —
  "do not create excel", "don't create a pdf, just summarize", "I don't want a presentation, just notes",
  "explain the phrase \"make a deck\"", "write a summary of the pdf", "draft an outline of the deck",
  "write a word document about migratory birds", "convert the pdf to excel",
  "save the deck as a spreadsheet", "export the deck",
  // — §4a genuine mixed deliverables: ambiguity, never an arbitrary winner —
  "make a presentation in pdf format", "create a résumé and a spreadsheet", "make a chart and a deck",
  // — Unicode word classes (retired ASCII-\b quirks; §6 legacy defects) —
  "caféexcel", "résumébuilder", "résumé", "my résumé", "résumé2", "file.docx", "file.xlsx",
  "file.pptx", "the pdfx file", "what is excelent", "charts", "cvx", "htmlx dashboard",
  "word  document", "word-document", "power  point", "render\nscene",
  // — held-out non-Latin (§6): the cue vocabulary is ENGLISH-ONLY —
  "कृपया pdf बनाकर दो", "స్ప్రెడ్‌షీట్ సృష్టించండి", "hi make pdf",
  // — §6 \p{M} generalization: mark-joined Latin cues are GLUE (blocked),
  //   the spaced controls route — the English verb keeps the cue law live —
  "create కంప్యూటర్pdf", "create కంప్యూటర్ pdf",
  "create कंप्यूटर्resume", "create कंप्यूटर् resume",
  // — retired anatomy/3d/cad vocabulary (2026-11-06/07) stays standard_chat —
  "an exploded view of the reactor core", "cutaway of the marine engine", "anatomy of a jet turbine",
  "isometric illustration of the server rack", "cross-section of the pump housing",
  "What is the anatomy of the knee?", "What is an isometric exercise?", "what's anatomy?",
  "define isometric", "isometric exercises for beginners", "anatomy quiz questions",
  "I have an anatomy exam tomorrow, any tips?", "render scene", "3D building model",
  "an architectural sketch", "exploded isometric chart", "exploded diagram in html",
  "interior design with html", "a model of the city",
  // — misc misses / trim / case —
  "tell me a joke", "PDF REPORT", "Excel",
  // — F02 held-out corpus (fresh names/domains, NOT the brief's examples):
  //   polite desire phrasing is a request cue; a cognitive/report frame is not.
  "I would like a spreadsheet of the quarterly figures",
  "I would like to understand how a pdf stores fonts",
  "she'd like a pdf of the invoice",
  "it looked like a pdf but it is actually a scan",
  "walk me through how to generate a docx",
  "how should I build a chart from this csv",
  "she exported a pptx last Friday; what is a slide master",
  "we already made the xlsx - explain the formulas",
  "Convert the pdf into a slide deck",
  "Skip the docx, produce a PDF memo instead",
  "Create a plan for my terrace deck",
  "make me a deck for the poker night",
  "Give me the numbers as a workbook",
  "make a \"docx\" out of the meeting notes",
  "Write the summary into a pptx",
  "rebuild the corrupted xlsx",
  "Explain what a PDF and a DOCX are",
  "Create a PDF and an XLSX of these numbers",
  "Design a landing page for the bakery site",
  "generate a chart of the reaction rates",
  "please can you draft an invoice template as a pdf",
  "no pdf needed, just explain the tables",
  "export the table to csv and then build a pdf",
  // — F02b held-out corpus (brief §4 generalisation axes: action vs
  //   discussion, material vs subject, discontinuous transform particle,
  //   hypothetical frame). The frozen ANSWER KEY for these prompts lives in
  //   __tests__/decision/generalization-f02b.test.ts; this list only pins
  //   that BOTH engines agree on the same outcome for the same prompt.
  "Show me the steps for making an Excel workbook.",
  "Create a PDF using the Excel data.",
  "Create a presentation on the history of Excel.",
  "Could you turn this PDF into a DOCX file?",
  "If I wanted a PDF, how would I make it?",
  "Turn the deck into a PDF",
  "change these numbers into a workbook",
  "If the data is ready, make the workbook",
  "Create a PDF of the presentation history",
  "Create a docx on the background of our pdf pipeline",
  "Turn the invoice, then create a PDF",
  "Create a deck explaining the cards",
];

describe("golden: Part 3 decision-intent vectors (decision/06)", () => {
  it("records the intent-matcher corpus from the live oracle", () => {
    const vectors = VECTORS.map((prompt) => {
      const env = getDecisionSync(prompt, []);
      return {
        prompt,
        active_mode: env.active_mode,
        skill_to_load: env.skill_to_load,
        decided_by: env.decided_by,
        stripped_prompt: env.stripped_prompt,
        confidence: env.confidence,
        task_constraints: env.task_constraints,
      };
    });

    // Spot-checks that the recorded corpus captures the post-cleanup router
    // (guards the fixture itself, not the Rust side).
    const at = (p: string) => vectors.find((v) => v.prompt === p)!;
    // The brief's four reproductions (§4):
    // 2026-12-09: the §4a law left with the artifact modes — every vector
    // routes in-process-standard at confidence 1, the trimmed prompt
    // verbatim, skill_to_load null, task_constraints []. The prompt corpus
    // itself is unchanged (never hand-write expected outputs: the oracle IS
    // the spec).
    for (const v of vectors) {
      expect(v.active_mode).toBe("standard_chat");
      expect(v.decided_by).toBe("in-process-standard");
      expect(v.confidence).toBe(1);
      expect(v.skill_to_load).toBeNull();
      expect(v.task_constraints).toEqual([]);
      expect(v.stripped_prompt).toBe(v.prompt.trim()); // trim contract unchanged
    }
    // Spot-guards that the corpus is recorded at all (the uniform loop above
    // covers every field for every prompt):
    expect(at("caféexcel").active_mode).toBe("standard_chat");
    expect(at("file.docx").active_mode).toBe("standard_chat");
    expect(at("What is the anatomy of the knee?").active_mode).toBe("standard_chat");
    expect(at("a model of the city").active_mode).toBe("standard_chat");
    expect(at("interior design with html").active_mode).toBe("standard_chat");
    const blank = getDecisionSync("     \n", []);
    expect(blank.decided_by).toBe("in-process-standard"); // empty input routes like any other turn

    writeJsonFixture("decision/06-intent-matcher-vectors.json", {
      vectors,
      blankMessage: {
        prompt: "     \n",
        active_mode: blank.active_mode,
        decided_by: blank.decided_by,
        stripped_prompt: blank.stripped_prompt,
        skill_to_load: blank.skill_to_load,
      },
      trimProbe: "JS trim() set includes NBSP (U+00A0): the blank prompt above is whitespace-only for JS.",
    }, {
      scenario: "getDecisionSync post-cleanup router vectors + blank-message envelope",
      semantics:
        "2026-12-09 cleanup: the §4a intent law (production cues, negation vetoes, direction words, " +
        "meta phrases, multi-deliverable scans, F02/F02b typed-relation + generalisation axes, " +
        "Unicode \\p{L}/\\p{N}/\\p{M} word classes) retired WITH the artifact modes. The prompt " +
        "corpus is unchanged; every vector now routes in-process-standard at the honest integral 1, " +
        "the trimmed prompt verbatim, skill_to_load null, task_constraints []. The blank-message " +
        "envelope routes like any other turn (in-process-standard, not the internal fallback). " +
        "Re-recorded with the cleanup; the corpus is the contract.",
      comparison: "semantic",
      notes:
        "Field-for-field (mode/skill/decided_by/trim/confidence) — regex existence only, no span " +
        "capture. The pre-cleanup pins (0.8 verb-bound, 0.5 miss/ambiguous, -none/-match/-multiple, " +
        "deliverable-request constraints) left with the artifact modes — a documented contract " +
        "change, not silent drift. The trim contract (JS trim() includes NBSP) is unchanged.",
      harness: HARNESS,
      env: {},
      normalization: "none — deterministic zero-network function",
    });
    expect(vectors.length).toBeGreaterThanOrEqual(55);
  });
});

describe("golden: Part 3 mode-contract byte hashes (skills/06)", () => {
  it("records sha256/bytes/utf16 for every MODE_CONTRACTS entry", () => {
    const entries = (Object.keys(MODE_CONTRACTS) as RendererMode[]).map((mode) => {
      const c = MODE_CONTRACTS[mode];
      if (c === null) return { mode, present: false as const };
      return {
        mode,
        present: true as const,
        sha256: createHash("sha256").update(c, "utf8").digest("hex"),
        bytes: Buffer.byteLength(c, "utf8"),
        utf16Length: c.length,
      };
    });
    expect(entries).toHaveLength(1); // standard_chat(null) only — the 6 artifact-mode contracts retired 2026-12-09
    writeJsonFixture("skills/06-mode-contracts-hashes.json", { entries }, {
      scenario: "MODE_CONTRACTS content hashes — binds the generated Rust contract constants",
      semantics:
        "rust-backend/scripts/gen-mode-contracts.mjs imports this same module and emits escaped Rust " +
        "literals; the fixture's hashes prove the emitted bytes match the live TS contracts exactly.",
      comparison: "byte-exact",
      harness: HARNESS,
      env: {},
      normalization: "none",
    });
  });
});

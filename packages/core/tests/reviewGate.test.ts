import { describe, it, expect, vi } from "vitest";
import {
  parseCriteria,
  findSection,
  parseVerdict,
  formatVerdict,
  handleReview,
} from "../src/reviewGate.js";
import type { KnowledgeBase } from "../src/knowledge.js";
import type { LabBotConfig } from "../src/config.js";
import type { IncomingMessage, Provider, Verdict } from "../src/types.js";

const CRITERIA = `# Review Criteria

Some intro prose that should be ignored.

## presentation
- [ ] Has a take-home message
- [ ] Results are the bulk
Notes about presentations, ignored.

## poster
- [ ] One central figure
* [ ] Title readable from afar

## empty-section
(no items here)
`;

describe("parseCriteria", () => {
  it("parses checklist items grouped by work type", () => {
    const sections = parseCriteria(CRITERIA);
    expect(sections.map((s) => s.workType)).toEqual(["presentation", "poster"]); // empty dropped
    expect(sections[0]!.items).toEqual(["Has a take-home message", "Results are the bulk"]);
    expect(sections[1]!.items).toEqual(["One central figure", "Title readable from afar"]);
  });

  it("ignores prose and checked/unchecked variations", () => {
    const sections = parseCriteria("## x\n- [x] done\n- [ ] todo\n- [] loose");
    expect(sections[0]!.items).toEqual(["done", "todo", "loose"]);
  });
});

describe("findSection", () => {
  const sections = parseCriteria(CRITERIA);
  it("matches a work type case-insensitively", () => {
    expect(findSection(sections, "POSTER")?.workType).toBe("poster");
  });
  it("returns undefined when no work type matches", () => {
    expect(findSection(sections, "thesis")).toBeUndefined();
    expect(findSection(sections, undefined)).toBeUndefined();
  });

  it("falls back to the only section when there's exactly one and no work type", () => {
    const single = parseCriteria("## thesis\n- [ ] Has chapters");
    expect(findSection(single, undefined)?.workType).toBe("thesis");
  });
});

describe("parseVerdict", () => {
  const good: Verdict = {
    workType: "poster",
    items: [{ criterion: "One central figure", pass: true, note: "Present." }],
    passedAll: true,
    summary: "Looks good.",
  };

  it("parses a clean JSON object", () => {
    expect(parseVerdict(JSON.stringify(good))).toMatchObject({ workType: "poster", passedAll: true });
  });

  it("recovers JSON from a fenced code block", () => {
    expect(parseVerdict("Here you go:\n```json\n" + JSON.stringify(good) + "\n```")).toMatchObject({
      workType: "poster",
    });
  });

  it("recovers JSON wrapped in prose", () => {
    expect(parseVerdict("Sure! " + JSON.stringify(good) + " Hope that helps.")).toMatchObject({
      workType: "poster",
    });
  });

  it("recomputes passedAll from items (ignores a wrong model value)", () => {
    const lying = {
      ...good,
      items: [{ criterion: "x", pass: false, note: "missing" }],
      passedAll: true, // model claims all passed, but an item failed
    };
    expect(parseVerdict(JSON.stringify(lying))?.passedAll).toBe(false);
  });

  it("returns undefined on unparseable or wrong-shaped input", () => {
    expect(parseVerdict("not json at all")).toBeUndefined();
    expect(parseVerdict('{"workType":"x"}')).toBeUndefined(); // missing items/summary
  });

  it("treats an empty items array as a parse failure", () => {
    expect(parseVerdict('{"workType":"x","items":[],"passedAll":true,"summary":"ok"}')).toBeUndefined();
  });

  it("handles braces inside note strings (string-aware slicer)", () => {
    const tricky: Verdict = {
      workType: "poster",
      items: [{ criterion: "x", pass: false, note: "you wrote a stray } brace here" }],
      passedAll: false,
      summary: "Fix the {brace} issue.",
    };
    const out = parseVerdict("Reply: " + JSON.stringify(tricky) + " done");
    expect(out?.items[0]!.note).toContain("stray } brace");
    expect(out?.summary).toContain("{brace}");
  });
});

const config = {
  reviewGate: { enabled: true, workTypes: ["poster"], maxFileSizeMb: 15, maxFiles: 10, escalation: "Send it to Dr. Lee." },
} as LabBotConfig;

describe("formatVerdict", () => {
  it("renders a pass with the escalation message", () => {
    const v: Verdict = {
      workType: "poster",
      items: [{ criterion: "One central figure", pass: true, note: "Nice figure." }],
      passedAll: true,
      summary: "Strong poster.",
    };
    const out = formatVerdict(v, config);
    expect(out).toContain("✅ One central figure");
    expect(out).toContain("Strong poster.");
    expect(out).toContain("Send it to Dr. Lee.");
  });

  it("renders a fail with the count of items to fix and no escalation", () => {
    const v: Verdict = {
      workType: "poster",
      items: [
        { criterion: "One central figure", pass: false, note: "Too many figures." },
        { criterion: "Readable title", pass: true, note: "Good." },
      ],
      passedAll: false,
      summary: "Almost there.",
    };
    const out = formatVerdict(v, config);
    expect(out).toContain("❌ One central figure");
    expect(out).toContain("1 item to address");
    expect(out).not.toContain("Send it to Dr. Lee.");
  });
});

const kb: KnowledgeBase = {
  labName: "Test Lab",
  manual: "manual",
  guidelines: "guidelines",
  reviewCriteria: CRITERIA,
  links: [],
  extraDocs: [],
};

function provider(reply: string, vision = true): Provider {
  return { name: "fake", supportsVision: () => vision, generate: vi.fn(async () => reply) };
}

function msg(text: string, rawFiles?: IncomingMessage["rawFiles"]): IncomingMessage {
  return { text, rawFiles, sessionId: "s", platform: "test" };
}

describe("handleReview", () => {
  const verdict: Verdict = {
    workType: "poster",
    items: [{ criterion: "One central figure", pass: true, note: "ok" }],
    passedAll: true,
    summary: "Good.",
  };

  it("scores a pasted submission and formats the verdict", async () => {
    const p = provider(JSON.stringify(verdict));
    const out = await handleReview({ message: msg("review: my poster ..."), workType: "poster", provider: p, kb, config });
    expect(out).toContain("Review of your poster");
    expect(out).toContain("Send it to Dr. Lee.");
    const call = (p.generate as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(call.tier).toBe("reasoning");
    expect(call.jsonSchema).toBeDefined();
    expect(call.system).toContain("One central figure");
  });

  it("asks for the work type when it can't be determined", async () => {
    const out = await handleReview({ message: msg("review this"), workType: undefined, provider: provider("{}"), kb, config });
    expect(out).toMatch(/couldn't tell which kind of work/);
    expect(out).toContain("poster");
  });

  it("reports when no review criteria are configured", async () => {
    const out = await handleReview({
      message: msg("review: x"),
      workType: "poster",
      provider: provider("{}"),
      kb: { ...kb, reviewCriteria: undefined },
      config,
    });
    expect(out).toMatch(/Review isn't set up/);
  });

  it("surfaces an extraction error as a friendly message", async () => {
    const out = await handleReview({
      message: msg("review my poster", [{ filename: "x.zip", bytes: Buffer.from("x") }]),
      workType: "poster",
      provider: provider(JSON.stringify(verdict)),
      kb,
      config,
    });
    expect(out).toMatch(/can't read/);
  });

  it("refuses an image-only submission when the model has no vision", async () => {
    const out = await handleReview({
      message: msg("", [{ filename: "poster.png", bytes: Buffer.from("img") }]),
      workType: "poster",
      provider: provider(JSON.stringify(verdict), false),
      kb,
      config,
    });
    expect(out).toMatch(/can't read images/);
  });

  it("falls back gracefully when the model returns unparseable output", async () => {
    const out = await handleReview({ message: msg("review: my poster"), workType: "poster", provider: provider("garbage"), kb, config });
    expect(out).toMatch(/trouble producing a structured review/);
  });

  it("retries once and recovers when the first response is malformed", async () => {
    // First call: garbage. Second call: valid JSON. Should produce a verdict.
    const gen = vi
      .fn<(req: unknown) => Promise<string>>()
      .mockResolvedValueOnce("not json")
      .mockResolvedValueOnce(JSON.stringify(verdict));
    const flaky: Provider = { name: "fake", supportsVision: () => true, generate: gen };
    const out = await handleReview({ message: msg("review: my poster"), workType: "poster", provider: flaky, kb, config });
    expect(out).toContain("Review of your poster");
    expect(gen).toHaveBeenCalledTimes(2);
  });
});

import { describe, it, expect } from "vitest";
import { route, type RouteOptions } from "../src/router.js";

const opts: RouteOptions = {
  workTypes: ["presentation", "poster", "manuscript"],
  reviewEnabled: true,
};

describe("route — manual lookups (cheap, simple tier)", () => {
  // Ported from the original bot's router-test.js: these stay on the cheap model.
  const manualCases = [
    "What are the lab meeting times?",
    "How do I join the Discord server?",
    "What is the Wi-Fi password?",
    "How do I get reimbursed?",
    "How do I book a room?",
    "Where do I print?",
  ];
  for (const msg of manualCases) {
    it(`"${msg}" → manual/simple`, () => {
      const r = route(msg, opts);
      expect(r.mode).toBe("manual");
      expect(r.tier).toBe("simple");
    });
  }

  it("empty message → manual/simple", () => {
    expect(route("", opts)).toMatchObject({ mode: "manual", tier: "simple" });
  });
});

describe("route — guidance (reasoning tier)", () => {
  // Ported guidance cases — these need the stronger model.
  const guidanceCases = [
    "How do I get started on my first presentation?",
    "What should go on my poster?",
    "How should I present my figures?",
    "How do I structure a manuscript for the lab?",
    "Help me with my abstract",
    "Tips for my talk narrative?",
    "How do I write the introduction?",
  ];
  for (const msg of guidanceCases) {
    it(`"${msg}" → guidance/reasoning`, () => {
      const r = route(msg, opts);
      expect(r.mode).toBe("guidance");
      expect(r.tier).toBe("reasoning");
    });
  }
});

describe("route — review gate", () => {
  it("a `review:` prefix forces review mode", () => {
    const r = route("review: here is my poster abstract ...", opts);
    expect(r.mode).toBe("review");
    expect(r.tier).toBe("reasoning");
    expect(r.workType).toBe("poster");
  });

  it("review phrasing triggers review mode", () => {
    expect(route("Can you review my draft introduction?", opts).mode).toBe("review");
    expect(route("check my manuscript please", opts).mode).toBe("review");
  });

  it("detects the work type from synonyms", () => {
    expect(route("review: my slides", opts).workType).toBe("presentation");
    expect(route("review: my paper", opts).workType).toBe("manuscript");
  });

  it("an attachment with a named work type routes to review", () => {
    const r = route("here's my poster", { ...opts, hasAttachment: true });
    expect(r.mode).toBe("review");
    expect(r.workType).toBe("poster");
  });

  it("an attachment with no text routes to review", () => {
    const r = route("", { ...opts, hasAttachment: true });
    expect(r.mode).toBe("review");
  });

  it("does NOT route to review when the gate is disabled", () => {
    const r = route("Can you review my draft?", { ...opts, reviewEnabled: false });
    expect(r.mode).not.toBe("review");
  });

  it("when the gate is disabled, a review request still gets the reasoning tier (not cheap manual)", () => {
    const r = route("review this for me", { ...opts, reviewEnabled: false });
    expect(r.mode).toBe("guidance");
    expect(r.tier).toBe("reasoning");
  });

  it("any attachment routes to review when the gate is on (even with unrelated text)", () => {
    const r = route("thoughts?", { ...opts, hasAttachment: true });
    expect(r.mode).toBe("review");
  });

  it("forceReview override wins", () => {
    const r = route("just a question", { ...opts, forceReview: true });
    expect(r.mode).toBe("review");
  });
});

describe("route — config-extensible guidance keywords", () => {
  it("routes a lab-specific term to guidance/reasoning", () => {
    const r = route("how do I prepare my thesis defense?", {
      ...opts,
      extraGuidanceKeywords: ["thesis", "defense"],
    });
    expect(r.mode).toBe("guidance");
    expect(r.tier).toBe("reasoning");
  });

  it("treats a non-keyword question as a manual lookup", () => {
    const r = route("how do I prepare my thesis defense?", opts);
    expect(r.mode).toBe("manual");
  });
});

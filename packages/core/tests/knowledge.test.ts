import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadKnowledge, assembleKnowledge } from "../src/knowledge.js";
import { ConfigError, type LabBotConfig } from "../src/config.js";

/** Build a config pointing at fixtures in `dir`. */
function fixtureConfig(dir: string, overrides: Partial<LabBotConfig["knowledge"]> = {}): LabBotConfig {
  return {
    labName: "Fixture Lab",
    provider: "anthropic",
    models: { simple: "", reasoning: "" },
    platforms: { discord: false, slack: false, web: true },
    knowledge: {
      manual: "manual.md",
      guidelines: "guidelines.md",
      reviewCriteria: "criteria.md",
      links: "links.jsonc",
      extraDocs: [],
      ...overrides,
    },
    reviewGate: { enabled: true, workTypes: ["poster"], maxFileSizeMb: 15, maxFiles: 10, escalation: "x" },
    web: { port: 8787, corsOrigins: ["*"] },
    resolvedModels: { simple: "s", reasoning: "r" },
    rootDir: dir,
    warnings: [],
    secrets: {},
  } as LabBotConfig;
}

describe("knowledge", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "labbot-kb-"));
    writeFileSync(join(dir, "manual.md"), "# Manual\nMeetings are Mondays.");
    writeFileSync(join(dir, "guidelines.md"), "# Guidelines\nLess is more.");
    writeFileSync(join(dir, "criteria.md"), "## poster\n- [ ] Has a title");
    writeFileSync(
      join(dir, "links.jsonc"),
      '{ "links": [ { "label": "Drive", "url": "https://x", "description": "files" } ] }',
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("loads all knowledge files", () => {
    const kb = loadKnowledge(fixtureConfig(dir));
    expect(kb.manual).toContain("Meetings are Mondays");
    expect(kb.guidelines).toContain("Less is more");
    expect(kb.reviewCriteria).toContain("Has a title");
    expect(kb.links).toEqual([{ label: "Drive", url: "https://x", description: "files" }]);
  });

  it("drops links with unsafe URLs and non-string descriptions", () => {
    writeFileSync(
      join(dir, "badlinks.jsonc"),
      JSON.stringify({
        links: [
          { label: "ok", url: "https://good", description: { not: "a string" } },
          { label: "evil", url: "javascript:alert(1)", description: "x" },
          { label: "mail", url: "mailto:pi@lab.edu" },
        ],
      }),
    );
    const kb = loadKnowledge(fixtureConfig(dir, { links: "badlinks.jsonc" }));
    expect(kb.links).toEqual([
      { label: "ok", url: "https://good", description: undefined },
      { label: "mail", url: "mailto:pi@lab.edu", description: undefined },
    ]);
  });

  it("treats optional files as absent when not configured", () => {
    const kb = loadKnowledge(
      fixtureConfig(dir, { guidelines: undefined, reviewCriteria: undefined, links: undefined }),
    );
    expect(kb.guidelines).toBeUndefined();
    expect(kb.reviewCriteria).toBeUndefined();
    expect(kb.links).toEqual([]);
  });

  it("loads extra docs with their filenames", () => {
    writeFileSync(join(dir, "policy.md"), "Be kind.");
    const kb = loadKnowledge(fixtureConfig(dir, { extraDocs: ["policy.md"] }));
    expect(kb.extraDocs).toEqual([{ name: "policy.md", text: "Be kind." }]);
  });

  it("throws a friendly ConfigError when the manual file is missing", () => {
    expect(() => loadKnowledge(fixtureConfig(dir, { manual: "nope.md" }))).toThrowError(ConfigError);
    expect(() => loadKnowledge(fixtureConfig(dir, { manual: "nope.md" }))).toThrowError(/knowledge\.manual/);
  });

  it("throws a friendly ConfigError when an optional file is set but missing", () => {
    expect(() => loadKnowledge(fixtureConfig(dir, { reviewCriteria: "missing.md" }))).toThrowError(
      /knowledge\.reviewCriteria/,
    );
  });

  describe("assembleKnowledge", () => {
    it("manual mode includes the manual and links, not the criteria", () => {
      const kb = loadKnowledge(fixtureConfig(dir));
      const out = assembleKnowledge(kb, "manual");
      expect(out).toContain("LAB MANUAL");
      expect(out).toContain("USEFUL LINKS");
      expect(out).not.toContain("REVIEW CRITERIA");
    });

    it("guidance mode includes manual + guidelines", () => {
      const kb = loadKnowledge(fixtureConfig(dir));
      const out = assembleKnowledge(kb, "guidance");
      expect(out).toContain("WORK GUIDELINES");
      expect(out).toContain("LAB MANUAL");
    });

    it("review mode includes the criteria and guidelines, not the manual", () => {
      const kb = loadKnowledge(fixtureConfig(dir));
      const out = assembleKnowledge(kb, "review");
      expect(out).toContain("REVIEW CRITERIA");
      expect(out).toContain("WORK GUIDELINES");
      expect(out).not.toContain("LAB MANUAL");
    });

    it("appends extra docs in every mode", () => {
      writeFileSync(join(dir, "safety.md"), "Wear goggles.");
      const kb = loadKnowledge(fixtureConfig(dir, { extraDocs: ["safety.md"] }));
      expect(assembleKnowledge(kb, "manual")).toContain("ADDITIONAL: safety.md");
      expect(assembleKnowledge(kb, "review")).toContain("Wear goggles.");
    });
  });
});

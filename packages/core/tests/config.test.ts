import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadConfig, ConfigError, DEFAULT_MODELS } from "../src/config.js";

/** Minimal valid config used across tests; override per case as needed. */
function configText(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    labName: "Test Lab",
    provider: "anthropic",
    platforms: { discord: false, slack: false, web: true },
    knowledge: { manual: "knowledge/lab-manual.md" },
    ...overrides,
  });
}

describe("loadConfig", () => {
  let dir: string;
  const write = (text: string): string => {
    const p = join(dir, "labbot.config.jsonc");
    writeFileSync(p, text);
    return p;
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "labbot-config-"));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("loads a minimal valid config and resolves model defaults", () => {
    const cfg = loadConfig({ configPath: write(configText()), env: { ANTHROPIC_API_KEY: "k" } });
    expect(cfg.provider).toBe("anthropic");
    expect(cfg.resolvedModels).toEqual(DEFAULT_MODELS.anthropic);
    expect(cfg.platforms.web).toBe(true);
  });

  it("respects explicit model overrides over defaults", () => {
    const cfg = loadConfig({
      configPath: write(configText({ models: { simple: "tiny", reasoning: "big" } })),
      env: { ANTHROPIC_API_KEY: "k" },
    });
    expect(cfg.resolvedModels).toEqual({ simple: "tiny", reasoning: "big" });
  });

  it("throws ConfigError when the active provider's key is missing", () => {
    expect(() => loadConfig({ configPath: write(configText()), env: {} })).toThrowError(ConfigError);
  });

  it("does not require a key for ollama (local installs need none)", () => {
    const cfg = loadConfig({
      configPath: write(configText({ provider: "ollama" })),
      env: {},
    });
    expect(cfg.provider).toBe("ollama");
    expect(cfg.resolvedModels).toEqual(DEFAULT_MODELS.ollama);
  });

  it("requires Discord token only when Discord is enabled", () => {
    const enabled = configText({ platforms: { discord: true, slack: false, web: false } });
    expect(() => loadConfig({ configPath: write(enabled), env: { ANTHROPIC_API_KEY: "k" } })).toThrowError(
      /DISCORD_BOT_TOKEN/,
    );
    const cfg = loadConfig({
      configPath: write(enabled),
      env: { ANTHROPIC_API_KEY: "k", DISCORD_BOT_TOKEN: "t" },
    });
    expect(cfg.platforms.discord).toBe(true);
  });

  it("requires BOTH Slack tokens when Slack is enabled", () => {
    const enabled = configText({ platforms: { discord: false, slack: true, web: false } });
    expect(() =>
      loadConfig({ configPath: write(enabled), env: { ANTHROPIC_API_KEY: "k", SLACK_BOT_TOKEN: "b" } }),
    ).toThrowError(/SLACK_BOT_TOKEN and SLACK_APP_TOKEN/);
  });

  it("throws ConfigError on a missing config file", () => {
    expect(() => loadConfig({ configPath: join(dir, "nope.jsonc"), env: {} })).toThrowError(/Could not find/);
  });

  it("throws ConfigError on invalid values (bad provider)", () => {
    expect(() =>
      loadConfig({ configPath: write(configText({ provider: "gemini" })), env: {} }),
    ).toThrowError(ConfigError);
  });

  it("warns when no platforms are enabled", () => {
    const cfg = loadConfig({
      configPath: write(configText({ platforms: { discord: false, slack: false, web: false } })),
      env: { ANTHROPIC_API_KEY: "k" },
    });
    expect(cfg.warnings.join(" ")).toMatch(/No platforms/);
  });

  it("warns when web CORS is wide open", () => {
    const cfg = loadConfig({
      configPath: write(configText({ web: { corsOrigins: ["*"] } })),
      env: { ANTHROPIC_API_KEY: "k" },
    });
    expect(cfg.warnings.join(" ")).toMatch(/CORS is open/);
  });

  it("does not leak secrets through JSON.stringify", () => {
    const cfg = loadConfig({ configPath: write(configText()), env: { ANTHROPIC_API_KEY: "super-secret" } });
    // Access still works...
    expect(cfg.secrets.anthropicApiKey).toBe("super-secret");
    // ...but serializing the config object must not expose the key.
    expect(JSON.stringify(cfg)).not.toContain("super-secret");
  });

  it("reports the line number on a JSONC syntax error", () => {
    const broken = '{\n  "labName": "X"\n  "provider": "anthropic"\n}'; // missing comma on line 2
    expect(() => loadConfig({ configPath: write(broken), env: {} })).toThrowError(/line \d+/);
  });
});

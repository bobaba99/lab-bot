import { describe, it, expect } from "vitest";
import type { LabBotConfig } from "@labbot/core";
import { createProvider, AnthropicProvider, OpenAIProvider, OllamaProvider } from "../src/index.js";

/** Build a minimal config object good enough for the provider factory. */
function fakeConfig(overrides: Partial<LabBotConfig> = {}): LabBotConfig {
  const base = {
    labName: "Test",
    provider: "anthropic",
    models: { simple: "", reasoning: "" },
    platforms: { discord: false, slack: false, web: true },
    knowledge: { manual: "knowledge/lab-manual.md", extraDocs: [] },
    reviewGate: { enabled: true, workTypes: [], maxFileSizeMb: 15, maxFiles: 10, escalation: "x" },
    web: { port: 8787, corsOrigins: ["*"] },
    resolvedModels: { simple: "s", reasoning: "r" },
    rootDir: "/tmp",
    warnings: [],
    secrets: {},
    ...overrides,
  } as LabBotConfig;
  return base;
}

describe("createProvider", () => {
  it("creates an Anthropic provider when provider=anthropic", () => {
    const p = createProvider(fakeConfig({ provider: "anthropic", secrets: { anthropicApiKey: "k" } }));
    expect(p).toBeInstanceOf(AnthropicProvider);
    expect(p.name).toBe("anthropic");
    expect(p.supportsVision("reasoning")).toBe(true);
  });

  it("creates an OpenAI provider when provider=openai", () => {
    const p = createProvider(fakeConfig({ provider: "openai", secrets: { openaiApiKey: "k" } }));
    expect(p).toBeInstanceOf(OpenAIProvider);
    expect(p.name).toBe("openai");
    expect(p.supportsVision("simple")).toBe(true);
  });

  it("creates an Ollama provider when provider=ollama (no key required)", () => {
    const p = createProvider(fakeConfig({ provider: "ollama", secrets: {} }));
    expect(p).toBeInstanceOf(OllamaProvider);
    expect(p.name).toBe("ollama");
    // Ollama vision is model-dependent; conservatively false.
    expect(p.supportsVision("reasoning")).toBe(false);
  });

  it("throws when the Anthropic key is missing", () => {
    expect(() => createProvider(fakeConfig({ provider: "anthropic", secrets: {} }))).toThrowError(
      /ANTHROPIC_API_KEY/,
    );
  });

  it("throws when the OpenAI key is missing", () => {
    expect(() => createProvider(fakeConfig({ provider: "openai", secrets: {} }))).toThrowError(
      /OPENAI_API_KEY/,
    );
  });
});

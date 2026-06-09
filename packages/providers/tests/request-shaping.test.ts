import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ChatRequest } from "@labbot/core";

/**
 * These tests verify each provider shapes its API request correctly (tier→model,
 * KB in system, adaptive thinking, structured output, image blocks) by mocking
 * the underlying SDK clients — no network, no keys.
 */

// --- Mock the Anthropic SDK ---
const anthropicCreate = vi.fn(async () => ({ content: [{ type: "text", text: "claude-reply" }] }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: anthropicCreate };
  },
}));

// --- Mock the OpenAI SDK (used by both OpenAI and Ollama providers) ---
const openaiCreate = vi.fn(async () => ({ choices: [{ message: { content: "openai-reply" } }] }));
const openaiCtor = vi.fn();
vi.mock("openai", () => ({
  default: class {
    constructor(opts: unknown) {
      openaiCtor(opts);
    }
    chat = { completions: { create: openaiCreate } };
  },
}));

// Import AFTER mocks are registered.
const { AnthropicProvider } = await import("../src/anthropic.js");
const { OpenAIProvider } = await import("../src/openai.js");
const { OllamaProvider } = await import("../src/ollama.js");

const models = { simple: "small-model", reasoning: "big-model" };
const baseReq: ChatRequest = { system: "KNOWLEDGE BASE", userMessage: "hello", tier: "simple" };

beforeEach(() => {
  anthropicCreate.mockClear();
  openaiCreate.mockClear();
  openaiCtor.mockClear();
});

describe("AnthropicProvider", () => {
  it("puts the KB in a cache-controlled system block and uses the simple model", async () => {
    const p = new AnthropicProvider({ apiKey: "k", models });
    const out = await p.generate(baseReq);
    expect(out).toBe("claude-reply");
    const arg = anthropicCreate.mock.calls[0]![0];
    expect(arg.model).toBe("small-model");
    expect(arg.system[0]).toMatchObject({ type: "text", text: "KNOWLEDGE BASE", cache_control: { type: "ephemeral" } });
    expect(arg.thinking).toBeUndefined(); // simple tier: no thinking
  });

  it("enables adaptive thinking + high effort on the reasoning tier", async () => {
    const p = new AnthropicProvider({ apiKey: "k", models });
    await p.generate({ ...baseReq, tier: "reasoning" });
    const arg = anthropicCreate.mock.calls[0]![0];
    expect(arg.model).toBe("big-model");
    expect(arg.thinking).toEqual({ type: "adaptive" });
    expect(arg.output_config.effort).toBe("high");
  });

  it("requests structured JSON output when a schema is provided", async () => {
    const p = new AnthropicProvider({ apiKey: "k", models });
    const schema = { type: "object" as const, properties: { x: { type: "string" } } };
    await p.generate({ ...baseReq, jsonSchema: schema });
    const arg = anthropicCreate.mock.calls[0]![0];
    expect(arg.output_config.format).toEqual({ type: "json_schema", schema });
  });

  it("attaches images as native vision blocks", async () => {
    const p = new AnthropicProvider({ apiKey: "k", models });
    await p.generate({
      ...baseReq,
      attachments: [{ kind: "image", filename: "a.png", mediaType: "image/png", data: "BASE64" }],
    });
    const arg = anthropicCreate.mock.calls[0]![0];
    const imageBlock = arg.messages[0].content.find((b: { type: string }) => b.type === "image");
    expect(imageBlock.source).toMatchObject({ type: "base64", media_type: "image/png", data: "BASE64" });
  });

  it("throws on an unsupported image type", async () => {
    const p = new AnthropicProvider({ apiKey: "k", models });
    await expect(
      p.generate({
        ...baseReq,
        attachments: [{ kind: "image", filename: "a.heic", mediaType: "image/heic", data: "B" }],
      }),
    ).rejects.toThrow(/Unsupported image type/);
  });

  it("throws when Claude refuses", async () => {
    anthropicCreate.mockResolvedValueOnce({ stop_reason: "refusal", content: [] });
    const p = new AnthropicProvider({ apiKey: "k", models });
    await expect(p.generate(baseReq)).rejects.toThrow(/declined/);
  });
});

describe("OpenAIProvider", () => {
  it("sends KB as the system message and uses the right model per tier", async () => {
    const p = new OpenAIProvider({ apiKey: "k", models });
    const out = await p.generate({ ...baseReq, tier: "reasoning" });
    expect(out).toBe("openai-reply");
    const arg = openaiCreate.mock.calls[0]![0];
    expect(arg.model).toBe("big-model");
    expect(arg.messages[0]).toEqual({ role: "system", content: "KNOWLEDGE BASE" });
    expect(arg.messages[1].content).toBe("hello"); // plain string when no images
  });

  it("uses json_schema response_format when a schema is provided", async () => {
    const p = new OpenAIProvider({ apiKey: "k", models });
    await p.generate({ ...baseReq, jsonSchema: { type: "object", properties: {} } });
    const arg = openaiCreate.mock.calls[0]![0];
    expect(arg.response_format.type).toBe("json_schema");
    expect(arg.response_format.json_schema.strict).toBe(true);
  });

  it("uses content parts with a data URI when an image is attached", async () => {
    const p = new OpenAIProvider({ apiKey: "k", models });
    await p.generate({
      ...baseReq,
      attachments: [{ kind: "image", filename: "a.jpg", mediaType: "image/jpeg", data: "B64" }],
    });
    const arg = openaiCreate.mock.calls[0]![0];
    const part = arg.messages[1].content.find((c: { type: string }) => c.type === "image_url");
    expect(part.image_url.url).toBe("data:image/jpeg;base64,B64");
  });

  it("throws when OpenAI refuses", async () => {
    openaiCreate.mockResolvedValueOnce({ choices: [{ message: { refusal: "no", content: null } }] });
    const p = new OpenAIProvider({ apiKey: "k", models });
    await expect(p.generate(baseReq)).rejects.toThrow(/declined/);
  });

  it("throws when a structured response is truncated (finish_reason=length)", async () => {
    openaiCreate.mockResolvedValueOnce({ choices: [{ message: { content: "" }, finish_reason: "length" }] });
    const p = new OpenAIProvider({ apiKey: "k", models });
    await expect(p.generate({ ...baseReq, jsonSchema: { type: "object", properties: {} } })).rejects.toThrow(
      /no usable output/,
    );
  });
});

describe("OllamaProvider", () => {
  it("defaults to the local base URL when no key is set", async () => {
    const p = new OllamaProvider({ models });
    await p.generate(baseReq);
    expect(openaiCtor).toHaveBeenCalledWith(expect.objectContaining({ baseURL: "http://localhost:11434/v1" }));
  });

  it("uses the cloud base URL when a key is set", async () => {
    const p = new OllamaProvider({ apiKey: "key", models });
    await p.generate(baseReq);
    expect(openaiCtor).toHaveBeenCalledWith(
      expect.objectContaining({ baseURL: "https://ollama.com/v1", apiKey: "key" }),
    );
  });

  it("requests json_object mode (not strict json_schema) for the review gate", async () => {
    const p = new OllamaProvider({ models });
    await p.generate({ ...baseReq, jsonSchema: { type: "object", properties: {} } });
    const arg = openaiCreate.mock.calls[0]![0];
    expect(arg.response_format).toEqual({ type: "json_object" });
  });
});

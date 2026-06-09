import { describe, it, expect, vi } from "vitest";
import { createResponder } from "../src/responder.js";
import type { KnowledgeBase } from "../src/knowledge.js";
import type { LabBotConfig } from "../src/config.js";
import type { IncomingMessage, Provider } from "../src/types.js";

const kb: KnowledgeBase = {
  labName: "Test Lab",
  manual: "Meetings are Mondays.",
  guidelines: "Less is more.",
  reviewCriteria: "## poster\n- [ ] Has a title",
  links: [],
  extraDocs: [],
};

const config = {
  reviewGate: { enabled: true, workTypes: ["poster"], maxFileSizeMb: 15, maxFiles: 10, escalation: "send it on" },
} as LabBotConfig;

function fakeProvider(reply = "provider-reply"): Provider {
  return {
    name: "fake",
    supportsVision: () => true,
    generate: vi.fn(async () => reply),
  };
}

function msg(text: string, rawFiles?: IncomingMessage["rawFiles"]): IncomingMessage {
  return { text, rawFiles, sessionId: "s1", platform: "test" };
}

describe("createResponder", () => {
  it("answers a manual question via the provider on the simple tier", async () => {
    const provider = fakeProvider("Mondays at 10.");
    const respond = createResponder({ provider, kb, config, handleReview: vi.fn() });
    const out = await respond(msg("What time is lab meeting?"));
    expect(out.text).toBe("Mondays at 10.");
    const call = (provider.generate as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(call.tier).toBe("simple");
    expect(call.system).toContain("LAB MANUAL");
  });

  it("routes guidance questions to the reasoning tier", async () => {
    const provider = fakeProvider();
    const respond = createResponder({ provider, kb, config, handleReview: vi.fn() });
    await respond(msg("How do I structure my poster?"));
    const call = (provider.generate as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(call.tier).toBe("reasoning");
    expect(call.system).toContain("WORK GUIDELINES");
  });

  it("delegates review messages to the review handler with the detected work type", async () => {
    const provider = fakeProvider();
    const handleReview = vi.fn(async () => "VERDICT");
    const respond = createResponder({ provider, kb, config, handleReview });
    const out = await respond(msg("review: my poster draft"));
    expect(out.text).toBe("VERDICT");
    expect(handleReview).toHaveBeenCalledWith(expect.objectContaining({ workType: "poster" }));
    expect(provider.generate).not.toHaveBeenCalled(); // review path skips the direct call
  });

  it("delegates to the review handler when a file is attached", async () => {
    const handleReview = vi.fn(async () => "VERDICT");
    const respond = createResponder({ provider: fakeProvider(), kb, config, handleReview });
    await respond(msg("", [{ filename: "poster.pdf", bytes: Buffer.from("x") }]));
    expect(handleReview).toHaveBeenCalled();
  });

  it("forwards an image attachment to the provider on a guidance question", async () => {
    const provider = fakeProvider();
    // Disable the review gate so an attachment + guidance text stays in guidance.
    const guidanceConfig = { reviewGate: { ...config.reviewGate, enabled: false } } as LabBotConfig;
    const respond = createResponder({ provider, kb, config: guidanceConfig, handleReview: vi.fn() });
    await respond(msg("How is this figure?", [{ filename: "fig.png", bytes: Buffer.from("img") }]));
    const call = (provider.generate as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(call.attachments).toHaveLength(1);
    expect(call.attachments[0]).toMatchObject({ kind: "image", mediaType: "image/png" });
  });

  it("folds an attached document's text into the prompt on a guidance question", async () => {
    const provider = fakeProvider();
    const guidanceConfig = { reviewGate: { ...config.reviewGate, enabled: false } } as LabBotConfig;
    const respond = createResponder({ provider, kb, config: guidanceConfig, handleReview: vi.fn() });
    await respond(msg("Any tips on my abstract?", [{ filename: "abstract.md", bytes: Buffer.from("My abstract text.") }]));
    const call = (provider.generate as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(call.userMessage).toContain("My abstract text.");
    expect(call.userMessage).toContain("abstract.md");
  });

  it("drops images and warns when a non-vision model gets one on a guidance question", async () => {
    const provider: Provider = { name: "fake", supportsVision: () => false, generate: vi.fn(async () => "ans") };
    const guidanceConfig = { reviewGate: { ...config.reviewGate, enabled: false } } as LabBotConfig;
    const respond = createResponder({ provider, kb, config: guidanceConfig, handleReview: vi.fn() });
    const out = await respond(msg("How's this figure?", [{ filename: "fig.png", bytes: Buffer.from("img") }]));
    const call = (provider.generate as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(call.attachments).toHaveLength(0); // image dropped, not sent blind
    expect(out.text).toMatch(/can't read images/);
  });

  it("returns a prompt when the message is empty and has no files", async () => {
    const respond = createResponder({ provider: fakeProvider(), kb, config, handleReview: vi.fn() });
    const out = await respond(msg("   "));
    expect(out.text).toMatch(/Send me a question/);
  });

  it("returns a friendly error (does not throw) when the provider fails", async () => {
    const provider: Provider = {
      name: "fake",
      supportsVision: () => true,
      generate: vi.fn(async () => {
        throw new Error("API down");
      }),
    };
    const respond = createResponder({ provider, kb, config, handleReview: vi.fn() });
    const out = await respond(msg("What time is lab meeting?"));
    expect(out.text).toMatch(/ran into a problem/);
  });
});

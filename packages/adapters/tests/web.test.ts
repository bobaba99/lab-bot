import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { WebAdapter } from "../src/web.js";
import type { IncomingMessage, MessageHandler } from "@labbot/core";

/**
 * End-to-end test of the web adapter: start the Express server on a fixed high
 * port and exercise /chat (JSON + multipart) and /health with a fake handler.
 */

const PORT = 8799;
const base = `http://localhost:${PORT}`;
const received: IncomingMessage[] = [];

const handler: MessageHandler = vi.fn(async (m: IncomingMessage) => {
  received.push(m);
  return { text: `echo:${m.text}|files:${m.rawFiles?.length ?? 0}` };
});

let adapter: WebAdapter;

beforeAll(async () => {
  adapter = new WebAdapter({ port: PORT, corsOrigins: ["*"], maxFileSizeMb: 5, maxFiles: 3 });
  await adapter.start(handler);
});

afterAll(async () => {
  await adapter.stop();
});

describe("WebAdapter", () => {
  it("responds to /health", async () => {
    const res = await fetch(`${base}/health`);
    expect(res.ok).toBe(true);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("handles a JSON chat request", async () => {
    const res = await fetch(`${base}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "hello bot", sessionId: "u1" }),
    });
    expect(res.ok).toBe(true);
    expect(await res.json()).toEqual({ reply: "echo:hello bot|files:0" });
  });

  it("handles a multipart chat request with a file", async () => {
    const fd = new FormData();
    fd.append("message", "review my work");
    fd.append("files", new Blob(["file contents"], { type: "text/plain" }), "work.md");
    const res = await fetch(`${base}/chat`, { method: "POST", body: fd });
    expect(res.ok).toBe(true);
    expect((await res.json()).reply).toBe("echo:review my work|files:1");
  });

  it("rejects an empty request with 400", async () => {
    const res = await fetch(`${base}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "" }),
    });
    expect(res.status).toBe(400);
  });

  it("defaults sessionId to web-anon and tags the platform", async () => {
    received.length = 0;
    await fetch(`${base}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "hi" }),
    });
    expect(received.at(-1)?.sessionId).toBe("web-anon");
    expect(received.at(-1)?.platform).toBe("web");
  });
});

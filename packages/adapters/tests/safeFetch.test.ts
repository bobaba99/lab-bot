import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { safeDownload } from "../src/safeFetch.js";

/**
 * Tests for the SSRF guard. We stub global fetch and assert it's only called
 * for allowlisted HTTPS hosts, and always with redirect: "error".
 */

const fetchMock = vi.fn(async (_input: URL, _init?: RequestInit) => new Response("bytes", { status: 200 }));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("safeDownload", () => {
  it("downloads from an allowlisted host over https", async () => {
    const out = await safeDownload("https://cdn.discordapp.com/a/b.png", ["discordapp.com"]);
    expect(out?.toString()).toBe("bytes");
    expect(fetchMock).toHaveBeenCalledOnce();
    const opts = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(opts.redirect).toBe("error"); // never follow redirects (token-leak guard)
  });

  it("matches the apex host exactly, not just suffixes", async () => {
    const out = await safeDownload("https://slack.com/files/x", ["slack.com"]);
    expect(out?.toString()).toBe("bytes");
  });

  it("refuses a non-allowlisted host (no fetch)", async () => {
    const out = await safeDownload("https://evil.example.com/x", ["discordapp.com"]);
    expect(out).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a look-alike host that only contains the suffix", async () => {
    // "discordapp.com.evil.com" must NOT match "discordapp.com".
    const out = await safeDownload("https://discordapp.com.evil.com/x", ["discordapp.com"]);
    expect(out).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses non-https URLs (no fetch)", async () => {
    expect(await safeDownload("http://cdn.discordapp.com/x", ["discordapp.com"])).toBeUndefined();
    expect(await safeDownload("file:///etc/passwd", ["discordapp.com"])).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns undefined on a malformed URL", async () => {
    expect(await safeDownload("not a url", ["discordapp.com"])).toBeUndefined();
  });

  it("forwards auth headers only to allowlisted hosts", async () => {
    await safeDownload("https://files.slack.com/x", ["slack.com"], { Authorization: "Bearer xoxb" });
    const opts = fetchMock.mock.calls[0]![1] as RequestInit;
    expect((opts.headers as Record<string, string>).Authorization).toBe("Bearer xoxb");
  });

  it("returns undefined on a non-ok response", async () => {
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 404 }));
    expect(await safeDownload("https://cdn.discordapp.com/x", ["discordapp.com"])).toBeUndefined();
  });

  it("passes an abort signal to fetch so a hung host can't stall forever", async () => {
    await safeDownload("https://cdn.discordapp.com/a/b.png", ["discordapp.com"]);
    const opts = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(opts.signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects with a timeout error when the host never responds", async () => {
    // Simulate an unresponsive host the way real fetch behaves: the promise
    // settles only when its abort signal fires.
    fetchMock.mockImplementationOnce((_input, init) => {
      const signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason));
      });
    });
    await expect(
      safeDownload("https://cdn.discordapp.com/a/b.png", ["discordapp.com"], {}, 25),
    ).rejects.toHaveProperty("name", "TimeoutError");
  });
});

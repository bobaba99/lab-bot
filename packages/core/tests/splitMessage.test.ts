import { describe, it, expect } from "vitest";
import { splitMessage, DEFAULT_MAX_LENGTH } from "../src/splitMessage.js";

describe("splitMessage", () => {
  it("returns a single chunk when under the limit", () => {
    expect(splitMessage("hello world", 100)).toEqual(["hello world"]);
  });

  it("returns [\"\"] for empty input", () => {
    expect(splitMessage("", 100)).toEqual([""]);
  });

  it("never produces a chunk longer than maxLength", () => {
    const text = "word ".repeat(2000); // ~10k chars
    const chunks = splitMessage(text, 500);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(500);
  });

  it("prefers to break on newlines", () => {
    const text = `${"a".repeat(40)}\n${"b".repeat(40)}`;
    const chunks = splitMessage(text, 50);
    // First chunk should end at the newline boundary (40 a's), not mid-line.
    expect(chunks[0]).toBe("a".repeat(40));
    expect(chunks[1]).toBe("b".repeat(40));
  });

  it("falls back to a hard cut when there is no whitespace", () => {
    const text = "x".repeat(120);
    const chunks = splitMessage(text, 50);
    expect(chunks).toEqual(["x".repeat(50), "x".repeat(50), "x".repeat(20)]);
  });

  it("reassembles to the original (ignoring trimmed boundary whitespace)", () => {
    const text = "The quick brown fox jumps over the lazy dog. ".repeat(50);
    const chunks = splitMessage(text, 80);
    const rejoined = chunks.join(" ").replace(/\s+/g, " ").trim();
    expect(rejoined).toBe(text.replace(/\s+/g, " ").trim());
  });

  it("uses the Discord default when no length is given", () => {
    expect(DEFAULT_MAX_LENGTH).toBe(2000);
    const text = "y".repeat(2500);
    const chunks = splitMessage(text);
    expect(chunks[0]!.length).toBe(2000);
  });

  it("throws on a non-positive maxLength", () => {
    expect(() => splitMessage("x", 0)).toThrow();
  });

  it("does not bisect a surrogate pair on a hard cut", () => {
    // 🎉 is a surrogate pair (2 UTF-16 code units). Build a run with no spaces.
    const emoji = "🎉";
    const text = emoji.repeat(60); // 120 code units, no whitespace
    const chunks = splitMessage(text, 51); // odd limit would land mid-pair
    // No chunk should contain a lone surrogate (would round-trip to U+FFFD).
    for (const c of chunks) {
      expect(c).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/); // lone high
      expect(c).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/); // lone low
    }
    expect(chunks.join("")).toBe(text);
  });
});

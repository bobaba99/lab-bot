import { describe, it, expect, vi } from "vitest";
import { downloadAll } from "../src/downloads.js";

/**
 * Tests for the concurrent attachment-download helper shared by the Discord
 * and Slack adapters. It must run downloads in parallel (one hung CDN must not
 * delay the rest) while keeping the adapters' historical per-file semantics:
 * failures are reported and skipped, refusals (undefined) skipped silently.
 */

/** A promise with its resolve/reject handles exposed. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("downloadAll", () => {
  it("starts every download before any completes (parallel, not sequential)", async () => {
    const gates = [deferred<string>(), deferred<string>(), deferred<string>()];
    const started: number[] = [];

    const result = downloadAll(
      [0, 1, 2],
      (i) => {
        started.push(i);
        return gates[i]!.promise;
      },
      () => {},
    );

    // Nothing has resolved yet — sequential code would only have started #0.
    expect(started).toEqual([0, 1, 2]);

    gates[2]!.resolve("c");
    gates[0]!.resolve("a");
    gates[1]!.resolve("b");
    // Output keeps input order even though completion order was 2, 0, 1.
    expect(await result).toEqual(["a", "b", "c"]);
  });

  it("reports a failed download via onError and keeps the rest", async () => {
    const onError = vi.fn();
    const out = await downloadAll(
      ["good", "bad", "also-good"],
      async (name) => {
        if (name === "bad") throw new Error("boom");
        return `${name}-bytes`;
      },
      onError,
    );

    expect(out).toEqual(["good-bytes", "also-good-bytes"]);
    expect(onError).toHaveBeenCalledTimes(1);
    const [item, reason] = onError.mock.calls[0]!;
    expect(item).toBe("bad");
    expect((reason as Error).message).toBe("boom");
  });

  it("skips refused downloads (undefined) without reporting an error", async () => {
    const onError = vi.fn();
    const out = await downloadAll([1, 2], async (n) => (n === 1 ? undefined : "ok"), onError);
    expect(out).toEqual(["ok"]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("handles a mixed batch: only the failure reports, order is preserved", async () => {
    const onError = vi.fn();
    const out = await downloadAll(
      ["ok-1", "refused", "fails", "ok-2"],
      async (name) => {
        if (name === "fails") throw new Error("boom");
        if (name === "refused") return undefined;
        return `${name}-bytes`;
      },
      onError,
    );
    expect(out).toEqual(["ok-1-bytes", "ok-2-bytes"]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]![0]).toBe("fails");
  });

  it("returns an empty list for no items", async () => {
    expect(await downloadAll([], async () => "x", () => {})).toEqual([]);
  });
});

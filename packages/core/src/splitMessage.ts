/**
 * Split a long string into chunks that fit a platform's per-message character
 * limit, preferring to break on newlines, then spaces, then a hard cut.
 *
 * Ported and generalized from the original lab bot (which hard-coded Discord's
 * 2000-char limit); the limit is now a parameter so each adapter passes its own.
 */

/** Default chunk size if a caller doesn't specify one (Discord's limit). */
export const DEFAULT_MAX_LENGTH = 2000;

/**
 * @param text       The text to split.
 * @param maxLength  Maximum characters per chunk (default {@link DEFAULT_MAX_LENGTH}).
 * @returns          One or more chunks, each ≤ maxLength. Empty input → [""].
 */
export function splitMessage(text: string, maxLength: number = DEFAULT_MAX_LENGTH): string[] {
  if (maxLength <= 0) throw new Error("maxLength must be a positive number.");
  if (text.length === 0) return [""];
  if (text.length <= maxLength) return [text];

  const chunks: string[] = [];
  let remaining = text;
  const half = Math.floor(maxLength / 2);

  while (remaining.length > 0) {
    if (remaining.length <= maxLength) {
      chunks.push(remaining);
      break;
    }

    // Prefer a newline boundary in the back half of the window.
    let splitIndex = remaining.lastIndexOf("\n", maxLength);
    if (splitIndex === -1 || splitIndex < half) {
      // Otherwise a space boundary.
      splitIndex = remaining.lastIndexOf(" ", maxLength);
    }
    if (splitIndex === -1 || splitIndex < half) {
      // Otherwise a hard cut at the limit — but don't bisect a surrogate pair
      // (e.g. an emoji), which would emit a replacement character.
      splitIndex = maxLength;
      const code = remaining.charCodeAt(splitIndex - 1);
      if (code >= 0xd800 && code <= 0xdbff && splitIndex > 1) {
        splitIndex -= 1; // back off so the high surrogate stays with its pair
      }
    }

    chunks.push(remaining.slice(0, splitIndex));
    remaining = remaining.slice(splitIndex).trimStart();
  }

  return chunks;
}

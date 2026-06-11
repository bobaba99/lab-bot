/**
 * Safe attachment download helper, shared by the chat adapters.
 *
 * Downloading user-referenced URLs is an SSRF surface — especially when an auth
 * header is attached (Slack's bot token). We therefore:
 *   - require HTTPS,
 *   - require the host to be on a per-platform allowlist,
 *   - refuse to follow redirects (so an allowed host can't 30x the request,
 *     and any attached Authorization header, to an attacker-controlled host),
 *   - abort after a timeout (the adapters' long-running message handlers must
 *     not hang forever on an unresponsive CDN).
 */

/** How long a download (connect + body) may take before it is aborted. */
export const DOWNLOAD_TIMEOUT_MS = 30_000;

/**
 * Fetch `url` only if its host ends with one of `allowedHostSuffixes`.
 * `timeoutMs` must be a positive duration in milliseconds.
 */
export async function safeDownload(
  url: string,
  allowedHostSuffixes: string[],
  headers: Record<string, string> = {},
  timeoutMs: number = DOWNLOAD_TIMEOUT_MS,
): Promise<Buffer | undefined> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "https:") return undefined;
  const host = parsed.hostname.toLowerCase();
  const allowed = allowedHostSuffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  if (!allowed) return undefined;

  // The signal covers the whole download: connect, headers, and body read.
  const res = await fetch(parsed, { headers, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) return undefined;
  return Buffer.from(await res.arrayBuffer());
}

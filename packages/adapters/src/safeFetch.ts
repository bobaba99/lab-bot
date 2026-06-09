/**
 * Safe attachment download helper, shared by the chat adapters.
 *
 * Downloading user-referenced URLs is an SSRF surface — especially when an auth
 * header is attached (Slack's bot token). We therefore:
 *   - require HTTPS,
 *   - require the host to be on a per-platform allowlist,
 *   - refuse to follow redirects (so an allowed host can't 30x the request,
 *     and any attached Authorization header, to an attacker-controlled host).
 */

/** Fetch `url` only if its host ends with one of `allowedHostSuffixes`. */
export async function safeDownload(
  url: string,
  allowedHostSuffixes: string[],
  headers: Record<string, string> = {},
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

  const res = await fetch(parsed, { headers, redirect: "error" });
  if (!res.ok) return undefined;
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Slack adapter (Socket Mode — no public URL needed, easiest to self-host).
 *
 * Responds to direct messages and app mentions, downloads any attached files
 * via the Slack API (needs the `files:read` scope), calls the shared core
 * handler, and replies — splitting to Slack's ~3000-char message limit.
 */

import bolt from "@slack/bolt";
import { splitMessage, type MessageHandler, type PlatformAdapter, type RawFile } from "@labbot/core";
import { downloadAll } from "./downloads.js";
import { safeDownload } from "./safeFetch.js";

const { App } = bolt;
const SLACK_MAX_LENGTH = 3000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Slack serves private files from *.slack.com (SSRF allowlist for the token). */
const SLACK_FILE_HOSTS = ["slack.com"];

/** Minimal shape of a Slack file object we care about. */
interface SlackFile {
  name?: string;
  mimetype?: string;
  size?: number;
  url_private?: string;
}

export interface SlackAdapterOptions {
  /** Bot User OAuth Token (xoxb-…). */
  botToken: string;
  /** App-Level Token with connections:write (xapp-…). */
  appToken: string;
}

export class SlackAdapter implements PlatformAdapter {
  readonly name = "slack";
  readonly #app: InstanceType<typeof App>;
  readonly #botToken: string;

  constructor(options: SlackAdapterOptions) {
    this.#botToken = options.botToken;
    this.#app = new App({
      token: options.botToken,
      appToken: options.appToken,
      socketMode: true,
    });
  }

  async start(handler: MessageHandler): Promise<void> {
    // Direct messages to the bot.
    this.#app.message(async ({ message, say }) => {
      // Only plain user messages in IM channels; ignore edits/bot messages.
      const m = message as unknown as Record<string, unknown>;
      if (m.subtype || m.bot_id) return;
      if (m.channel_type !== "im") return;
      const text = String(m.text ?? "");
      // If the DM also @mentions the bot, let the app_mention handler own it so
      // we don't reply twice to the same message.
      if (/<@[A-Z0-9]+>/.test(text)) return;
      await this.#respond(text, m.files as SlackFile[] | undefined, String(m.user ?? "unknown"), say, handler);
    });

    // @mentions in channels (and in DMs).
    this.#app.event("app_mention", async ({ event, say }) => {
      const e = event as unknown as Record<string, unknown>;
      // Ignore mentions authored by bots / non-user message subtypes (loop guard).
      if (e.bot_id || e.subtype) return;
      await this.#respond(
        stripMention(String(e.text ?? "")),
        e.files as SlackFile[] | undefined,
        String(e.user ?? "unknown"),
        say,
        handler,
      );
    });

    await this.#app.start();
    console.log("[slack] connected (socket mode)");
  }

  async stop(): Promise<void> {
    await this.#app.stop();
  }

  /** Normalize a Slack message, run the handler, and reply (split to length). */
  async #respond(
    text: string,
    files: SlackFile[] | undefined,
    userId: string,
    say: (msg: string) => Promise<unknown>,
    handler: MessageHandler,
  ): Promise<void> {
    try {
      const rawFiles = await this.#downloadFiles(files);
      const reply = await handler({ text, rawFiles, sessionId: userId, platform: "slack" });
      const chunks = splitMessage(reply.text, SLACK_MAX_LENGTH).filter((c) => c.trim().length > 0);
      for (const chunk of chunks.length > 0 ? chunks : ["…"]) {
        await say(chunk);
      }
    } catch (error) {
      console.error("[slack] error processing message:", error);
      await say("Sorry, I hit an error processing that. Please try again later.").catch(() => undefined);
    }
  }

  /** Download Slack file attachments in parallel (authenticated with the bot token). */
  async #downloadFiles(files: SlackFile[] | undefined): Promise<RawFile[]> {
    const candidates = (files ?? []).filter(
      (f): f is SlackFile & { url_private: string } => Boolean(f.url_private) && (f.size ?? 0) <= MAX_FILE_BYTES,
    );
    return downloadAll(
      candidates,
      async (f): Promise<RawFile | undefined> => {
        // Host-allowlisted, no redirects — the bot token must not leak off slack.com.
        const bytes = await safeDownload(f.url_private, SLACK_FILE_HOSTS, {
          Authorization: `Bearer ${this.#botToken}`,
        });
        if (!bytes) return undefined;
        return { filename: f.name ?? "upload", bytes, mediaType: f.mimetype };
      },
      (f, reason) => console.error(`[slack] failed to download file ${f.name}:`, reason),
    );
  }
}

/** Remove the leading "<@BOTID>" mention from an app_mention text. */
function stripMention(text: string): string {
  return text.replace(/^\s*<@[^>]+>\s*/, "").trim();
}

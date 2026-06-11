/**
 * Discord adapter. Listens for direct messages, normalizes them (including
 * fetching any attachment bytes), calls the shared core handler, and replies —
 * splitting long replies to Discord's 2000-character limit.
 *
 * Ported and generalized from the original lab bot's bot.js.
 */

import { Client, GatewayIntentBits, Partials, type Message } from "discord.js";
import { splitMessage, type MessageHandler, type PlatformAdapter, type RawFile } from "@labbot/core";
import { downloadAll } from "./downloads.js";
import { safeDownload } from "./safeFetch.js";

const DISCORD_MAX_LENGTH = 2000;
/** Don't try to download absurdly large attachments. */
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
/** Hosts Discord serves attachments from (SSRF allowlist). */
const DISCORD_CDN_HOSTS = ["discordapp.com", "discordapp.net", "discord.com"];

export interface DiscordAdapterOptions {
  token: string;
}

export class DiscordAdapter implements PlatformAdapter {
  readonly name = "discord";
  readonly #token: string;
  readonly #client: Client;

  constructor(options: DiscordAdapterOptions) {
    this.#token = options.token;
    this.#client = new Client({
      intents: [GatewayIntentBits.DirectMessages, GatewayIntentBits.MessageContent],
      partials: [Partials.Channel, Partials.Message],
    });
  }

  async start(handler: MessageHandler): Promise<void> {
    this.#client.once("clientReady", () => {
      console.log(`[discord] online as ${this.#client.user?.tag ?? "bot"}`);
    });

    this.#client.on("messageCreate", (message) => {
      void this.#onMessage(message, handler);
    });

    await this.#client.login(this.#token);
  }

  async stop(): Promise<void> {
    await this.#client.destroy();
  }

  /** Handle one inbound Discord message (DMs only). */
  async #onMessage(message: Message, handler: MessageHandler): Promise<void> {
    if (message.author.bot) return; // ignore other bots (and ourselves)
    if (message.guild) return; // DMs only

    const channel = message.channel;
    if (!channel.isSendable()) return; // narrows to a channel we can post to

    try {
      await channel.sendTyping();
      const rawFiles = await this.#downloadAttachments(message);

      const reply = await handler({
        text: message.content,
        rawFiles,
        sessionId: message.author.id,
        platform: "discord",
      });

      const chunks = nonEmptyChunks(reply.text, DISCORD_MAX_LENGTH);
      await message.reply(chunks[0]!);
      for (let i = 1; i < chunks.length; i++) {
        await channel.send(chunks[i]!);
      }
    } catch (error) {
      console.error("[discord] error processing message:", error);
      await message
        .reply("Sorry, I hit an error processing that. Please try again later.")
        .catch(() => undefined);
    }
  }

  /** Fetch the bytes of any attachments on the message, in parallel (host-allowlisted). */
  async #downloadAttachments(message: Message): Promise<RawFile[]> {
    const attachments = [...message.attachments.values()].filter(
      (attachment) => attachment.size <= MAX_ATTACHMENT_BYTES, // skip oversized; gate enforces real cap
    );
    return downloadAll(
      attachments,
      async (attachment): Promise<RawFile | undefined> => {
        const bytes = await safeDownload(attachment.url, DISCORD_CDN_HOSTS);
        if (!bytes) return undefined;
        return {
          filename: attachment.name ?? "upload",
          bytes,
          mediaType: attachment.contentType ?? undefined,
        };
      },
      (attachment, reason) =>
        console.error(`[discord] failed to download attachment ${attachment.name}:`, reason),
    );
  }
}

/** Split a reply to length and drop empty/whitespace chunks (Discord rejects ""). */
function nonEmptyChunks(text: string, maxLength: number): string[] {
  const chunks = splitMessage(text, maxLength).filter((c) => c.trim().length > 0);
  return chunks.length > 0 ? chunks : ["…"];
}

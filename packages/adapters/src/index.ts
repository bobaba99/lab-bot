/**
 * Public entry point for @labbot/adapters.
 *
 * `createAdapters(config, options)` builds the {@link PlatformAdapter}s for the
 * platforms enabled in config. The caller starts each with the shared handler.
 */

import type { LabBotConfig, PlatformAdapter } from "@labbot/core";
import { DiscordAdapter } from "./discord.js";
import { SlackAdapter } from "./slack.js";
import { WebAdapter } from "./web.js";

export { DiscordAdapter } from "./discord.js";
export { SlackAdapter } from "./slack.js";
export { WebAdapter } from "./web.js";

export interface CreateAdaptersOptions {
  /** Absolute path to the static web widget directory (for the web adapter). */
  webStaticDir?: string;
}

/** Build the adapters for every enabled platform. */
export function createAdapters(config: LabBotConfig, options: CreateAdaptersOptions = {}): PlatformAdapter[] {
  const adapters: PlatformAdapter[] = [];

  if (config.platforms.discord) {
    const token = config.secrets.discordBotToken;
    if (!token) throw new Error("DISCORD_BOT_TOKEN is not set.");
    adapters.push(new DiscordAdapter({ token }));
  }

  if (config.platforms.slack) {
    const { slackBotToken, slackAppToken } = config.secrets;
    if (!slackBotToken || !slackAppToken) throw new Error("SLACK_BOT_TOKEN and SLACK_APP_TOKEN must be set.");
    adapters.push(new SlackAdapter({ botToken: slackBotToken, appToken: slackAppToken }));
  }

  if (config.platforms.web) {
    adapters.push(
      new WebAdapter({
        port: config.web.port,
        corsOrigins: config.web.corsOrigins,
        maxFileSizeMb: config.reviewGate.maxFileSizeMb,
        maxFiles: config.reviewGate.maxFiles,
        staticDir: options.webStaticDir,
      }),
    );
  }

  return adapters;
}

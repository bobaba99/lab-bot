/**
 * LabBot entry point.
 *
 * Loads config + secrets, builds the knowledge base, picks the AI provider,
 * wires the shared responder (with the review gate), and starts every enabled
 * platform adapter.
 */

import "dotenv/config";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ConfigError,
  createResponder,
  handleReview,
  loadConfig,
  loadKnowledge,
  type PlatformAdapter,
} from "@labbot/core";
import { createProvider } from "@labbot/providers";
import { createAdapters } from "@labbot/adapters";

const __dirname = dirname(fileURLToPath(import.meta.url));
// The static widget ships in this package's public/ folder.
const WEB_STATIC_DIR = resolve(__dirname, "../public");
// The project root holds labbot.config.jsonc + knowledge/. When started via
// `npm start`, the cwd is the app package, so use npm's INIT_CWD (the directory
// the command was run from); fall back to cwd for direct invocation.
const PROJECT_ROOT = process.env.INIT_CWD ?? process.cwd();

async function main(): Promise<void> {
  let config;
  let kb;
  try {
    config = loadConfig({ rootDir: PROJECT_ROOT });
    // loadKnowledge also throws ConfigError (e.g. a missing KB file), so keep
    // it in the same friendly-error path.
    kb = loadKnowledge(config);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`\n✖ Configuration problem:\n${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  for (const warning of config.warnings) {
    console.warn(`⚠ ${warning}`);
  }

  const provider = createProvider(config);
  const respond = createResponder({ provider, kb, config, handleReview });

  const adapters = createAdapters(config, { webStaticDir: WEB_STATIC_DIR });
  if (adapters.length === 0) {
    console.error("✖ No platforms enabled. Set platforms.discord/slack/web in labbot.config.jsonc.");
    process.exit(1);
  }

  console.log(`Starting ${config.labName} bot — provider: ${provider.name}, platforms: ${adapters.map((a) => a.name).join(", ")}`);

  await Promise.all(adapters.map((a) => a.start(respond)));
  console.log("LabBot is running. Press Ctrl+C to stop.");

  setupShutdown(adapters);
}

/** Gracefully stop all adapters on SIGINT/SIGTERM. */
function setupShutdown(adapters: PlatformAdapter[]): void {
  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\nReceived ${signal}, shutting down…`);
    await Promise.allSettled(adapters.map((a) => a.stop()));
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error) => {
  console.error("Fatal error starting LabBot:", error);
  process.exit(1);
});

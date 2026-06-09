/**
 * Provider smoke test (`npm run smoke`).
 *
 * Loads the real config, builds the configured provider, and sends one "simple"
 * and one "reasoning" prompt, printing the model used and the reply. Confirms
 * your API key / Ollama endpoint works before you start the bot. Generalizes the
 * original lab bot's stress test to be provider-agnostic.
 */

import "dotenv/config";
import { ConfigError, loadConfig } from "@labbot/core";
import { createProvider } from "@labbot/providers";

async function main(): Promise<void> {
  let config;
  try {
    // Resolve config from where `npm run smoke` was invoked (the repo root),
    // not the app package dir.
    config = loadConfig({ rootDir: process.env.INIT_CWD ?? process.cwd() });
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`\n✖ ${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const provider = createProvider(config);
  console.log(`Provider: ${provider.name}`);
  console.log(`  simple model:    ${config.resolvedModels.simple}`);
  console.log(`  reasoning model: ${config.resolvedModels.reasoning}\n`);

  const cases: { tier: "simple" | "reasoning"; prompt: string }[] = [
    { tier: "simple", prompt: "Reply with exactly: pong" },
    { tier: "reasoning", prompt: "In one sentence, what makes a good scientific poster?" },
  ];

  let allOk = true;
  for (const c of cases) {
    process.stdout.write(`[${c.tier}] sending… `);
    try {
      const reply = await provider.generate({
        system: "You are a helpful, concise assistant.",
        userMessage: c.prompt,
        tier: c.tier,
      });
      console.log("ok");
      console.log(`  → ${reply.replace(/\n/g, " ").slice(0, 200)}\n`);
    } catch (error) {
      allOk = false;
      console.log("FAILED");
      console.log(`  ✖ ${error instanceof Error ? error.message : String(error)}\n`);
    }
  }

  if (allOk) {
    console.log("✓ Provider is working. You're ready to `npm start`.");
  } else {
    console.error("✖ One or more calls failed — check your API key/endpoint and model names.");
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("Smoke test crashed:", error);
  process.exit(1);
});

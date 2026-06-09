/**
 * Public entry point for @labbot/providers.
 *
 * `createProvider(config)` returns the single active provider based on the
 * lab's `provider` choice, wired with its resolved model ids and secrets.
 */

import type { LabBotConfig, Provider } from "@labbot/core";
import { AnthropicProvider } from "./anthropic.js";
import { OpenAIProvider } from "./openai.js";
import { OllamaProvider } from "./ollama.js";

export { AnthropicProvider } from "./anthropic.js";
export { OpenAIProvider } from "./openai.js";
export { OllamaProvider } from "./ollama.js";

/**
 * Build the active provider from a validated config. Throws if a required key
 * is missing — though `loadConfig` already enforces that, this is a final guard.
 */
export function createProvider(config: LabBotConfig): Provider {
  const models = config.resolvedModels;

  switch (config.provider) {
    case "anthropic": {
      const apiKey = config.secrets.anthropicApiKey;
      if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set.");
      return new AnthropicProvider({ apiKey, models });
    }
    case "openai": {
      const apiKey = config.secrets.openaiApiKey;
      if (!apiKey) throw new Error("OPENAI_API_KEY is not set.");
      return new OpenAIProvider({ apiKey, models });
    }
    case "ollama": {
      return new OllamaProvider({
        apiKey: config.secrets.ollamaApiKey,
        baseUrl: config.secrets.ollamaBaseUrl,
        models,
      });
    }
    default: {
      // Exhaustiveness guard — config validation should prevent reaching here.
      const never: never = config.provider;
      throw new Error(`Unknown provider: ${String(never)}`);
    }
  }
}

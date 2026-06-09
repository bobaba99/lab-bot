/**
 * Configuration loading and validation.
 *
 * Reads the lab's non-secret choices from `labbot.config.jsonc` and the secrets
 * from environment variables, validates both with zod, fills in sensible model
 * defaults, and fails fast with a clear message when something required for the
 * chosen provider / enabled platforms is missing.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseJsonc, printParseErrorCode, type ParseError } from "jsonc-parser";
import { z } from "zod";

/** Supported AI providers. The lab picks exactly one. */
export const PROVIDERS = ["anthropic", "openai", "ollama"] as const;
export type ProviderName = (typeof PROVIDERS)[number];

/**
 * Default model ids per provider and tier. Used when the lab leaves the model
 * fields blank, so a non-technical user never has to know model ids.
 * Kept here (data only) so providers can import them without a cycle.
 */
export const DEFAULT_MODELS: Record<ProviderName, { simple: string; reasoning: string }> = {
  // Claude: Haiku is fast/cheap for lookups; Opus handles guidance and review.
  anthropic: { simple: "claude-haiku-4-5", reasoning: "claude-opus-4-8" },
  // OpenAI defaults mirror the original lab bot.
  openai: { simple: "gpt-5.4-mini", reasoning: "gpt-5.5" },
  // Ollama free/open models (override in config for your hardware/cloud plan).
  ollama: { simple: "llama3.2", reasoning: "gpt-oss:120b-cloud" },
};

/** Which tiers of which providers can accept image input (for the review gate). */
export const VISION_BY_PROVIDER: Record<ProviderName, boolean> = {
  anthropic: true,
  openai: true,
  // Ollama vision depends on the chosen model; assume false and warn.
  ollama: false,
};

const modelsSchema = z
  .object({
    simple: z.string().default(""),
    reasoning: z.string().default(""),
  })
  .default({ simple: "", reasoning: "" });

const platformsSchema = z
  .object({
    discord: z.boolean().default(false),
    slack: z.boolean().default(false),
    web: z.boolean().default(true),
  })
  .default({ discord: false, slack: false, web: true });

const knowledgeSchema = z.object({
  manual: z.string().min(1, "knowledge.manual path is required"),
  guidelines: z.string().optional(),
  reviewCriteria: z.string().optional(),
  links: z.string().optional(),
  extraDocs: z.array(z.string()).default([]),
});

const reviewGateSchema = z
  .object({
    enabled: z.boolean().default(true),
    workTypes: z.array(z.string().min(1)).default(["presentation", "poster", "manuscript"]),
    maxFileSizeMb: z.number().positive().max(100).default(15),
    /** Max files accepted in a single submission (DoS guard). */
    maxFiles: z.number().int().positive().max(50).default(10),
    escalation: z.string().min(1).default("Your work passes the lab's checklist — send it on to your mentor or PI."),
  })
  .default({});

const webSchema = z
  .object({
    port: z.number().int().positive().default(8787),
    corsOrigins: z.array(z.string()).default(["*"]),
  })
  .default({ port: 8787, corsOrigins: ["*"] });

/** The validated, defaulted shape of `labbot.config.jsonc`. */
export const configSchema = z.object({
  labName: z.string().min(1, "labName is required"),
  provider: z.enum(PROVIDERS),
  models: modelsSchema,
  platforms: platformsSchema,
  knowledge: knowledgeSchema,
  reviewGate: reviewGateSchema,
  web: webSchema,
});

export type RawConfig = z.infer<typeof configSchema>;

/**
 * The fully-resolved config the rest of the app uses: validated file config,
 * model ids resolved to defaults where blank, secrets pulled from env, and
 * absolute paths for the project root.
 */
export interface LabBotConfig extends RawConfig {
  /** Resolved (never-blank) model ids for the active provider. */
  resolvedModels: { simple: string; reasoning: string };
  /** Secrets read from the environment. */
  secrets: {
    anthropicApiKey?: string;
    openaiApiKey?: string;
    ollamaApiKey?: string;
    ollamaBaseUrl?: string;
    discordBotToken?: string;
    slackBotToken?: string;
    slackAppToken?: string;
  };
  /** Absolute path of the project root (where config + knowledge live). */
  rootDir: string;
  /** Non-fatal warnings surfaced at boot (e.g. vision not available). */
  warnings: string[];
}

/** Thrown when configuration is missing or invalid. Message is user-facing. */
export class ConfigError extends Error {
  override name = "ConfigError";
}

/** Read and JSONC-parse the config file, with a friendly error on failure. */
function readConfigFile(path: string): unknown {
  let text: string;
  try {
    text = readFileSync(path, "utf-8");
  } catch {
    throw new ConfigError(
      `Could not find a config file at ${path}.\n` +
        `Run \`npm run setup\` to create one, or copy labbot.config.example.jsonc to labbot.config.jsonc and edit it.`,
    );
  }
  const errors: ParseError[] = [];
  const parsed = parseJsonc(text, errors, { allowTrailingComma: true });
  const firstError = errors[0];
  if (firstError) {
    // Turn the byte offset into a 1-based line number so the message is useful.
    const line = text.slice(0, firstError.offset).split("\n").length;
    throw new ConfigError(
      `Your config file (${path}) has a syntax error on line ${line}: ` +
        `${printParseErrorCode(firstError.error)} (often a missing comma, quote, or brace).`,
    );
  }
  return parsed;
}

/** Collect secrets from the environment (undefined when unset/blank). */
function readSecrets(env: NodeJS.ProcessEnv): LabBotConfig["secrets"] {
  const pick = (key: string): string | undefined => {
    const v = env[key];
    return v && v.trim().length > 0 ? v.trim() : undefined;
  };
  return {
    anthropicApiKey: pick("ANTHROPIC_API_KEY"),
    openaiApiKey: pick("OPENAI_API_KEY"),
    ollamaApiKey: pick("OLLAMA_API_KEY"),
    ollamaBaseUrl: pick("OLLAMA_BASE_URL"),
    discordBotToken: pick("DISCORD_BOT_TOKEN"),
    slackBotToken: pick("SLACK_BOT_TOKEN"),
    slackAppToken: pick("SLACK_APP_TOKEN"),
  };
}

/**
 * Validate that the secrets required by the chosen provider and the enabled
 * platforms are present. Throws a single ConfigError listing everything missing.
 */
function assertRequiredSecrets(config: RawConfig, secrets: LabBotConfig["secrets"]): void {
  const missing: string[] = [];

  if (config.provider === "anthropic" && !secrets.anthropicApiKey) {
    missing.push("ANTHROPIC_API_KEY (provider is \"anthropic\")");
  }
  if (config.provider === "openai" && !secrets.openaiApiKey) {
    missing.push("OPENAI_API_KEY (provider is \"openai\")");
  }
  // Ollama key is optional (local installs need no auth), so it is not required.

  if (config.platforms.discord && !secrets.discordBotToken) {
    missing.push("DISCORD_BOT_TOKEN (platforms.discord is true)");
  }
  if (config.platforms.slack && (!secrets.slackBotToken || !secrets.slackAppToken)) {
    missing.push("SLACK_BOT_TOKEN and SLACK_APP_TOKEN (platforms.slack is true)");
  }

  if (missing.length > 0) {
    throw new ConfigError(
      `Missing required environment variables in your .env file:\n  - ${missing.join("\n  - ")}\n` +
        `See .env.example for where to get each value.`,
    );
  }
}

/** Build non-fatal warnings (config is usable, but the user should know). */
function buildWarnings(config: RawConfig): string[] {
  const warnings: string[] = [];
  if (
    config.reviewGate.enabled &&
    config.provider === "ollama" &&
    !VISION_BY_PROVIDER.ollama
  ) {
    warnings.push(
      "Review-gate image/PDF-scan submissions need a vision-capable model. " +
        "Ollama vision depends on your chosen model — set a vision model in config.models or expect image uploads to be skipped.",
    );
  }
  if (!config.platforms.discord && !config.platforms.slack && !config.platforms.web) {
    warnings.push("No platforms are enabled — set at least one of platforms.discord/slack/web to true.");
  }
  if (config.platforms.web && config.web.corsOrigins.includes("*")) {
    warnings.push(
      "Web CORS is open to all origins (\"*\"). That's fine for local testing, but before going public set " +
        "web.corsOrigins to your site(s), e.g. [\"https://mylab.example.edu\"].",
    );
  }
  return warnings;
}

/**
 * Load, validate, and resolve the full LabBot configuration.
 *
 * @param options.rootDir   Project root (defaults to process.cwd()).
 * @param options.configPath Explicit config path (defaults to <root>/labbot.config.jsonc).
 * @param options.env        Environment source (defaults to process.env).
 */
export function loadConfig(options: {
  rootDir?: string;
  configPath?: string;
  env?: NodeJS.ProcessEnv;
} = {}): LabBotConfig {
  const rootDir = options.rootDir ?? process.cwd();
  const configPath = options.configPath ?? resolve(rootDir, "labbot.config.jsonc");
  const env = options.env ?? process.env;

  const fileData = readConfigFile(configPath);

  const result = configSchema.safeParse(fileData);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new ConfigError(`Your config file has invalid values:\n${issues}`);
  }
  const raw = result.data;

  const secrets = readSecrets(env);
  assertRequiredSecrets(raw, secrets);

  const defaults = DEFAULT_MODELS[raw.provider];
  const resolvedModels = {
    simple: raw.models.simple.trim() || defaults.simple,
    reasoning: raw.models.reasoning.trim() || defaults.reasoning,
  };

  const config = {
    ...raw,
    resolvedModels,
    rootDir,
    warnings: buildWarnings(raw),
  } as LabBotConfig;

  // Attach secrets as a NON-ENUMERABLE property so an accidental
  // `console.log(config)` or `JSON.stringify(config)` never leaks API keys or
  // bot tokens. Access still works normally via `config.secrets.*`.
  Object.defineProperty(config, "secrets", {
    value: secrets,
    enumerable: false,
    writable: false,
    configurable: false,
  });

  return config;
}

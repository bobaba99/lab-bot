/**
 * Ollama provider — free/open models, cloud or local.
 *
 * Ollama exposes an OpenAI-compatible endpoint (`/v1`), so we reuse the OpenAI
 * SDK pointed at the Ollama base URL. The API key is optional (local installs
 * need none; Ollama Cloud uses one).
 *
 * Structured output: open models vary in how reliably they honor JSON-schema
 * mode, so for the review gate we request plain JSON-object mode and let the
 * review gate's tolerant parser handle the result (the schema is also described
 * in the prompt). Vision depends on the chosen model, hence `supportsVision`
 * is conservative — see config warnings.
 */

import OpenAI from "openai";
import { isSupportedImageType, type ChatRequest, type Provider, type Tier } from "@labbot/core";

/** Upper bound on output tokens (parity with the other providers). */
const MAX_OUTPUT_TOKENS = 16000;

/** Default endpoints when OLLAMA_BASE_URL is not set. */
const CLOUD_BASE_URL = "https://ollama.com/v1";
const LOCAL_BASE_URL = "http://localhost:11434/v1";

export interface OllamaProviderOptions {
  /** OLLAMA_API_KEY — present for cloud, absent for local. */
  apiKey?: string;
  /** OLLAMA_BASE_URL override; otherwise inferred from whether a key is set. */
  baseUrl?: string;
  models: { simple: string; reasoning: string };
}

export class OllamaProvider implements Provider {
  readonly name = "ollama";
  readonly #client: OpenAI;
  readonly #models: { simple: string; reasoning: string };

  constructor(options: OllamaProviderOptions) {
    const baseURL = options.baseUrl ?? (options.apiKey ? CLOUD_BASE_URL : LOCAL_BASE_URL);
    this.#client = new OpenAI({
      baseURL,
      // The OpenAI SDK requires a non-empty key; local Ollama ignores it.
      apiKey: options.apiKey ?? "ollama",
    });
    this.#models = options.models;
  }

  /**
   * Conservative: vision is model-dependent on Ollama. Config emits a warning so
   * labs that want image review pick a vision model and can override behavior.
   */
  supportsVision(_tier: Tier): boolean {
    return false;
  }

  async generate(req: ChatRequest): Promise<string> {
    const model = req.tier === "reasoning" ? this.#models.reasoning : this.#models.simple;

    const params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
      model,
      max_completion_tokens: MAX_OUTPUT_TOKENS,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: buildUserContent(req) },
      ],
    };

    // Ask for JSON object mode when a schema is requested; the review gate parses
    // tolerantly since open models don't reliably support strict json_schema.
    // NOTE: json_object mode requires the word "JSON" to appear in the prompt —
    // the review gate's prompt does so.
    if (req.jsonSchema) {
      params.response_format = { type: "json_object" };
    }

    const response = await this.#client.chat.completions.create(params);
    const text = response.choices[0]?.message.content ?? "";
    if (!text) {
      throw new Error("Ollama returned an empty response (check the model name and that Ollama is reachable).");
    }
    return text.trim();
  }
}

/**
 * Build the user message. Images are included when present so a vision-capable
 * Ollama model can use them; with a non-vision model they are simply ignored by
 * the backend rather than silently stripped here.
 */
function buildUserContent(
  req: ChatRequest,
): string | OpenAI.Chat.Completions.ChatCompletionContentPart[] {
  const images = (req.attachments ?? []).filter((a) => a.kind === "image");
  if (images.length === 0) return req.userMessage;

  const parts: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
    { type: "text", text: req.userMessage },
  ];
  for (const img of images) {
    if (img.kind !== "image") continue;
    if (!isSupportedImageType(img.mediaType)) {
      throw new Error(`Unsupported image type "${img.mediaType}" for ${img.filename}.`);
    }
    parts.push({ type: "image_url", image_url: { url: `data:${img.mediaType};base64,${img.data}` } });
  }
  return parts;
}

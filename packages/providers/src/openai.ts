/**
 * OpenAI provider. Ports the original lab bot's behavior (chat completions with
 * the knowledge base in the system message) and adds image input + structured
 * JSON output for the review gate.
 *
 * The simple/reasoning split is purely a model swap here — set the two model ids
 * in config (defaults mirror the original bot).
 */

import OpenAI from "openai";
import { isSupportedImageType, type ChatRequest, type Provider, type Tier } from "@labbot/core";

/** Upper bound on output tokens (parity with the Anthropic provider). */
const MAX_OUTPUT_TOKENS = 16000;

export interface OpenAIProviderOptions {
  apiKey: string;
  models: { simple: string; reasoning: string };
}

export class OpenAIProvider implements Provider {
  readonly name = "openai";
  readonly #client: OpenAI;
  readonly #models: { simple: string; reasoning: string };

  constructor(options: OpenAIProviderOptions) {
    this.#client = new OpenAI({ apiKey: options.apiKey });
    this.#models = options.models;
  }

  /** Current OpenAI default models accept image input. */
  supportsVision(_tier: Tier): boolean {
    return true;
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

    if (req.jsonSchema) {
      params.response_format = {
        type: "json_schema",
        json_schema: {
          name: "labbot_response",
          strict: true,
          schema: req.jsonSchema as Record<string, unknown>,
        },
      };
    }

    const response = await this.#client.chat.completions.create(params);
    const choice = response.choices[0];

    // Surface failures at the provider boundary rather than returning "" — an
    // empty string would silently break the review gate's JSON parse downstream.
    if (choice?.message.refusal) {
      throw new Error(`OpenAI declined to answer: ${choice.message.refusal}`);
    }
    const text = choice?.message.content ?? "";
    if (!text || (req.jsonSchema && choice?.finish_reason === "length")) {
      throw new Error(
        `OpenAI returned no usable output (finish_reason=${choice?.finish_reason ?? "unknown"}).`,
      );
    }
    return text.trim();
  }
}

/**
 * Build the user message content. With no images, OpenAI accepts a plain string;
 * with images, use the content-parts array (text + image_url data URIs).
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
    parts.push({
      type: "image_url",
      image_url: { url: `data:${img.mediaType};base64,${img.data}` },
    });
  }
  return parts;
}

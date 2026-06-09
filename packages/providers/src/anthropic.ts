/**
 * Anthropic (Claude) provider.
 *
 * - Puts the (large, stable) knowledge base in `system` with a cache breakpoint
 *   so repeated questions reuse the cached prefix and cost ~0.1x on the KB.
 * - Reasoning tier uses adaptive thinking + high effort; simple tier runs plain.
 * - Images are sent as native vision blocks; document text is already extracted
 *   to text by core before it reaches here.
 * - When `jsonSchema` is set (review gate), requests structured JSON output.
 */

import Anthropic from "@anthropic-ai/sdk";
import { isSupportedImageType, type ChatRequest, type Provider, type Tier } from "@labbot/core";

/** Max output tokens. Generous for guidance/review; never the bottleneck. */
const MAX_TOKENS = 8000;

export interface AnthropicProviderOptions {
  apiKey: string;
  models: { simple: string; reasoning: string };
}

export class AnthropicProvider implements Provider {
  readonly name = "anthropic";
  readonly #client: Anthropic;
  readonly #models: { simple: string; reasoning: string };

  constructor(options: AnthropicProviderOptions) {
    this.#client = new Anthropic({ apiKey: options.apiKey });
    this.#models = options.models;
  }

  /** Claude models in scope all accept image input. */
  supportsVision(_tier: Tier): boolean {
    return true;
  }

  async generate(req: ChatRequest): Promise<string> {
    const model = req.tier === "reasoning" ? this.#models.reasoning : this.#models.simple;

    const content = buildUserContent(req);

    const params: Anthropic.MessageCreateParamsNonStreaming = {
      model,
      max_tokens: MAX_TOKENS,
      // Cache the assembled knowledge base prefix (stable across requests).
      system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content }],
    };

    // Reasoning tier: let Claude think adaptively at high effort.
    if (req.tier === "reasoning") {
      params.thinking = { type: "adaptive" };
      params.output_config = { ...params.output_config, effort: "high" };
    }

    // Structured output for the review gate.
    if (req.jsonSchema) {
      params.output_config = {
        ...params.output_config,
        format: { type: "json_schema", schema: req.jsonSchema as Record<string, unknown> },
      };
    }

    const response = await this.#client.messages.create(params);
    return extractText(response);
  }
}

/** Build the user turn: the prompt plus any image attachments as vision blocks. */
function buildUserContent(req: ChatRequest): Anthropic.ContentBlockParam[] {
  const blocks: Anthropic.ContentBlockParam[] = [{ type: "text", text: req.userMessage }];
  for (const att of req.attachments ?? []) {
    // `text` attachments are folded into the prompt by the responder, not here.
    if (att.kind !== "image") continue;
    if (!isSupportedImageType(att.mediaType)) {
      throw new Error(`Unsupported image type "${att.mediaType}" for ${att.filename}.`);
    }
    blocks.push({
      type: "image",
      source: { type: "base64", media_type: att.mediaType, data: att.data },
    });
  }
  return blocks;
}

/**
 * Concatenate the text blocks of a Claude response. Throws on a refusal so the
 * failure surfaces at the provider boundary instead of returning an empty
 * string (which would break the review gate's JSON contract).
 */
function extractText(message: Anthropic.Message): string {
  if (message.stop_reason === "refusal") {
    throw new Error("Claude declined to answer this request.");
  }
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

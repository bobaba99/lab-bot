/**
 * Shared types for LabBot. These are the contracts between the three layers
 * (adapters → core → providers) and carry no platform- or provider-specific
 * detail, so every package can depend on this file without coupling.
 */

/** Model tier: cheap quick answers vs. the stronger reasoning model. */
export type Tier = "simple" | "reasoning";

/** The resolved model id for each tier. One source of truth across the codebase. */
export interface ModelTiers {
  simple: string;
  reasoning: string;
}

/**
 * Image MIME types accepted for vision input. Kept in core so the file
 * extractor and every provider agree on the same set.
 */
export const SUPPORTED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;
export type SupportedImageType = (typeof SUPPORTED_IMAGE_TYPES)[number];

/** Type guard for a supported image MIME type. */
export function isSupportedImageType(mediaType: string): mediaType is SupportedImageType {
  return (SUPPORTED_IMAGE_TYPES as readonly string[]).includes(mediaType);
}

/**
 * What the user is trying to do, decided by the router:
 * - `manual`   — a lab-manual / logistics question
 * - `guidance` — presentation/poster/manuscript advice
 * - `review`   — submit a piece of work to be checked against the review gate
 */
export type Mode = "manual" | "guidance" | "review";

/** Work types the review gate understands (driven by config + review-criteria). */
export type WorkType = string;

/**
 * A piece of content attached to a message, normalized so providers can consume
 * it. Documents are extracted to text in core *before* the provider call;
 * images are passed through to the provider's vision input as base64.
 */
export type Attachment =
  | { kind: "text"; filename: string; text: string }
  | { kind: "image"; filename: string; mediaType: string; data: string };

/**
 * A raw file as received from a chat platform, before extraction. Adapters
 * produce these; `extract.ts` turns them into {@link Attachment}s.
 */
export interface RawFile {
  filename: string;
  bytes: Buffer;
  /** MIME type if the platform provides one (helps pick the extractor). */
  mediaType?: string;
}

/** A normalized inbound message handed from any adapter to the core engine. */
export interface IncomingMessage {
  /** The user's text (may be empty if they only uploaded a file). */
  text: string;
  /** Files the user attached, if any. */
  rawFiles?: RawFile[];
  /**
   * Stable per-conversation id (e.g. Discord user id, Slack channel, web
   * session). Reserved for future multi-turn memory; v1 is stateless.
   */
  sessionId: string;
  /** Name of the platform the message came from (for logging). */
  platform: string;
}

/** The bot's reply, returned by the core engine to the adapter. */
export interface OutgoingReply {
  /** The reply text (adapters split it to fit platform length limits). */
  text: string;
}

/**
 * A normalized request to a provider. `system` carries the assembled knowledge
 * base; `userMessage` is the user's prompt; `attachments` are already-extracted.
 * When `jsonSchema` is set, the provider must return JSON matching that schema
 * (used by the review gate for a reliable {@link Verdict} shape).
 */
export interface ChatRequest {
  system: string;
  userMessage: string;
  attachments?: Attachment[];
  tier: Tier;
  jsonSchema?: JsonSchema;
}

/** A minimal JSON Schema shape (object schemas only — all we need here). */
export interface JsonSchema {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
  [key: string]: unknown;
}

/** One criterion's evaluation in a review verdict. */
export interface VerdictItem {
  criterion: string;
  pass: boolean;
  /** Short, specific note: why it failed, or a confirmation if it passed. */
  note: string;
}

/** The structured result of running a submission through the review gate. */
export interface Verdict {
  workType: WorkType;
  items: VerdictItem[];
  /** True only when every item passes. */
  passedAll: boolean;
  /** One- or two-sentence overall summary for the student. */
  summary: string;
}

/**
 * The single active AI provider. Exactly one is created per process based on
 * config. Implementations live in `@labbot/providers`.
 */
export interface Provider {
  /** Provider id: "anthropic" | "openai" | "ollama". */
  readonly name: string;
  /** Generate a reply (plain text, or JSON when `req.jsonSchema` is set). */
  generate(req: ChatRequest): Promise<string>;
  /** Whether the configured model for a tier can accept image input. */
  supportsVision(tier: Tier): boolean;
}

/** A platform entry point (Discord/Slack/web). Implementations in `@labbot/adapters`. */
export interface PlatformAdapter {
  readonly name: string;
  /** Start listening; call `handler` for each inbound message. */
  start(handler: MessageHandler): Promise<void>;
  /** Stop listening and release resources. */
  stop(): Promise<void>;
}

/** The core engine's message handler, shared by every adapter. */
export type MessageHandler = (message: IncomingMessage) => Promise<OutgoingReply>;

/**
 * Router: classify an incoming message into a {@link Mode} and model {@link Tier}.
 *
 * Generalized from the original lab bot's keyword router. The original biased
 * borderline messages toward the stronger model because a worse answer to a
 * guidance question costs more than a slightly pricier call — we keep that bias.
 *
 * Deterministic and dependency-free, so it is fully unit-testable without keys.
 */

import type { Mode, Tier, WorkType } from "./types.js";

/** Result of routing one message. */
export interface RouteResult {
  mode: Mode;
  tier: Tier;
  /** When mode is "review", the detected work type (if one was named). */
  workType?: WorkType;
}

/** Inputs the router needs beyond the message text. */
export interface RouteOptions {
  /** Work types the review gate accepts (from config). */
  workTypes: WorkType[];
  /** Whether the review gate is enabled (from config). */
  reviewEnabled: boolean;
  /** Extra domain keywords that should route to the guidance/reasoning path. */
  extraGuidanceKeywords?: string[];
  /**
   * Hard override from an adapter (e.g. a future "Submit for review" button or
   * slash command). Reserved hook — no adapter sets it today; the web widget
   * relies on attachment/keyword detection instead.
   */
  forceReview?: boolean;
  /** True if the message carried a file attachment (nudges toward review). */
  hasAttachment?: boolean;
}

/**
 * Vocabulary that signals a reasoning-heavy guidance request (presentations,
 * posters, manuscripts, and asking for help/feedback on them). Matching any of
 * these routes to the guidance mode + reasoning tier. Ported from the original
 * bot's REASONING_PATTERNS and broadened.
 */
const GUIDANCE_PATTERNS: RegExp[] = [
  /\bpresent(?:ation|ations|ing|ed)?\b/i,
  /\btalks?\b/i,
  /\bslides?\b/i,
  /\bposters?\b/i,
  /\bmanuscripts?\b/i,
  /\bpapers?\b/i,
  /\babstracts?\b/i,
  /\bintroduction\b/i,
  /\bnarrative\b/i,
  /\bfigures?\b/i,
  /\bdrafts?\b/i,
  /\bfeedback\b/i,
  /\bcritique\b/i,
  /\bproposals?\b/i,
  /\bgrants?\b/i,
];

/** Phrases that signal the user wants their work checked/reviewed. */
const REVIEW_PATTERNS: RegExp[] = [
  /\breview\b/i,
  /\bcheck (?:my|this)\b/i,
  /\bis (?:my|this) .*(ready|good enough|okay)\b/i,
  /\bsubmit\b/i,
  /\bevaluate\b/i,
  /\bgrade\b/i,
];

/** Does the message match any of the supplied regexes? */
function matchesAny(message: string, patterns: RegExp[]): boolean {
  return patterns.some((p) => p.test(message));
}

/**
 * Compile the full guidance keyword list (built-ins + lab extras) once per
 * distinct `extraGuidanceKeywords` array. The responder passes the same config
 * array on every message, so this avoids recompiling regexes on the hot path.
 */
const guidanceKeywordCache = new WeakMap<readonly string[], RegExp[]>();
const EMPTY_EXTRAS: readonly string[] = [];

function getGuidanceKeywords(extra: readonly string[] | undefined): RegExp[] {
  const key = extra ?? EMPTY_EXTRAS;
  if (key.length === 0) return GUIDANCE_PATTERNS;
  const cached = guidanceKeywordCache.get(key);
  if (cached) return cached;
  const compiled = [
    ...GUIDANCE_PATTERNS,
    ...key.map((kw) => new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i")),
  ];
  guidanceKeywordCache.set(key, compiled);
  return compiled;
}

/** Detect a named work type in the message (first match wins). */
function detectWorkType(message: string, workTypes: WorkType[]): WorkType | undefined {
  const lower = message.toLowerCase();
  // Match the configured type, plus a couple of common synonyms per type.
  for (const type of workTypes) {
    if (lower.includes(type.toLowerCase())) return type;
  }
  // Common synonyms mapping to typical work types if present in the config.
  const synonyms: Record<string, string[]> = {
    presentation: ["talk", "slides", "slide deck"],
    manuscript: ["paper", "draft", "article"],
    poster: [],
  };
  for (const type of workTypes) {
    for (const syn of synonyms[type.toLowerCase()] ?? []) {
      if (lower.includes(syn)) return type;
    }
  }
  return undefined;
}

/**
 * Classify a message. Precedence:
 *   1. An explicit review (forceReview, a `review:` prefix, or review phrasing
 *      when the gate is enabled) → review mode, reasoning tier.
 *   2. Guidance vocabulary → guidance mode, reasoning tier.
 *   3. Everything else → manual mode, simple tier.
 */
export function route(message: string, options: RouteOptions): RouteResult {
  const text = (message ?? "").trim();
  const guidanceKeywords = getGuidanceKeywords(options.extraGuidanceKeywords);

  const explicitPrefix = /^review\s*:/i.test(text);
  const looksLikeReview = matchesAny(text, REVIEW_PATTERNS);
  const detectedWorkType = detectWorkType(text, options.workTypes);
  // An attachment almost always means "please look at my work" — when the gate
  // is on, treat any upload as review so the file is never silently dropped.
  const wantsReview = options.forceReview || explicitPrefix || looksLikeReview || Boolean(options.hasAttachment);

  // 1. Review path (only when the gate is enabled).
  if (options.reviewEnabled && wantsReview) {
    return { mode: "review", tier: "reasoning", workType: detectedWorkType };
  }

  // 1b. Gate disabled but the user clearly asked for a review: don't drop them
  //     to the cheap manual prompt — answer substantively on the reasoning tier.
  if (!options.reviewEnabled && (explicitPrefix || looksLikeReview)) {
    return { mode: "guidance", tier: "reasoning" };
  }

  // 2. Guidance path.
  if (matchesAny(text, guidanceKeywords)) {
    return { mode: "guidance", tier: "reasoning" };
  }

  // 3. Manual lookups — the cheap default.
  return { mode: "manual", tier: "simple" };
}

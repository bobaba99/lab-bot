/**
 * The review gate — LabBot's novel feature.
 *
 * A student submits work (pasted text and/or uploaded files). The gate:
 *   1. parses the lab's review-criteria markdown into a checklist per work type,
 *   2. asks the provider to score the submission against the matching checklist
 *      and return a structured {@link Verdict},
 *   3. formats the verdict as a friendly checklist and, only if every item
 *      passes, appends the lab's escalation instructions.
 *
 * The bot never forwards the work — the human does. This is self-review.
 */

import type { LabBotConfig } from "./config.js";
import { extractFiles, ExtractionError, fenceUntrusted } from "./extract.js";
import type { KnowledgeBase } from "./knowledge.js";
import { buildReviewPrompt } from "./prompts.js";
import type {
  Attachment,
  IncomingMessage,
  JsonSchema,
  Provider,
  Verdict,
  WorkType,
} from "./types.js";

/** Parsed criteria for one work type. */
export interface CriteriaSection {
  workType: WorkType;
  items: string[];
}

/**
 * Parse a review-criteria markdown document into checklist sections.
 * Format: `## <workType>` headings, each followed by `- [ ] <criterion>` items.
 * Prose and other lines are ignored, so labs can annotate freely.
 */
export function parseCriteria(markdown: string): CriteriaSection[] {
  const sections: CriteriaSection[] = [];
  let current: CriteriaSection | undefined;

  for (const rawLine of markdown.split("\n")) {
    const line = rawLine.trim();

    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) {
      current = { workType: heading[1]!.trim(), items: [] };
      sections.push(current);
      continue;
    }

    const item = line.match(/^[-*]\s*\[[ xX]?\]\s*(.+?)\s*$/);
    if (item && current) {
      current.items.push(item[1]!.trim());
    }
  }

  // Drop empty sections (heading with no checklist items).
  return sections.filter((s) => s.items.length > 0);
}

/** Find the criteria section for a work type (case-insensitive). */
export function findSection(
  sections: CriteriaSection[],
  workType: WorkType | undefined,
): CriteriaSection | undefined {
  if (sections.length === 0) return undefined;
  if (workType) {
    const match = sections.find((s) => s.workType.toLowerCase() === workType.toLowerCase());
    if (match) return match;
  }
  // If the lab defines exactly one work type, there's nothing to disambiguate.
  if (!workType && sections.length === 1) return sections[0];
  return undefined;
}

/** JSON schema for a verdict, used for structured output where supported. */
function verdictSchema(): JsonSchema {
  return {
    type: "object",
    properties: {
      workType: { type: "string" },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            criterion: { type: "string" },
            pass: { type: "boolean" },
            note: { type: "string" },
          },
          required: ["criterion", "pass", "note"],
          additionalProperties: false,
        },
      },
      passedAll: { type: "boolean" },
      summary: { type: "string" },
    },
    required: ["workType", "items", "passedAll", "summary"],
    additionalProperties: false,
  };
}

/**
 * Parse the model's JSON reply into a Verdict, tolerantly: strip code fences and
 * any prose around the JSON object (open models sometimes wrap it), then JSON.parse.
 * Returns undefined if no valid verdict can be recovered.
 */
export function parseVerdict(raw: string): Verdict | undefined {
  const text = raw.trim();
  // Prefer a fenced ```json block; otherwise the outermost {...}.
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : sliceOutermostObject(text);
  if (!candidate) return undefined;

  let data: unknown;
  try {
    data = JSON.parse(candidate);
  } catch {
    return undefined;
  }

  if (!isVerdictShape(data)) return undefined;

  // Recompute passedAll from the items so it can't disagree with them.
  const passedAll = data.items.length > 0 && data.items.every((i) => i.pass === true);
  return { ...data, passedAll };
}

/**
 * Return the substring from the first "{" to its matching "}", or "". The
 * scanner is string-aware: braces inside JSON string literals (and escaped
 * quotes) don't affect nesting depth, so a note like "missing } brace" can't
 * truncate the slice early.
 */
function sliceOutermostObject(text: string): string {
  const start = text.indexOf("{");
  if (start === -1) return "";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return "";
}

/** Structural check that a parsed object matches the Verdict shape. */
function isVerdictShape(data: unknown): data is Verdict {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Record<string, unknown>;
  if (typeof d.workType !== "string" || typeof d.summary !== "string") return false;
  // A verdict with no items isn't a usable review — treat as a parse failure.
  if (!Array.isArray(d.items) || d.items.length === 0) return false;
  return d.items.every((i) => {
    const item = i as Record<string, unknown>;
    return typeof item.criterion === "string" && typeof item.pass === "boolean" && typeof item.note === "string";
  });
}

/** Build the user-message text for a review: the pasted text + extracted docs. */
function buildSubmissionText(message: IncomingMessage, textAttachments: Attachment[]): string {
  const parts: string[] = [];
  if (message.text.trim()) {
    // Fence the pasted submission too — it's user-supplied and untrusted.
    parts.push(fenceUntrusted("The student wrote", message.text.trim()));
  }
  for (const att of textAttachments) {
    if (att.kind === "text") {
      parts.push(fenceUntrusted(`Uploaded file "${att.filename}"`, att.text));
    }
  }
  if (parts.length === 0) {
    parts.push("(The student uploaded an image submission — evaluate it from the attached image.)");
  }
  return parts.join("\n\n");
}

/** Format a verdict as a friendly checklist message for the student. */
export function formatVerdict(verdict: Verdict, config: LabBotConfig): string {
  const lines: string[] = [];
  lines.push(`**Review of your ${verdict.workType}**`, "");

  for (const item of verdict.items) {
    const mark = item.pass ? "✅" : "❌";
    lines.push(`${mark} ${item.criterion}`);
    if (item.note.trim()) lines.push(`   ↳ ${item.note.trim()}`);
  }

  lines.push("", verdict.summary.trim());

  if (verdict.passedAll) {
    lines.push("", `🎉 ${config.reviewGate.escalation}`);
  } else {
    const failed = verdict.items.filter((i) => !i.pass).length;
    lines.push(
      "",
      `You have ${failed} item${failed === 1 ? "" : "s"} to address before sending this on. ` +
        `Revise and run it by me again.`,
    );
  }

  return lines.join("\n");
}

/**
 * The review-gate entry point injected into the responder. Extracts files,
 * resolves the criteria, asks the provider for a verdict, and formats it.
 */
export async function handleReview(args: {
  message: IncomingMessage;
  workType: WorkType | undefined;
  provider: Provider;
  kb: KnowledgeBase;
  config: LabBotConfig;
}): Promise<string> {
  const { message, workType, provider, kb, config } = args;

  if (!kb.reviewCriteria) {
    return "Review isn't set up for this lab yet — there's no review-criteria file configured. Ask the lab admin to add one.";
  }

  const sections = parseCriteria(kb.reviewCriteria);
  const section = findSection(sections, workType);
  if (!section) {
    const known = sections.map((s) => s.workType).join(", ") || "(none configured)";
    return (
      `I couldn't tell which kind of work this is. Tell me the work type and resend, e.g. ` +
      `"review: my poster ...". I can review: ${known}.`
    );
  }

  // Extract any uploaded files (friendly message on failure).
  let attachments: Attachment[] = [];
  if (message.rawFiles && message.rawFiles.length > 0) {
    try {
      attachments = await extractFiles(
        message.rawFiles,
        config.reviewGate.maxFileSizeMb,
        config.reviewGate.maxFiles,
      );
    } catch (e) {
      if (e instanceof ExtractionError) return e.message;
      throw e;
    }
  }

  const textAttachments = attachments.filter((a) => a.kind === "text");
  const imageAttachments = attachments.filter((a) => a.kind === "image");

  // If the only content is an image but the provider/tier can't see images, say so.
  if (imageAttachments.length > 0 && !provider.supportsVision("reasoning")) {
    const hasText = message.text.trim().length > 0 || textAttachments.length > 0;
    if (!hasText) {
      return (
        "This submission is an image, but the configured model can't read images. " +
        "Paste the text, upload a document (.docx/.pdf/.pptx), or switch to a vision-capable model."
      );
    }
  }

  const system = buildReviewPrompt(kb, section.workType, section.items);
  const userMessage = buildSubmissionText(message, textAttachments);

  // Small/open models occasionally emit malformed JSON. Try once more before
  // giving up — a single retry turns most transient parse failures into a
  // valid verdict at negligible cost.
  let verdict: Verdict | undefined;
  for (let attempt = 0; attempt < 2 && !verdict; attempt++) {
    const raw = await provider.generate({
      system,
      userMessage,
      attachments: imageAttachments,
      tier: "reasoning",
      jsonSchema: verdictSchema(),
    });
    verdict = parseVerdict(raw);
    if (!verdict) console.warn(`[reviewGate] verdict parse failed (attempt ${attempt + 1}/2)`);
  }

  if (!verdict) {
    return "I had trouble producing a structured review just now. Please try resending your work.";
  }

  return formatVerdict(verdict, config);
}

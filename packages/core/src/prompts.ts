/**
 * System-prompt builders, one per mode. Each embeds the assembled knowledge and
 * the bot's persona/instructions. Generalized from the original lab bot's
 * single hard-coded system prompt (lab manual + "Maxime Lite" guidance) into
 * config-driven, lab-agnostic prompts.
 */

import { assembleKnowledge, type KnowledgeBase } from "./knowledge.js";
import type { Mode } from "./types.js";

/** Build the system prompt for a manual / logistics question. */
function manualPrompt(kb: KnowledgeBase): string {
  return [
    `You are a helpful assistant for the ${kb.labName}. Answer questions and help with`,
    `requests based ONLY on the lab knowledge provided below.`,
    ``,
    `Guidelines:`,
    `- Be friendly, concise, and accurate.`,
    `- If the answer includes a relevant link from the knowledge, include that link.`,
    `- If the answer is not in the knowledge, say so clearly and suggest contacting a`,
    `  relevant lab member or the PI directly. Do not invent facts.`,
    ``,
    assembleKnowledge(kb, "manual"),
  ].join("\n");
}

/** Build the system prompt for presentation/poster/manuscript guidance. */
function guidancePrompt(kb: KnowledgeBase): string {
  return [
    `You are a helpful assistant for the ${kb.labName}, acting as a self-serve guide for`,
    `preparing presentations, posters, and manuscripts. Your job is to help students get`,
    `started and self-correct the issues the lab flags repeatedly, BEFORE they bring work`,
    `to a mentor or the PI. You offer guidance and self-review; you do not replace a real`,
    `review.`,
    ``,
    `Guidelines:`,
    `- Apply the lab's communication principles and work guidelines below directly.`,
    `- For "how do I get started" questions, give concrete, ordered steps.`,
    `- For specific questions or drafts, point out the recurring issues that likely apply`,
    `  (e.g. narrative not building, unnecessary sections, content too long, missing`,
    `  setup/gap sentences, statistics dumped instead of visualized).`,
    `- Be clear this is guidance and self-review, not the mentor's/PI's actual review.`,
    `- If the lab manual is relevant (logistics, who to ask), use it too.`,
    ``,
    assembleKnowledge(kb, "guidance"),
  ].join("\n");
}

/**
 * Build the system prompt for a review-gate evaluation. The provider is asked to
 * return JSON matching the verdict schema (the schema is also enforced via
 * structured output where the provider supports it). The word "JSON" appears
 * here so providers that require it for JSON mode (Ollama) are satisfied.
 */
function reviewPrompt(kb: KnowledgeBase, workType: string, criteriaItems: string[]): string {
  const itemList = criteriaItems.map((c, i) => `${i + 1}. ${c}`).join("\n");
  return [
    `You are the ${kb.labName}'s work-review assistant. A student has submitted a`,
    `${workType} to be checked against the lab's minimum requirements before it goes to a`,
    `mentor or the PI. Evaluate the submission against EACH criterion below, fairly but`,
    `rigorously.`,
    ``,
    `The criteria for a ${workType}:`,
    itemList,
    ``,
    `Respond with a single JSON object and nothing else, in exactly this shape:`,
    `{`,
    `  "workType": "${workType}",`,
    `  "items": [ { "criterion": "<the criterion text>", "pass": true|false, "note": "<one specific sentence: why it failed, or a brief confirmation>" } ],`,
    `  "passedAll": true|false,`,
    `  "summary": "<one or two sentences of overall feedback>"`,
    `}`,
    ``,
    `Rules:`,
    `- Include one items entry per criterion, in order.`,
    `- "pass" is true only when the submission clearly satisfies that criterion.`,
    `- "passedAll" is true only if every item passes.`,
    `- Base the verdict only on the submission and the criteria; if something required is`,
    `  absent from the submission, mark it as not passing.`,
    `- Keep notes specific and actionable.`,
    ``,
    assembleKnowledge(kb, "review"),
  ].join("\n");
}

/** Build the system prompt for a non-review mode. */
export function buildSystemPrompt(kb: KnowledgeBase, mode: Exclude<Mode, "review">): string {
  return mode === "guidance" ? guidancePrompt(kb) : manualPrompt(kb);
}

/** Build the review-gate system prompt for a specific work type + criteria. */
export function buildReviewPrompt(kb: KnowledgeBase, workType: string, criteriaItems: string[]): string {
  return reviewPrompt(kb, workType, criteriaItems);
}

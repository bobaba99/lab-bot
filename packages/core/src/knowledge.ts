/**
 * Knowledge base loading and assembly.
 *
 * Loads the lab's manual, guidance, review criteria, links, and any extra docs
 * once at boot, then assembles the right labelled context blocks for each mode
 * (manual / guidance / review). Large stable text goes into the provider system
 * prompt; on Anthropic it sits behind a cache breakpoint (see the provider).
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseJsonc } from "jsonc-parser";
import { ConfigError, type LabBotConfig } from "./config.js";
import type { Mode } from "./types.js";

/** One public link the bot can share. */
export interface LinkEntry {
  label: string;
  url: string;
  description?: string;
}

/** All loaded knowledge, kept in memory for the process lifetime. */
export interface KnowledgeBase {
  labName: string;
  manual: string;
  guidelines?: string;
  reviewCriteria?: string;
  links: LinkEntry[];
  /** Extra documents, each with its source filename for labelling. */
  extraDocs: { name: string; text: string }[];
}

/** Only allow safe, shareable URL schemes in the knowledge base links. */
function isShareableUrl(url: string): boolean {
  return /^(https?:|mailto:)/i.test(url.trim());
}

/**
 * Read a UTF-8 file relative to the project root, turning a missing-file error
 * into a friendly {@link ConfigError} that names the path and the config key.
 */
function readKbFile(rootDir: string, relPath: string, configKey: string): string {
  try {
    return readFileSync(resolve(rootDir, relPath), "utf-8");
  } catch {
    throw new ConfigError(
      `Knowledge file not found: "${relPath}" (knowledge.${configKey} in labbot.config.jsonc).\n` +
        `Create it, fix the path, or run \`npm run setup\` to copy the example files into knowledge/.`,
    );
  }
}

/** Read an optional KB file; undefined if the path is blank, friendly error if it's set but missing. */
function readOptional(
  rootDir: string,
  relPath: string | undefined,
  configKey: string,
): string | undefined {
  if (!relPath || relPath.trim().length === 0) return undefined;
  return readKbFile(rootDir, relPath, configKey);
}

/** Parse the links JSONC file into a clean LinkEntry[] (empty on absence). */
function loadLinks(rootDir: string, relPath: string | undefined): LinkEntry[] {
  const text = readOptional(rootDir, relPath, "links");
  if (text === undefined) return [];
  const parsed = parseJsonc(text) as { links?: unknown } | undefined;
  const raw = parsed?.links;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (l): l is { label: string; url: string; description?: unknown } =>
        typeof l?.label === "string" && typeof l?.url === "string" && isShareableUrl(l.url),
    )
    .map((l) => ({
      label: l.label,
      url: l.url,
      // Only keep a string description; ignore non-string values so they can't
      // render as "[object Object]" in the prompt.
      description: typeof l.description === "string" ? l.description : undefined,
    }));
}

/**
 * Load the full knowledge base from the paths in config. The manual is required
 * (config validation guarantees a path); everything else is optional.
 */
export function loadKnowledge(config: LabBotConfig): KnowledgeBase {
  const { rootDir, knowledge } = config;

  const manual = readKbFile(rootDir, knowledge.manual, "manual");

  const extraDocs = knowledge.extraDocs.map((rel) => ({
    name: rel.split("/").pop() ?? rel,
    text: readKbFile(rootDir, rel, "extraDocs"),
  }));

  return {
    labName: config.labName,
    manual,
    guidelines: readOptional(rootDir, knowledge.guidelines, "guidelines"),
    reviewCriteria: readOptional(rootDir, knowledge.reviewCriteria, "reviewCriteria"),
    links: loadLinks(rootDir, knowledge.links),
    extraDocs,
  };
}

/** Wrap a section in clear delimiters so the model can tell sources apart. */
function block(title: string, body: string): string {
  return `--- ${title} ---\n${body.trim()}\n--- END ${title} ---`;
}

/** Render the links list as a compact, model-readable block. */
function renderLinks(links: LinkEntry[]): string {
  return links
    .map((l) => `- ${l.label}: ${l.url}${l.description ? ` — ${l.description}` : ""}`)
    .join("\n");
}

/**
 * Assemble the knowledge blocks relevant to a mode into one string for the
 * system prompt:
 * - manual   → lab manual + links
 * - guidance → guidelines + (criteria as reference) + links
 * - review   → review criteria + guidelines
 * Extra docs are always appended (they're general lab knowledge).
 */
export function assembleKnowledge(kb: KnowledgeBase, mode: Mode): string {
  const parts: string[] = [];

  if (mode === "manual" || mode === "guidance") {
    parts.push(block("LAB MANUAL", kb.manual));
  }

  if ((mode === "guidance" || mode === "review") && kb.guidelines) {
    parts.push(block("WORK GUIDELINES", kb.guidelines));
  }

  if ((mode === "review" || mode === "guidance") && kb.reviewCriteria) {
    parts.push(block("REVIEW CRITERIA", kb.reviewCriteria));
  }

  if ((mode === "manual" || mode === "guidance") && kb.links.length > 0) {
    parts.push(block("USEFUL LINKS", renderLinks(kb.links)));
  }

  for (const doc of kb.extraDocs) {
    parts.push(block(`ADDITIONAL: ${doc.name}`, doc.text));
  }

  return parts.join("\n\n");
}

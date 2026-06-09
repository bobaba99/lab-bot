/**
 * File extraction: turn an uploaded {@link RawFile} into an {@link Attachment}
 * the provider can consume — extracted text for documents, or a passthrough
 * base64 image for pictures.
 *
 * All extraction is local (no external service) to keep setup friction low.
 * Unsupported or oversized files raise {@link ExtractionError}, which the review
 * gate turns into a friendly message.
 */

import mammoth from "mammoth";
import AdmZip from "adm-zip";
// Use the library's inner module path: the package's index.js runs a debug
// harness on import in some versions; the lib entry is side-effect-free.
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import {
  isSupportedImageType,
  type Attachment,
  type RawFile,
  type SupportedImageType,
} from "./types.js";

/** Document/text formats we can extract to text. */
const TEXT_EXTENSIONS = [".txt", ".md", ".markdown", ".tex", ".latex", ".rtf"] as const;

/** Every file format the review gate accepts (documents + images). */
export const SUPPORTED_EXTENSIONS = [
  ...TEXT_EXTENSIONS,
  ".docx",
  ".pptx",
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
] as const;

/** Map image file extensions to their MIME type. */
const IMAGE_EXT_TO_MIME: Record<string, SupportedImageType> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

/** How much a zip is allowed to inflate relative to its compressed size cap. */
const DECOMPRESSION_RATIO = 20;
/** Max entries we'll read from a single OOXML zip (entry-flood guard). */
const MAX_ZIP_ENTRIES = 5000;

/** Thrown when a file can't be extracted (unsupported type, too big, corrupt). */
export class ExtractionError extends Error {
  override name = "ExtractionError";
}

/** Lowercased file extension including the dot, or "" if none. */
function extensionOf(filename: string): string {
  const i = filename.lastIndexOf(".");
  return i === -1 ? "" : filename.slice(i).toLowerCase();
}

/**
 * Sanitize a user/platform-supplied filename for safe rendering in prompts and
 * messages: strip control characters and newlines (prompt-injection vector),
 * collapse whitespace, and cap length.
 */
export function safeFilename(name: string): string {
  // Replace ASCII control chars (0x00-0x1F and 0x7F) — including newlines —
  // with a space, collapse whitespace, then cap length. Control chars in a
  // filename are a prompt-injection / formatting-break vector.
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const base = cleaned.length > 0 ? cleaned : "file";
  return base.length > 100 ? `${base.slice(0, 97)}...` : base;
}

/** The sentinel used to fence untrusted user content in prompts. */
const FENCE_BEGIN = "<<<BEGIN SUBMISSION FILE>>>";
const FENCE_END = "<<<END SUBMISSION FILE>>>";

/**
 * Wrap untrusted user-supplied content (uploaded file text, pasted submissions)
 * in a clearly-delimited fence for the prompt, after neutralizing any copies of
 * the fence sentinel inside the content so it can't "break out" and inject
 * instructions. Used by both the review gate and the responder.
 */
export function fenceUntrusted(label: string, content: string): string {
  const neutralized = content
    .split(FENCE_BEGIN)
    .join("<<<BEGIN SUBMISSION FILE >>>")
    .split(FENCE_END)
    .join("<<<END SUBMISSION FILE >>>");
  return `${label}:\n${FENCE_BEGIN}\n${neutralized}\n${FENCE_END}`;
}

/**
 * Guard an OOXML (docx/pptx) zip against decompression bombs before inflating:
 * cap the entry count and the total uncompressed size.
 */
function assertZipWithinLimits(zip: AdmZip, maxFileSizeMb: number, filename: string): void {
  const entries = zip.getEntries();
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new ExtractionError(`"${filename}" has too many internal parts to process safely.`);
  }
  const maxUncompressed = maxFileSizeMb * 1024 * 1024 * DECOMPRESSION_RATIO;
  let total = 0;
  for (const e of entries) {
    total += e.header.size; // uncompressed size from the local header
    if (total > maxUncompressed) {
      throw new ExtractionError(`"${filename}" expands too much when opened (possible zip bomb).`);
    }
  }
}

/** Extract plain text from a PowerPoint by reading each slide's XML. */
function extractPptxText(bytes: Buffer, maxFileSizeMb: number, filename: string): string {
  const zip = new AdmZip(bytes);
  assertZipWithinLimits(zip, maxFileSizeMb, filename);
  const slideEntries = zip
    .getEntries()
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
    // Numeric order so the text reads top to bottom across slides.
    .sort((a, b) => slideNumber(a.entryName) - slideNumber(b.entryName));

  const slides = slideEntries.map((entry, i) => {
    const xml = entry.getData().toString("utf-8");
    // <a:t> elements hold the visible text runs.
    const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXml(m[1] ?? ""));
    return `Slide ${i + 1}:\n${runs.join(" ").trim()}`;
  });

  return slides.join("\n\n").trim();
}

/** Pull the integer N from "ppt/slides/slideN.xml" for ordering. */
function slideNumber(entryName: string): number {
  const m = entryName.match(/slide(\d+)\.xml$/);
  return m ? Number.parseInt(m[1] ?? "0", 10) : 0;
}

/** Minimal XML entity decode for extracted slide text. */
function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * Extract one file into an {@link Attachment}.
 *
 * @param file           The raw uploaded file.
 * @param maxFileSizeMb  Reject files larger than this (from config).
 */
export async function extractFile(file: RawFile, maxFileSizeMb: number): Promise<Attachment> {
  const ext = extensionOf(file.filename);
  // Always use a sanitized name in the returned attachment + messages.
  const name = safeFilename(file.filename);
  const sizeMb = file.bytes.byteLength / (1024 * 1024);
  if (sizeMb > maxFileSizeMb) {
    throw new ExtractionError(`"${name}" is ${sizeMb.toFixed(1)} MB, larger than the ${maxFileSizeMb} MB limit.`);
  }

  // Images: pass through as base64 (provider vision handles them).
  const imageMime = IMAGE_EXT_TO_MIME[ext] ?? (file.mediaType && isSupportedImageType(file.mediaType) ? file.mediaType : undefined);
  if (imageMime) {
    return { kind: "image", filename: name, mediaType: imageMime, data: file.bytes.toString("base64") };
  }

  // Plain text formats.
  if ((TEXT_EXTENSIONS as readonly string[]).includes(ext)) {
    return { kind: "text", filename: name, text: file.bytes.toString("utf-8") };
  }

  // Word documents — guard the zip against decompression bombs before mammoth.
  if (ext === ".docx") {
    try {
      assertZipWithinLimits(new AdmZip(file.bytes), maxFileSizeMb, name);
      const { value } = await mammoth.extractRawText({ buffer: file.bytes });
      return { kind: "text", filename: name, text: value.trim() };
    } catch (e) {
      if (e instanceof ExtractionError) throw e;
      throw new ExtractionError(`Could not read the Word file "${name}". Is it a valid .docx?`, { cause: e });
    }
  }

  // PowerPoint.
  if (ext === ".pptx") {
    try {
      return { kind: "text", filename: name, text: extractPptxText(file.bytes, maxFileSizeMb, name) };
    } catch (e) {
      if (e instanceof ExtractionError) throw e;
      throw new ExtractionError(`Could not read the PowerPoint file "${name}". Is it a valid .pptx?`, { cause: e });
    }
  }

  // PDF.
  if (ext === ".pdf") {
    try {
      const result = await pdfParse(file.bytes);
      const text = (result.text ?? "").trim();
      if (text.length === 0) {
        throw new ExtractionError(
          `"${name}" has no extractable text (it may be a scanned/image-only PDF). ` +
            `Export it with selectable text, or upload the slides/figures as images instead.`,
        );
      }
      return { kind: "text", filename: name, text };
    } catch (e) {
      if (e instanceof ExtractionError) throw e;
      throw new ExtractionError(`Could not read the PDF "${name}".`, { cause: e });
    }
  }

  throw new ExtractionError(`I can't read "${name}". Supported types: ${SUPPORTED_EXTENSIONS.join(", ")}.`);
}

/**
 * Extract several files, in order. Rejects up front if too many files are sent.
 * Uses allSettled so one bad file doesn't discard the others: successful
 * extractions are returned, and the first failure's message (if any) is thrown
 * only when NOTHING could be extracted — otherwise failures are reported as
 * inline text attachments so the user sees which files were skipped and why.
 */
export async function extractFiles(
  files: RawFile[],
  maxFileSizeMb: number,
  maxFiles = 10,
): Promise<Attachment[]> {
  if (files.length > maxFiles) {
    throw new ExtractionError(`Too many files (${files.length}). Please upload at most ${maxFiles} at a time.`);
  }
  const settled = await Promise.allSettled(files.map((f) => extractFile(f, maxFileSizeMb)));

  const ok: Attachment[] = [];
  const errors: string[] = [];
  for (const r of settled) {
    if (r.status === "fulfilled") ok.push(r.value);
    else errors.push(r.reason instanceof Error ? r.reason.message : String(r.reason));
  }

  if (ok.length === 0) {
    // Nothing extracted — surface the first error to the caller.
    throw new ExtractionError(errors[0] ?? "I couldn't read any of the uploaded files.");
  }
  if (errors.length > 0) {
    // Some succeeded; note the skipped ones so the model/user know.
    ok.push({ kind: "text", filename: "(skipped files)", text: `Note — some files could not be read:\n- ${errors.join("\n- ")}` });
  }
  return ok;
}

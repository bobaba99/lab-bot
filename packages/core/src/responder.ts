/**
 * The responder orchestrates a single message end to end:
 *   route → assemble knowledge → build prompt → call provider → format reply.
 *
 * It is the shared {@link MessageHandler} every platform adapter calls. Review
 * handling (file extraction + verdict) is delegated to the review gate, which is
 * injected so the responder stays free of that detail and easy to test.
 */

import type { LabBotConfig } from "./config.js";
import { extractFiles, ExtractionError, fenceUntrusted } from "./extract.js";
import type { KnowledgeBase } from "./knowledge.js";
import { buildSystemPrompt } from "./prompts.js";
import { route } from "./router.js";
import type { Attachment, IncomingMessage, OutgoingReply, Provider } from "./types.js";

/**
 * Handles a routed "review" message. Implemented in reviewGate.ts and injected
 * to avoid a hard dependency from the responder on extraction/verdict logic.
 */
export type ReviewHandler = (args: {
  message: IncomingMessage;
  workType: string | undefined;
  provider: Provider;
  kb: KnowledgeBase;
  config: LabBotConfig;
}) => Promise<string>;

export interface ResponderDeps {
  provider: Provider;
  kb: KnowledgeBase;
  config: LabBotConfig;
  /** Review-gate entry point (from reviewGate.ts). */
  handleReview: ReviewHandler;
}

/** Default reply when the user sends nothing actionable. */
const EMPTY_REPLY = "Send me a question, or share your work and ask me to review it.";

/**
 * Build the shared message handler. Returns a function adapters call per inbound
 * message. Errors are caught and turned into a friendly reply so a single bad
 * message never crashes the bot.
 */
export function createResponder(deps: ResponderDeps) {
  const { provider, kb, config, handleReview } = deps;

  return async function respond(message: IncomingMessage): Promise<OutgoingReply> {
    const hasText = message.text.trim().length > 0;
    const hasAttachment = (message.rawFiles?.length ?? 0) > 0;
    if (!hasText && !hasAttachment) {
      return { text: EMPTY_REPLY };
    }

    try {
      const decision = route(message.text, {
        workTypes: config.reviewGate.workTypes,
        reviewEnabled: config.reviewGate.enabled,
        extraGuidanceKeywords: config.reviewGate.workTypes,
        hasAttachment,
      });

      if (decision.mode === "review") {
        const text = await handleReview({
          message,
          workType: decision.workType,
          provider,
          kb,
          config,
        });
        return { text };
      }

      // Non-review modes can still carry files (e.g. "how's this figure?").
      // Extract them: document text is folded into the prompt, images go to the
      // provider's vision input. A bad file yields a friendly message.
      let attachments: Attachment[] = [];
      if (hasAttachment && message.rawFiles) {
        try {
          attachments = await extractFiles(
            message.rawFiles,
            config.reviewGate.maxFileSizeMb,
            config.reviewGate.maxFiles,
          );
        } catch (e) {
          if (e instanceof ExtractionError) return { text: e.message };
          throw e;
        }
      }
      const textAttachments = attachments.filter((a) => a.kind === "text");
      let imageAttachments = attachments.filter((a) => a.kind === "image");

      // If the model can't see images, don't send them silently — drop them and
      // tell the user, so they know the answer didn't account for the image.
      let imageNotice = "";
      if (imageAttachments.length > 0 && !provider.supportsVision(decision.tier)) {
        imageNotice =
          "\n\n_(Note: the configured model can't read images, so your image wasn't analyzed. " +
          "Describe it in text, or switch to a vision-capable model.)_";
        imageAttachments = [];
      }

      const system = buildSystemPrompt(kb, decision.mode);
      const userMessage = composeUserMessage(message.text, textAttachments);
      const reply = await provider.generate({
        system,
        userMessage,
        attachments: imageAttachments,
        tier: decision.tier,
      });
      return { text: (reply || EMPTY_REPLY) + imageNotice };
    } catch (error) {
      console.error(`[responder] error handling message from ${message.platform}:`, error);
      return {
        text: "Sorry, I ran into a problem handling that. Please try again, and if it keeps happening let a lab member know.",
      };
    }
  };
}

/** Fold any extracted document text into the user's message for non-review modes. */
function composeUserMessage(text: string, textAttachments: Attachment[]): string {
  const docs = textAttachments
    .filter((a): a is Extract<Attachment, { kind: "text" }> => a.kind === "text")
    // Fence untrusted file content (same protection as the review path).
    .map((a) => fenceUntrusted(`Attached file "${a.filename}"`, a.text));
  if (docs.length === 0) return text;
  const header = text.trim() ? text.trim() : "(See the attached file.)";
  return [header, ...docs].join("\n\n");
}

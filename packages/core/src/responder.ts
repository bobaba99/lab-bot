/**
 * The responder orchestrates a single message end to end:
 *   route → assemble knowledge → build prompt → call provider → format reply.
 *
 * It is the shared {@link MessageHandler} every platform adapter calls. Review
 * handling (file extraction + verdict) is delegated to the review gate, which is
 * injected so the responder stays free of that detail and easy to test.
 */

import type { LabBotConfig } from "./config.js";
import type { KnowledgeBase } from "./knowledge.js";
import { buildSystemPrompt } from "./prompts.js";
import { route } from "./router.js";
import type { IncomingMessage, OutgoingReply, Provider } from "./types.js";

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

      const system = buildSystemPrompt(kb, decision.mode);
      const reply = await provider.generate({
        system,
        userMessage: message.text,
        tier: decision.tier,
      });
      return { text: reply || EMPTY_REPLY };
    } catch (error) {
      console.error(`[responder] error handling message from ${message.platform}:`, error);
      return {
        text: "Sorry, I ran into a problem handling that. Please try again, and if it keeps happening let a lab member know.",
      };
    }
  };
}

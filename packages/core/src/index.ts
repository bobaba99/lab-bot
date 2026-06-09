/**
 * Public entry point for @labbot/core.
 *
 * Re-exports the engine's modules. As later phases land (knowledge, router,
 * prompts, responder, reviewGate, extract), their exports are added here so the
 * rest of the monorepo imports everything from "@labbot/core".
 */

export * from "./types.js";
export * from "./config.js";
export * from "./knowledge.js";
export * from "./router.js";
export * from "./prompts.js";
export * from "./responder.js";
export * from "./reviewGate.js";
export * from "./extract.js";
export * from "./splitMessage.js";

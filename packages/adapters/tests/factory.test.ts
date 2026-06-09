import { describe, it, expect, vi } from "vitest";
import type { LabBotConfig } from "@labbot/core";

// Discord/Slack adapters open network connections in their constructors' deps;
// mock the SDKs so constructing them in the factory test is inert.
vi.mock("discord.js", () => ({
  Client: class {
    once() {}
    on() {}
  },
  GatewayIntentBits: { DirectMessages: 1, MessageContent: 2 },
  Partials: { Channel: 1, Message: 2 },
}));
vi.mock("@slack/bolt", () => ({ default: { App: class {} } }));

const { createAdapters, WebAdapter, DiscordAdapter, SlackAdapter } = await import("../src/index.js");

function cfg(overrides: Partial<LabBotConfig> = {}): LabBotConfig {
  return {
    labName: "T",
    provider: "anthropic",
    models: { simple: "", reasoning: "" },
    platforms: { discord: false, slack: false, web: false },
    knowledge: { manual: "m", extraDocs: [] },
    reviewGate: { enabled: true, workTypes: [], maxFileSizeMb: 15, maxFiles: 10, escalation: "x" },
    web: { port: 8787, corsOrigins: ["*"] },
    resolvedModels: { simple: "s", reasoning: "r" },
    rootDir: "/tmp",
    warnings: [],
    secrets: {},
    ...overrides,
  } as LabBotConfig;
}

describe("createAdapters", () => {
  it("builds nothing when no platforms are enabled", () => {
    expect(createAdapters(cfg())).toEqual([]);
  });

  it("builds a web adapter when web is enabled", () => {
    const adapters = createAdapters(cfg({ platforms: { discord: false, slack: false, web: true } }));
    expect(adapters).toHaveLength(1);
    expect(adapters[0]).toBeInstanceOf(WebAdapter);
  });

  it("builds a Discord adapter when enabled and the token is present", () => {
    const adapters = createAdapters(
      cfg({ platforms: { discord: true, slack: false, web: false }, secrets: { discordBotToken: "t" } }),
    );
    expect(adapters[0]).toBeInstanceOf(DiscordAdapter);
  });

  it("throws when Discord is enabled but the token is missing", () => {
    expect(() => createAdapters(cfg({ platforms: { discord: true, slack: false, web: false } }))).toThrow(
      /DISCORD_BOT_TOKEN/,
    );
  });

  it("builds a Slack adapter when both tokens are present", () => {
    const adapters = createAdapters(
      cfg({
        platforms: { discord: false, slack: true, web: false },
        secrets: { slackBotToken: "xoxb", slackAppToken: "xapp" },
      }),
    );
    expect(adapters[0]).toBeInstanceOf(SlackAdapter);
  });

  it("throws when Slack is enabled but a token is missing", () => {
    expect(() =>
      createAdapters(cfg({ platforms: { discord: false, slack: true, web: false }, secrets: { slackBotToken: "xoxb" } })),
    ).toThrow(/SLACK_BOT_TOKEN and SLACK_APP_TOKEN/);
  });

  it("builds all three when all are enabled", () => {
    const adapters = createAdapters(
      cfg({
        platforms: { discord: true, slack: true, web: true },
        secrets: { discordBotToken: "t", slackBotToken: "xoxb", slackAppToken: "xapp" },
      }),
    );
    expect(adapters.map((a) => a.name).sort()).toEqual(["discord", "slack", "web"]);
  });
});

/**
 * Web adapter: an Express server exposing a chat endpoint and (optionally)
 * serving the static chat widget. This is the universal fallback entry point
 * and the embeddable widget backend.
 *
 *   POST /chat        JSON {message, sessionId} OR multipart/form-data with
 *                     a `message` field and one or more `files`.
 *   GET  /health      liveness check.
 *   GET  /            the static widget (when staticDir is provided).
 */

import express, { type Request, type Response } from "express";
import cors from "cors";
import multer from "multer";
import type { Server } from "node:http";
import { type MessageHandler, type PlatformAdapter, type RawFile } from "@labbot/core";

export interface WebAdapterOptions {
  port: number;
  corsOrigins: string[];
  /** Max upload size per file in MB (mirrors the review-gate cap). */
  maxFileSizeMb: number;
  /** Max files per request. */
  maxFiles: number;
  /** Absolute path to the static widget directory; omit to disable the UI. */
  staticDir?: string;
}

export class WebAdapter implements PlatformAdapter {
  readonly name = "web";
  readonly #options: WebAdapterOptions;
  #server?: Server;

  constructor(options: WebAdapterOptions) {
    this.#options = options;
  }

  async start(handler: MessageHandler): Promise<void> {
    const app = express();
    const { port, corsOrigins, maxFileSizeMb, maxFiles, staticDir } = this.#options;

    app.use(cors({ origin: corsOrigins.includes("*") ? true : corsOrigins }));
    // JSON chat messages are small; keep this tight (uploads use multipart below).
    app.use(express.json({ limit: "1mb" }));

    const upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: maxFileSizeMb * 1024 * 1024, files: maxFiles },
    });

    app.get("/health", (_req: Request, res: Response) => {
      res.json({ ok: true });
    });

    app.post("/chat", upload.array("files", maxFiles), (req: Request, res: Response) => {
      void this.#handleChat(req, res, handler);
    });

    if (staticDir) {
      app.use(express.static(staticDir));
    }

    await new Promise<void>((resolve) => {
      this.#server = app.listen(port, () => {
        console.log(`[web] listening on http://localhost:${port}${staticDir ? " (widget enabled)" : ""}`);
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    const server = this.#server;
    if (!server) return;
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }

  /** Handle a POST /chat request (JSON or multipart). */
  async #handleChat(req: Request, res: Response, handler: MessageHandler): Promise<void> {
    try {
      const message = typeof req.body?.message === "string" ? req.body.message : "";
      const sessionId =
        typeof req.body?.sessionId === "string" && req.body.sessionId.length > 0
          ? req.body.sessionId
          : "web-anon";

      const rawFiles: RawFile[] = (Array.isArray(req.files) ? req.files : []).map((f) => ({
        filename: f.originalname,
        bytes: f.buffer,
        mediaType: f.mimetype,
      }));

      if (!message.trim() && rawFiles.length === 0) {
        res.status(400).json({ error: "Provide a message or attach a file." });
        return;
      }

      const reply = await handler({ text: message, rawFiles, sessionId, platform: "web" });
      res.json({ reply: reply.text });
    } catch (error) {
      console.error("[web] error handling /chat:", error);
      res.status(500).json({ error: "Something went wrong handling your request." });
    }
  }
}

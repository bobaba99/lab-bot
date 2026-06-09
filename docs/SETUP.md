# Setup guide

This walks you through getting LabBot running, from zero to a live bot. No deep
technical background needed — mostly copy/paste.

## 1. Prerequisites

- **Node.js 20 or newer** — check with `node --version`. Install from
  <https://nodejs.org> if needed.
- A terminal (Terminal on macOS, PowerShell on Windows).

## 2. Install

```bash
git clone <your-fork-url> lab-bot
cd lab-bot
npm install
```

## 3. Configure (the easy way)

```bash
npm run setup
```

The wizard asks for your lab name, AI provider + key, which chat platforms you
want, and your review-gate preferences. It writes `labbot.config.jsonc` and
`.env`, and copies starter knowledge-base files into `knowledge/`.

Prefer to do it by hand? Copy `labbot.config.example.jsonc` → `labbot.config.jsonc`
and `.env.example` → `.env`, then edit them. See [CONFIGURATION.md](CONFIGURATION.md).

## 4. Add your lab's knowledge

Edit the files in `knowledge/` — at minimum `lab-manual.md`. To use the review
gate, fill in `review-criteria.md`. See [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md).

## 5. Test your provider

```bash
npm run smoke
```

This sends two test prompts to your AI provider and prints the replies. If it
fails, double-check your API key/endpoint and model names.

## 6. Run

```bash
npm start
```

If you enabled the web widget, open <http://localhost:8787> in a browser.

---

## Getting your AI provider key

Pick the provider you set in your config:

- **Claude (Anthropic):** create a key at <https://console.anthropic.com> →
  put it in `.env` as `ANTHROPIC_API_KEY`.
- **OpenAI:** create a key at <https://platform.openai.com/api-keys> →
  `OPENAI_API_KEY`.
- **Ollama (free/open):** run models locally (install from <https://ollama.com>,
  no key needed — leave `OLLAMA_API_KEY` blank), or use Ollama Cloud and set
  `OLLAMA_API_KEY`. Set `OLLAMA_BASE_URL` if your endpoint isn't the default.

---

## Setting up Discord

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications)
   → **New Application**.
2. **Bot** tab → **Reset Token** → copy it into `.env` as `DISCORD_BOT_TOKEN`.
3. On the **Bot** tab, enable **Message Content Intent** (required to read DMs).
4. **OAuth2 → URL Generator**: scope `bot`, permissions "Send Messages" + "Read
   Message History". Open the generated URL to add the bot to your server.
5. Set `platforms.discord: true` in your config and `npm start`.
6. Send the bot a direct message to test.

## Setting up Slack

LabBot uses **Socket Mode**, so you don't need a public URL.

1. Create an app at <https://api.slack.com/apps> → **From scratch**.
2. **Socket Mode** → enable it. This creates an **App-Level Token** (`xapp-…`)
   with `connections:write` — copy it to `.env` as `SLACK_APP_TOKEN`.
3. **OAuth & Permissions** → add bot token scopes: `app_mentions:read`,
   `chat:write`, `im:history`, `im:read`, `files:read`. Install the app to your
   workspace and copy the **Bot User OAuth Token** (`xoxb-…`) to `.env` as
   `SLACK_BOT_TOKEN`.
4. **Event Subscriptions** → enable; subscribe to bot events `message.im` and
   `app_mention`.
5. Set `platforms.slack: true` and `npm start`. DM the bot or @mention it.

## Setting up the web widget

Set `platforms.web: true`. The bot serves a chat page at
`http://localhost:<web.port>` and a `POST /chat` endpoint. To embed the widget
elsewhere, point an iframe at that URL, and set `web.corsOrigins` to your site.

---

## Deploying (always-on)

LabBot runs anywhere Node 20+ runs. The simplest path is a **background worker**
on [Render](https://render.com) or [Railway](https://railway.app):

1. Push your repo to GitHub. Note what is **gitignored** and won't be on the host
   by default: `.env`, `labbot.config.jsonc`, and your real `knowledge/` files.
   You must get all three onto the host:
   - **Secrets** (`.env` values) → set as the host's environment variables.
   - **`labbot.config.jsonc`** → it has no secrets, so the simplest path is to
     force-add it: `git add -f labbot.config.jsonc`. (Or create it on the host.)
   - **`knowledge/`** → your manual/criteria aren't secret either; force-add them:
     `git add -f knowledge/*.md knowledge/*.jsonc`. Without this the deployed bot
     boots with an empty knowledge base and exits with a "Knowledge file not
     found" error.
2. Create a new **Background Worker** (or **Web Service** if you use the web
   widget and want it reachable).
   - **Build command:** `npm install && npm run build`
   - **Start command:** `npm start`
3. Add your `.env` values under the host's **Environment** settings.
4. Deploy. The bot stays online and redeploys when you push.

> Free tiers may sleep on inactivity. For a Discord/Slack bot that must stay
> connected, use an always-on plan, or a host that doesn't idle background
> workers.

### Notes

- When your web domain changes, update `web.corsOrigins` and any embedding site.
- Keep secrets in the host's env settings, never in git.

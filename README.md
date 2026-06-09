# LabBot

**An open-source chat bot any research lab can drop into Discord, Slack, or the web** to cut a PI's repetitive admin. LabBot:

- 📖 **Answers lab-manual questions** — meeting times, reimbursements, onboarding, "where's the form for X".
- 🎓 **Coaches students on presentations, posters, and manuscripts** using your lab's own guidelines.
- ✅ **Gates work quality** — a student submits a draft (paste it or upload a `.docx/.pptx/.pdf/.tex/.md`/image), the bot checks it against your lab's minimum-requirements checklist, and **only if it passes** tells the student how to send it on to a mentor or the PI. The bot never forwards anything — the human stays in the loop.

You pick **one** AI provider — **Claude (Anthropic)**, **OpenAI**, or **free/open models via Ollama** — and LabBot routes quick lookups to a cheap model and harder reasoning to a stronger one, automatically.

> LabBot is a generalization of a Discord bot originally built for the Montembeault Lab. It is guidance and self-review — it does not replace a real review from a mentor or PI.

---

## Quick start

```bash
git clone <your-fork-url> lab-bot
cd lab-bot
npm install
npm run setup     # interactive wizard: pick provider, paste keys, choose platforms
npm start
```

The wizard writes two files for you: `labbot.config.jsonc` (your choices) and `.env` (your secret keys). Prefer doing it by hand? Copy `labbot.config.example.jsonc` → `labbot.config.jsonc` and `.env.example` → `.env`, then edit them. See [docs/SETUP.md](docs/SETUP.md).

Put your lab's knowledge in the `knowledge/` folder — see [docs/KNOWLEDGE_BASE.md](docs/KNOWLEDGE_BASE.md) for the formats. Sample files (`*.example.md`) are included to copy from.

---

## How it works

```
 Discord  ·  Slack  ·  Web widget          ← chat entry points (pick any)
        │
        ▼
   Core engine   router → knowledge base → review gate → responder
        │
        ▼
 One AI provider   Claude  ·  OpenAI  ·  Ollama   (simple vs. reasoning model)
```

- **`knowledge/`** — your lab manual, guidance, review criteria, and public links (plain markdown + a small JSON file).
- **One provider, two tiers** — set `provider` in the config; the bot uses a cheap model for lookups and a stronger one for guidance and review.
- **Review gate** — define a checklist per work type in `review-criteria.md`; the bot scores submissions against it and reports pass/fail per item.

## Configuration

Everything non-secret lives in `labbot.config.jsonc`; every field is documented in [docs/CONFIGURATION.md](docs/CONFIGURATION.md). Secrets (API keys, bot tokens) live in `.env` and are never committed.

## Deploying

LabBot runs anywhere Node 20+ runs. The simplest path is a "background worker" on Render or Railway; if you enable the web widget, run it as a web service. See [docs/SETUP.md](docs/SETUP.md#deploying).

## Development

```bash
npm run build      # typecheck + build all packages
npm test           # unit tests (no API keys needed)
npm run dev        # run locally with hot reload
npm run smoke      # send one real test prompt to your configured provider
```

This is an npm-workspaces monorepo:

| Package | Role |
|---|---|
| `@labbot/core` | config, knowledge base, routing, prompts, review gate, file extraction |
| `@labbot/providers` | Claude / OpenAI / Ollama behind one interface |
| `@labbot/adapters` | Discord, Slack, web chat widget |
| `@labbot/app` | entry point + setup wizard |

## License

[MIT](LICENSE) — free for any lab to use, modify, and share.

# Configuration reference

LabBot reads two files at the project root:

- **`labbot.config.jsonc`** — your non-secret choices (JSONC, so comments are allowed).
- **`.env`** — your secret keys and tokens. Never commit this.

`npm run setup` writes both for you. You can also copy `labbot.config.example.jsonc` → `labbot.config.jsonc` and `.env.example` → `.env` and edit by hand.

---

## `labbot.config.jsonc`

| Field | Type | Default | Description |
|---|---|---|---|
| `labName` | string | — (required) | Your lab's name; used in the bot's wording. |
| `provider` | `"anthropic"` \| `"openai"` \| `"ollama"` | — (required) | Which AI provider to use. Pick one. |
| `models.simple` | string | provider default | Model for quick lookups. Blank = a sensible default. |
| `models.reasoning` | string | provider default | Model for guidance and review. Blank = a sensible default. |
| `platforms.discord` | boolean | `false` | Enable the Discord bot. Requires `DISCORD_BOT_TOKEN`. |
| `platforms.slack` | boolean | `false` | Enable the Slack bot. Requires `SLACK_BOT_TOKEN` + `SLACK_APP_TOKEN`. |
| `platforms.web` | boolean | `true` | Enable the web chat endpoint + widget. |
| `knowledge.manual` | string | — (required) | Path to your lab manual (markdown). |
| `knowledge.guidelines` | string | optional | Path to presentation/poster/manuscript guidance. |
| `knowledge.reviewCriteria` | string | optional | Path to the review checklist (needed for the review gate). |
| `knowledge.links` | string | optional | Path to a JSONC file of public links. |
| `knowledge.extraDocs` | string[] | `[]` | Extra `.md`/`.txt` files to fold into the knowledge base. |
| `reviewGate.enabled` | boolean | `true` | Turn the work-review feature on/off. |
| `reviewGate.workTypes` | string[] | `["presentation","poster","manuscript"]` | Accepted work types. Each needs a matching `## <type>` section in your review-criteria file. |
| `reviewGate.maxFileSizeMb` | number | `15` | Largest single uploaded file accepted. |
| `reviewGate.maxFiles` | number | `10` | Most files accepted per submission. |
| `reviewGate.escalation` | string | (generic) | Shown when work passes review — tell students who to send it to and how. |
| `web.port` | number | `8787` | Port for the web server. |
| `web.corsOrigins` | string[] | `["*"]` | Browser origins allowed to call the bot. Use `["*"]` only for local testing; lock it to your site before going public. |

### Default models per provider

| Provider | simple | reasoning |
|---|---|---|
| `anthropic` | `claude-haiku-4-5` | `claude-opus-4-8` |
| `openai` | `gpt-5.4-mini` | `gpt-5.5` |
| `ollama` | `llama3.2` | `gpt-oss:120b-cloud` |

Override any of these in `models.simple` / `models.reasoning`.

---

## `.env`

Set only the variables for the provider and platforms you enabled. LabBot
validates at startup that the required ones are present, and fails fast with a
clear message if not.

| Variable | When required | Where to get it |
|---|---|---|
| `ANTHROPIC_API_KEY` | `provider = "anthropic"` | <https://console.anthropic.com> |
| `OPENAI_API_KEY` | `provider = "openai"` | <https://platform.openai.com/api-keys> |
| `OLLAMA_API_KEY` | `provider = "ollama"` (cloud only) | <https://ollama.com> |
| `OLLAMA_BASE_URL` | optional | Override the Ollama endpoint (cloud: `https://ollama.com/v1`, local: `http://localhost:11434/v1`). |
| `DISCORD_BOT_TOKEN` | `platforms.discord = true` | Discord Developer Portal → your app → Bot. |
| `SLACK_BOT_TOKEN` | `platforms.slack = true` | Slack app → OAuth & Permissions → Bot User OAuth Token (`xoxb-…`). |
| `SLACK_APP_TOKEN` | `platforms.slack = true` | Slack app → Basic Information → App-Level Tokens (`xapp-…`, scope `connections:write`). |

See [SETUP.md](SETUP.md) for step-by-step token instructions.

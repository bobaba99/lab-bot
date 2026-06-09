# Writing your knowledge base

Everything LabBot knows about your lab lives in the `knowledge/` folder as plain
text. There's no database and no admin UI (yet) — you edit markdown files and
restart the bot. Sample files (`*.example.*`) are included; `npm run setup`
copies them into place so you have a starting point.

| File | Purpose | Required? |
|---|---|---|
| `lab-manual.md` | Day-to-day lab info the bot answers questions about. | **Yes** |
| `guidelines.md` | Your lab's advice on presentations, posters, manuscripts. | Optional |
| `review-criteria.md` | The checklist the review gate scores work against. | Needed for review |
| `links.jsonc` | Public links the bot can share (forms, drives, Notion…). | Optional |

After editing any of these, restart the bot (`npm start`) to pick up changes.

---

## `lab-manual.md`

Just write your manual in markdown. Use headings — they help the bot find the
right section. Anything here, the bot can answer questions about: meeting times,
reimbursements, onboarding, where forms live, etc. Keep it factual; if something
isn't in the manual, the bot says so rather than guessing.

```markdown
# Smith Lab — Lab Manual

## Lab meetings
Lab meeting is Mondays at 10:00 in room 204.

## Reimbursements
Submit itemized receipts through the finance portal within 30 days.
```

## `guidelines.md`

Put the feedback you give over and over about preparing work. This is what powers
the bot's "how do I get started on my poster?" coaching. Write it however you
like; principles + quick-start steps + common-mistakes lists work well. See the
example file for a template.

## `review-criteria.md` — the review checklist (format matters)

This file defines the **minimum bar** a piece of work must meet before a student
sends it to a mentor or the PI. The bot parses it, so the format is specific:

- Each **work type** is a level-2 heading: `## presentation`
- The heading text must match an entry in `reviewGate.workTypes` in your config
  (case-insensitive).
- Each **criterion** is a checkbox list item: `- [ ] <the requirement>`
- Any other lines (prose, sub-notes) are ignored — annotate freely.

```markdown
## presentation
- [ ] There is a single, explicit take-home message for the whole talk.
- [ ] Results are the bulk of the talk, not the methods.
- [ ] Each results slide has one clear figure (not a table of raw stats).

## poster
- [ ] One clear top-to-bottom narrative.
- [ ] One central figure carrying the main result.

## manuscript
- [ ] The abstract states the gap, the approach, and the main finding.
- [ ] The discussion covers limitations and next steps.
```

When a student submits a `presentation`, the bot checks it against the
`## presentation` items and returns a pass/fail per item. Only if **every** item
passes does it show your `reviewGate.escalation` message.

**Tips**
- Keep criteria concrete and checkable ("has a take-home message"), not vague
  ("is good").
- The work types here must match `reviewGate.workTypes` in your config.
- Students submit by pasting text or uploading a file (`.docx .pptx .pdf .tex
  .md .txt` or an image). Image-only submissions need a vision-capable model.

## `links.jsonc`

A small JSON file of links the bot can hand out with its answers. Only `https`
and `mailto` links are accepted.

```jsonc
{
  "links": [
    { "label": "Reimbursement form", "url": "https://...", "description": "Submit travel/supply costs here." },
    { "label": "Meeting sign-up", "url": "https://...", "description": "Claim your lab-meeting slot." }
  ]
}
```

## Extra documents

Need the bot to know about more than the manual? Add file paths to
`knowledge.extraDocs` in your config (e.g. a safety SOP, a style guide). They're
folded into the knowledge base for every question.

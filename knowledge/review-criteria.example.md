# Example Lab — Review Criteria (the "minimum bar")

> This file defines what a piece of work must satisfy BEFORE a student sends it
> to a mentor or the PI. The bot checks a submission against the matching
> section and returns a pass/fail checklist.
>
> FORMAT (important — the bot parses this):
>   - Each work type is a level-2 heading: `## presentation`
>   - The heading text must match a name in `reviewGate.workTypes` in your config
>     (case-insensitive).
>   - Each criterion is a checkbox list item: `- [ ] <the requirement>`
>   - Lines that aren't `- [ ]` items (prose, sub-notes) are ignored by the
>     checker, so feel free to add explanation.
>
> Edit these to match your lab's real standards.

## presentation
- [ ] There is a single, explicit take-home message for the whole talk.
- [ ] The title slide names the project and the main affiliation(s).
- [ ] The introduction states what is known, the gap, and why it matters.
- [ ] Results are the bulk of the talk, not the methods.
- [ ] Each results slide has one clear figure (not a table of raw statistics).
- [ ] Each slide title is a full sentence stating that slide's message.
- [ ] There is a conclusion slide that restates the take-home message.
- [ ] Acknowledgements / funding are included.

## poster
- [ ] The poster has one clear top-to-bottom narrative.
- [ ] The title is short and readable from several meters away.
- [ ] There is one central figure carrying the main result.
- [ ] Methods are brief; results are visually prominent.
- [ ] There is a plain-language take-home box or sentence.
- [ ] Author list and affiliations are present.

## manuscript
- [ ] The abstract states the gap, the approach, and the main finding.
- [ ] The introduction ends with an explicit gap and significance statement.
- [ ] Each results paragraph leads with its message, not its method.
- [ ] Every figure is referenced in the text and has a self-contained caption.
- [ ] The discussion covers limitations and next steps (not a results re-run).
- [ ] References are complete and consistently formatted.

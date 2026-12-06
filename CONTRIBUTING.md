# Contributing

Prompt corrections, original questions, accessibility improvements, and technical review are welcome. Keep every prompt usable without an account or access to a paid resource.

## Add or improve a question

Add a `Question` record in [`src/content/questions.ts`](src/content/questions.ts). Use a unique, stable kebab-case slug; it is part of the public URL and draft key. Reuse a topic where possible.

1. Write a short brief with a concrete scope, testable requirements, and enough starting assumptions to sketch without guessing what is being asked.
2. Add three follow-ups that each force a meaningful design decision. Put the simplest first. Leave explicit answers out of the prompt and the worksheet.
3. Add one plausible worked flow and explain its limits. Include a reason someone could choose a different design. Cite public primary references for technical details; write the prompt, examples, and explanations in your own words. Avoid unverifiable employer attribution.
4. Check that the blank board, hidden example, and both printed pages work. Verify all links and run `npm run build` and `npm test`.

For reviews, focus on one correctness property the design must preserve, one failure case, and whether a different valid solution would still make sense. Keep application and dependency changes separate from unrelated content edits where practical.

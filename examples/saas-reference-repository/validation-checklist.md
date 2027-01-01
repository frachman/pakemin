# Manual Validation Checklist

Use this checklist to review the sample SaaS reference repository without Pakemin tooling.

## Portable Core

- `.ai/README.md` exists and identifies the portable core.
- Each meaningful `.ai` category has a `README.md`.
- Category `README.md` files list the documents inside the category.
- Context, memory, rules, workflows, skills, templates, and overrides are distinguishable.

## Adapters

- The default profile contains only `AGENTS.md`; `CLAUDE.md` and `GEMINI.md` are present as explicitly generated optional compatibility adapters.
- Root `AGENTS.md` points to `.ai/README.md`.
- Any optional compatibility adapter present points to `.ai/README.md`.
- Adapter files do not duplicate substantial portable-core content.

## Content Boundaries

- Stable product knowledge appears in context.
- Changing project state appears in memory.
- Constraints appear in rules.
- Task processes appear in workflows.
- Specialized review guidance appears in skills.
- Output formats appear in templates.
- The requirement template numbers acceptance criteria (`REQ-01`, ...) and has an evidence table and closing rule. Pakemin does not check this; a reviewer does.
- Project-specific refinements appear in overrides.

## Safety

- No sample file contains secrets, tokens, customer data, or private infrastructure details.
- Tenant isolation expectations are explicit in rules or context.
- Adapters do not include sensitive content that should remain out of vendor-specific files.

## Links

- Relative Markdown links resolve.
- Parent category links resolve.
- Adapter links resolve from their own directory locations.

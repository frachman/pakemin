## Summary

Describe what changed and why.

## Validation

List the checks you ran:

- [ ] `npm test`
- [ ] `npm run validate`
- [ ] `node ./bin/pakemin.js validate examples/saas-reference-repository --adapters`
- [ ] Manual CLI smoke test, if behavior changed

## Scope

- [ ] This change keeps durable project knowledge in `.ai` or documentation.
- [ ] Adapter changes remain thin and point to the portable core.
- [ ] Preset changes are explicit and do not silently modify source code.
- [ ] New architectural decisions are documented in an ADR when needed.
- [ ] Behavior changes include their documentation in this pull request, or explain why documentation does not need to change.

## Notes

List assumptions, follow-up work, or compatibility concerns.


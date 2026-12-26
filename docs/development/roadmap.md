# Roadmap

## Purpose

This document records the provisional Pakemin roadmap. Milestones may change as the specification matures.

## Status Legend

- Completed: implemented, validated, and released or merged.
- In Progress: actively being worked on.
- Planned: accepted as upcoming work for the named release.
- Proposed: draft direction, not yet accepted for implementation.
- ADR Required: needs an accepted ADR before implementation.

## Milestone 0: Documentation Foundation

- Vision and philosophy.
- Architecture overview.
- Project structure.
- Documentation conventions.
- ADR process.
- Scope and terminology.

## Milestone 1: Specification Draft

- Portable-core definition: drafted in [../architecture/portable-core.md](../architecture/portable-core.md).
- Context model: drafted in [../architecture/context-model.md](../architecture/context-model.md).
- Memory model: drafted in [../architecture/memory-model.md](../architecture/memory-model.md).
- Rule model: drafted in [../architecture/rule-model.md](../architecture/rule-model.md).
- Workflow model: drafted in [../architecture/workflow-model.md](../architecture/workflow-model.md).
- Adapter contract: drafted in [../architecture/adapter-contract.md](../architecture/adapter-contract.md).
- Precedence rules: accepted in [../adr/0002-precedence-model.md](../adr/0002-precedence-model.md).
- Validation requirements: drafted in [../reference/validation-requirements.md](../reference/validation-requirements.md).

## Milestone 2: Reference Repository

- Example `.ai` structure: drafted in [../../examples/saas-reference-repository/.ai/README.md](../../examples/saas-reference-repository/.ai/README.md).
- Sample SaaS repository: drafted in [../../examples/saas-reference-repository/README.md](../../examples/saas-reference-repository/README.md).
- Sample adapters: drafted in [../../examples/saas-reference-repository/AGENTS.md](../../examples/saas-reference-repository/AGENTS.md), `CLAUDE.md`, `GEMINI.md`, Cursor rules, and GitHub Copilot instructions.
- Manual validation checklist: drafted in [../../examples/saas-reference-repository/validation-checklist.md](../../examples/saas-reference-repository/validation-checklist.md).

## Milestone 3: Minimal CLI

Implemented commands:

```text
pakemin init
pakemin validate
pakemin adapters list
pakemin adapters generate
pakemin doctor
```

The minimal CLI is documented in [../reference/cli.md](../reference/cli.md) and authorized by [../adr/0004-minimal-cli.md](../adr/0004-minimal-cli.md).

## Milestone 4: Adapter Support

- Supported adapter set: accepted in [../adr/0005-initial-adapter-support.md](../adr/0005-initial-adapter-support.md).
- Adapter reference: documented in [../reference/adapters.md](../reference/adapters.md).
- Adapter listing: implemented as `pakemin adapters list`.
- Adapter generation: supports all adapters or selected IDs.
- Adapter validation: available with `pakemin validate --adapters`.

## Milestone 4.5: Project Quality and Release Readiness

Scope this milestone narrowly. It should make the existing project easier to trust before extensibility work begins.

- Testing documentation: drafted in [testing.md](testing.md).
- CI for `npm test`, `npm run validate`, and reference repository validation: implemented in [../../.github/workflows/ci.yml](../../.github/workflows/ci.yml).
- License decision: MIT selected.
- Minimal release checklist: drafted in [release-checklist.md](release-checklist.md).
- Package metadata review: documented in [package-metadata.md](package-metadata.md).

Do not add language presets, plugin architecture, hosted services, or publishing automation in this milestone.

## Milestone 5: Extensibility

- Reusable framework distribution.
- Adapter plugins.
- Language and framework presets: first language presets documented in [../reference/presets.md](../reference/presets.md).
- Language-aware project detection for stacks such as Go, Java, Node.js, Python, Rust, .NET, and Ruby: implemented for common project marker files.
- Explicit preset application, such as `pakemin init --preset=go`: implemented.
- Safe auto-detection that reports findings and suggestions without silently applying language-specific rules: implemented for default `init` and `doctor`.
- MCP capability descriptions.

## Milestone 5.25: CLI Code Organization

Scope this milestone narrowly. It improves maintainability before npm publication without changing user-facing behavior.

- CLI implementation split into smaller modules.
- Command behavior remains unchanged.
- CLI remains dependency-free at this milestone. Later milestones added one runtime dependency, `yaml`, for governance manifests.
- Existing tests remain the behavior safety net.

Do not add new CLI commands, presets, adapter support, plugin architecture, or release automation in this milestone.

## Milestone 5.5: v1.0 Framework Direction

Scope this milestone narrowly. It should define the direction before v1.0 framework behavior is implemented.

- Accept Pakemin v1.0 as a lightweight AI Development Framework.
- Define philosophy, principles, and boundaries.
- Framework direction: accepted in [../adr/0007-v1-framework-direction.md](../adr/0007-v1-framework-direction.md).

Do not add CLI behavior, starter files, validation rules, schemas, or dependencies in this milestone.

## Milestone 5.6: Core Document Conventions

Scope this milestone narrowly. It should define how project knowledge is written before tooling enforces it.

- Define folder responsibilities.
- Define naming conventions.
- Define stable context versus evolving memory.
- Document conventions: drafted in [../reference/document-conventions.md](../reference/document-conventions.md).

Keep conventions Markdown-first and lightweight.

## Milestone 5.7: Init Scaffold Upgrade

Scope this milestone narrowly. It should make `pakemin init` more useful without expanding the product surface.

- Create practical starter files for the v1.0 conventions.
- Keep generated content compact and editable.
- Preserve safe behavior for existing projects.
- Init scaffold upgrade: implemented for context, memory, rules, workflows, and templates.

Do not introduce strict schemas, external dependencies, or new command families in this milestone.

## Milestone 5.8: Validation and Review Upgrade

Scope this milestone narrowly. It should validate conventions that reduce agent guesswork.

- Validate required starter files.
- Validate Markdown links, adapter pointers, ADR naming, and core headings.
- Add tests for fresh init plus validation.
- Validation upgrade: implemented with convention-based checks and tests.

Keep validation convention-based, not schema-heavy.

## Milestone 5.9: Reference Repository v1 Refresh

Scope this milestone narrowly. It should demonstrate the v1.0 conventions in a reusable example.

- Update the reference repository to show v1.0 conventions.
- Include small examples for requirements, ADRs, milestones, tasks, workflows, role context, and memory.
- Keep examples short enough to copy and adapt.
- Reference repository v1 refresh: implemented in [../../examples/saas-reference-repository/.ai/README.md](../../examples/saas-reference-repository/.ai/README.md).

Do not add unrelated product features in this milestone.

## Milestone 6.0: npm Publish Readiness

Status: Completed

Scope this milestone narrowly. It should prepare the existing CLI for npm publication without expanding the product surface.

- Decide release and versioning policy.
- Decide whether to remove `private: true`.
- Add final install guidance.
- Consider package lock or release workflow.
- Run smoke tests with `npm pack` and tarball installation.
- Published to npm and tagged as `v0.1.0`.

Do not add new presets, plugin architecture, hosted services, or unrelated CLI commands in this milestone.

## Milestone 6.1: 0.1.1 Public Preview Hardening

Status: Completed

Scope this milestone narrowly. It should patch the first public preview based on real user and agent feedback.

### Milestone 6.1.1: Missing Target Path Handling

- `pakemin init <missing-dir>` creates the target directory.
- `pakemin doctor <missing-dir>` returns a clear error.
- Wildcard language detection does not crash on missing paths.

### Milestone 6.1.2: ADR Validation Contract

- Keep ADR filename validation as a default convention.
- Document `0001-kebab-case.md` as a public Pakemin convention.
- Ensure validation errors point clearly to the convention.

### Milestone 6.1.3: Version Source of Truth

- Remove the hardcoded CLI version.
- Read the CLI version from `package.json`.
- Prepare patch version `0.1.1`.

### Milestone 6.1.4: CLI Option Parser Hardening

- Treat `--key=value` as a value option, not a boolean flag.
- Add focused parser tests.

### Milestone 6.1.5: Repo Hygiene

- Add a root `.gitignore`.
- Ignore `node_modules`, npm tarballs, logs, `.DS_Store`, and temporary cache artifacts.

### Milestone 6.1.6: Node Engine CI Matrix

- Run CI on Node.js 18, 20, 22, and 24.
- Keep existing test and validation jobs.

### Milestone 6.1.7: Preset Auto-Detection Combination

- Union explicitly specified preset IDs with auto-detected stacks when using `--preset=auto,<id>`.
- Fix bug that discarded explicit preset options in the presence of the wildcard auto option.

### Milestone 6.1.8: Boolean Flag Value Recognition

- Introduce the `isFlagSet()` helper to correctly parse explicit values passed to boolean flags.
- Fix bug where explicit flags such as `--dry-run=true` were treated as missing. Note: boolean flags are recognized by presence, not by their literal value, so `--force=false` still enables force (see the caveat already documented in docs/reference/cli.md).

### Milestone 6.1.9: Blank and Whitespace Value Warnings

- Add explicit warnings when value options such as `--preset` or `--only` are provided with empty or whitespace-only values.
- Document options parser warnings in the CLI reference guides.

### Milestone 6.1.10: Non-Directory and Dangling Symlink Target Handling

- Ensure `init`, `validate`, and `doctor` command executors handle file paths or dangling symlinks at target or core paths safely.
- Replace low-level Node.js filesystem errors with user-friendly target validation messages.

### Milestone 6.1.11: Link Validation Query String Handling

- Strip query strings and hash anchors before verifying local relative Markdown file links.
- Prevent false-positive validation errors for links pointing to valid files containing query parameters.

### Milestone 6.1.12: 0.1.1 Release Readiness

- Run full checks.
- Run `npm pack`.
- Install the tarball into a temporary project.
- Smoke test the CLI lifecycle.

Published to npm and tagged as `v0.1.1`.

## Milestone 7: Post-0.1.1 Adoption Readiness

Status: Completed for v0.1.2

Scope this milestone narrowly. It should turn the hardened public preview into a release that people can adopt, contribute to, and rely on without expanding Pakemin's feature surface.

Milestones 7.1 through 7.6 were the prioritized scope for `v0.1.2`, released on 2026-08-03.

### Milestone 7.1: Documentation Consistency Cleanup

Status: Completed for v0.1.2

- Fix stale architecture, package metadata, example, changelog, and README wording that no longer matches the `0.1.1` release.
- Add a mandatory documentation consistency review to the release checklist.
- Keep this milestone documentation-only.

### Milestone 7.2: First-Time User Tutorial

Status: Completed for v0.1.2

- Add a concise tutorial covering install, `init`, adapter generation, validation, and the first useful edit in `.ai`.
- Explain why `pakemin adapters generate` should run after `pakemin init`.
- Link the tutorial from the README and Getting Started documentation.

### Milestone 7.3: Reference Repository Canonicalization

Status: Completed for v0.1.2

- Remove or clearly label duplicate legacy example documents in the reference repository.
- Keep one canonical example per concept, especially active memory, feature workflow, bugfix workflow, and review workflow.
- Make AI loading paths deterministic for the reference repository.

### Milestone 7.4: Contributor Readiness

Status: Completed for v0.1.2

- Add `CONTRIBUTING.md` covering local setup, tests, validation, branch policy, commit expectations, and PR expectations.
- Consider `CODE_OF_CONDUCT.md` only if the project intends to actively welcome outside contributors.
- Do not add contributor tooling, bots, or automated triage in this milestone.

### Milestone 7.5: CLI UX and Verification Follow-Up

Status: Completed for v0.1.2

- Decide the intended behavior for `pakemin validate <missing-path>`.
- If behavior changes, return a clear missing-target error and add tests.
- Improve missing command examples and release smoke-check guidance.

### Milestone 7.6: Release Readiness for v0.1.2

Status: Completed for v0.1.2

- Full tests, documentation validation, reference repository validation, `npm pack`, and tarball installation were completed before release.
- `0.1.2` was published after maintainer approval.

## Milestone 8: v0.2.0 Governance Foundation

Status: Completed for v0.2.0

- Governance positioning, layered authority, primary adapter profile, and versioning boundaries are accepted in [ADRs 0008–0011](../adr/README.md).
- Governance source boundaries and the declarative governance schema are accepted in [ADRs 0012–0013](../adr/README.md).
- Least Change verification is accepted in [ADR-0014](../adr/0014-least-change-verification.md).
- [Governance Schema v0](../reference/governance-schema-v0.md) source loading, load-time validation, actual-path scope-chain resolution, relevant-rule resolution, and exact exception applicability are complete as internal modules.
- [Verification Contract v0](../architecture/verification-contract-v0.md) is the accepted normative repository-level evaluation and report contract. Its pure evaluation engine, Git comparison and change collection, and the maintainer-authorized `pakemin check` command are complete. Reports keep `verificationMode: "repository"` and do not claim task-authority compliance.
- Milestone 8 Slice 1 remediation, Slice 2 actual-path resolver, Slice 3 evaluation engine, and Slice 4 Git collection plus `pakemin check` are accepted internally: load-time coverage is 36/36, resolution-time coverage is 2/2 through executable keyed fixtures, and normalized resolver input enforcement plus the full resolver acceptance matrix are complete. The deferred task-envelope contract, `pakemin context`, and task-aware verification remain out of scope.
- `AGENTS.md` is the default adapter profile while optional compatibility adapters remain explicit, per [ADR-0010](../adr/0010-primary-adapter-profile.md).
- The reference repository and the adapter migration guidance distinguish the default profile from optional compatibility adapters.
- Keep package version `0.1.2` until explicit release-preparation approval.

Do not add schemas, plugin systems, hosted services, network integrations, or a broad agent runtime in this milestone.

## Milestone 9: Governance Revision and Comparison Base

Status: Completed for v0.3.0

- `pakemin check` reads governance from the baseline commit, rejects a baseline that is not an ancestor, validates the target's governance, and reports governance changes and ignored untracked files under [Verification Contract v1](../architecture/verification-contract-v1.md). Accepted in [ADR-0015](../adr/0015-governance-revision-and-comparison-base.md).
- Task-aware verification, merge queue baselines, and exceptions for paths with brackets remain out of scope.

## Path to v1.0

Status: Planned. Each release, and every item marked as needing an ADR, still needs its own maintainer approval.

New features wait. First, show that `pakemin check` is reliable in real projects and useful to people outside this project. Then commit to stability as v1.0. The plan has no dates.

### Now: Safe to Use Today

1. **Publish v0.3.1 to npm.** Status: Completed. Done when npm shows the version, the CI example in the README runs, and the GitHub release is published.
2. **Offer a private way to report vulnerabilities.** Status: Completed. Done when `SECURITY.md` is released and people outside the project can open the private report form.
3. **Use Pakemin on its own repository, then on a second one.** Start without making the check required. The check uses the published CLI, not code from the pull request, so this follows the npm release. Done when both repositories have run it on every pull request for four weeks and every wrong result is recorded.

### Next: Trusted by Others

4. **Ask five people outside the project to try it.** If none of them wants to install it in their own repository, stop adding capabilities and reconsider the problem Pakemin solves.
5. **Remove known obstacles (v0.4.0).**
   - Faster path pattern matching.
   - Exceptions for paths that contain `[` and `]`. ADR required; the manifest keeps `formatVersion: "0"`.
   - Rejecting unknown options in every command. This is a breaking change, so it comes before the format freeze.
   - `pakemin validate` checks `.ai/pakemin.yaml` and warns about manifests in subfolders and patterns in them that miss their subfolder. Status: Implemented, not released.
   - Findings from items 3 and 4.
6. **Test more environments.** CI runs on Linux and macOS. One run on Windows failed 3 of 487 tests, including a check from inside a submodule, which exited `4`. Still open: Windows support, and tests of pull requests from forks. This comes before item 8 because the results can change what v1.0 promises.
7. **Publish through npm trusted publishing.** GitHub Actions uploads a release candidate and a maintainer approves it.
8. **Define the v1.0 criteria and freeze the formats (v0.5.0).** ADR required. Uses the evidence from items 3 to 6.

### Later: Direction Only

- v1.0.0, when every accepted criterion is met.
- Task-aware verification with a task envelope, if users need it.
- One rule that requires tests in the same package, if monorepo users need it. Until then, the [monorepo guide](../getting-started/monorepo.md) uses one rule for each package.
- Creating a first manifest from the CLI, if trials show that people stop at that step.
- A documentation site, if the README is no longer enough.

### Proposed v1.0 Criteria

Status: Proposed, ADR Required. The numbers can change until the ADR is accepted.

- **The stability promise is written down.** It covers commands, flags, exit codes for each command, the manifest format, and the report format. It also states what is not covered, such as imports from `src/`, what can be added without a new version, the minimum Git version, and the Node.js version policy.
- **Changing the format version does not break users.** If the manifest format gets a new version, the CLI reads the old and the new one. This does not apply while `formatVersion: "0"` is kept.
- **The promise holds.** Two consecutive minor releases after the v0.5.0 freeze contain no breaking change, including changes to pass or fail results.
- **No known false pass is open** outside the documented limits.
- **It is used in practice.** The check is required for merging in at least three repositories for four weeks, and at least one of them does not belong to the maintainer.
- **It is easy to start.** At least four of five new users make `check` fail and then pass within 15 minutes without help.
- **Support is clear.** CI covers Linux and macOS. Windows is tested or declared unsupported. Pull requests from forks and Pakemin as a required check have been tried.
- **Releases are traceable.** The npm package has provenance, and vulnerabilities can be reported privately.

### Not Planned Now

- New adapters and presets, until users ask for them.
- `pakemin upgrade`, plugins, hosted services, and organization-wide governance distribution, until the core has proven useful.
- An `llms.txt` file, because Pakemin has no documentation site.

Any of these would need an accepted ADR before implementation.

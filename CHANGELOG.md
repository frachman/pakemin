# Changelog

All notable changes to Pakemin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- The requirement template in the reference example and in the `pakemin init` starter now shows a traceability convention: one `REQ-NN` ID per acceptance criterion, an evidence table (`ID | Evidence (command or link) | Result | Status`), and a closing rule that blocks FAIL rows, OPEN rows not moved to another task with an owner and a date, and unfinished markers without an owner and a date. `pakemin init` writes the longer starter text to new projects. Pakemin does not check the convention, and no command or exit code changes. The [document conventions](docs/reference/document-conventions.md#requirement-traceability) describe it.

## [0.4.0]

`pakemin validate` now checks the rules that `pakemin check` uses. A project whose manifest is already broken can start to fail validation; read the upgrade notes.

### Security

- Pakemin no longer runs programs named by repository content during validation, and escapes repository supplied messages in output.

### Added

- `pakemin validate` warns when a subfolder contains a manifest that a check of the validated folder does not read, when a manifest in a subfolder is invalid, and when a pattern in it omits the subfolder path. The warnings about invalid manifests and patterns also appear if the validated folder has no manifest. These warnings do not affect the exit code.
- [Monorepo guide](docs/getting-started/monorepo.md) with a manifest for several packages. The test suite runs its examples.

### Changed

- **Breaking:** `pakemin validate` checks `.ai/pakemin.yaml` and its includes, and exits `1` if they are invalid. It exited `0` before. Projects without a manifest and `--links-only` are not affected. The results of `pakemin check` do not change.
- `pakemin validate` prints one more line at the start of its output: `Checked .ai/pakemin.yaml`, or a line that says that no manifest was found. `--links-only` does not print it. The help text describes `validate` as `Validate local Pakemin structure, rules, and Markdown links.`
- The CLI reference explains that patterns start at the Git root, that `check <subfolder>` evaluates the whole repository, and that a check from the root does not read manifests inside packages.
- The README, tutorial, and CLI reference explain that `--baseline=HEAD --working-tree` covers only uncommitted changes, and show how to check a whole branch.

### Upgrade notes

1. Run the new version of `pakemin validate` in your project before you update CI. Each new `error:` line that names `.ai/pakemin.yaml` or one of its includes is a problem that already stops `pakemin check` with exit `3` or `4`.
2. Repair the file. If the broken version is already in the base branch and `check` is required, follow [Add the first manifest](docs/getting-started/ci.md#add-the-first-manifest).
3. If a script compares the whole output of `validate`, allow for the new first line.

## [0.3.1] - 2026-12-26

### Security

- `pakemin check` no longer cuts option values at a second `=`. In 0.2.0 through 0.3.0, a revision name such as `rel=bad` was read as `rel`. If `rel` also existed, `check` compared the wrong revision and could report `pass`. This affects `--baseline` and `--target`. The documented CI workflow, which uses `HEAD^1` and `HEAD`, is not affected.

### Fixed

- Option values that contain `=`, such as `--target=feature=one`, are now read in full by every command.

### Added

- `SECURITY.md` explains which versions receive security fixes and how to report a vulnerability privately.

### Changed

- The roadmap describes the planned path to v1.0.
- CI skips draft pull requests and runs when a pull request is marked ready for review.

## [0.3.0] - 2026-12-25

`pakemin check` now takes its rules from the baseline commit, so a change cannot loosen a rule to pass its own check. This changes results and output for some users; read the upgrade notes before updating CI.

### Changed

- **Breaking:** `check` reads `.ai/pakemin.yaml` and its includes from the baseline commit, for both `--target` and `--working-tree`. The target's governance is validated and exits `3` if it is missing or invalid, but its rules apply only from the next baseline. A report for two commits no longer depends on what is checked out.
- **Breaking:** the baseline must be an ancestor of the target, or of `HEAD` with `--working-tree`. Other baselines exit `4` with guidance instead of mixing in unrelated changes.
- **Breaking:** a manifest that exists only in the target exits `3` with `manifest-not-in-baseline`. A maintainer reviews and merges the first manifest.
- **Breaking:** with `--working-tree`, governance files that are not in the Git index exit `3` with `governance-file-untracked`.
- **Breaking:** reports and errors use `contractVersion: "1"`. Reports have a required `notices` list, and configuration errors have `revision` and `message`. See [Verification Contract v1](docs/architecture/verification-contract-v1.md).
- **Breaking:** a path that does not exist, a path that is not a directory, and an unreadable governance file exit `4` with a JSON error. They exited `1` with plain text, which looked like a rule violation.
- An absolute symlink in `.ai/` is rejected even when it points inside the repository, because it cannot work in another checkout.

### Added

- `governance-changed` notice when a change edits governance files, and `untracked-files-ignored` notice when `--working-tree` skips untracked files. Notices never change the outcome or exit code.
- An exception outside its scope is reported in the change that adds it. Before, it stopped every later check.

### Fixed

- `pakemin check <subfolder>` no longer follows a symlink inside the repository or enters a submodule to find its rules. In 0.2.0 through 0.2.3, a change could replace the subfolder, or a folder above it, with a symlink or submodule that has looser rules, so `check` could report `pass`. This affects both `--target` and `--working-tree`; checks of the repository root are not affected. Such a path now exits `4`, also when a symlink outside the repository leads to it. If your repository uses a symlink as the path to verify, use the real folder instead.
- Local Git attributes and user or system Git configuration no longer affect how the changes between two commits are listed.
- A manifest that is a symlink inside `.ai/`, or an `.ai` directory that is a symlink inside the repository, now works in `check`. The schema allowed both, but `check` stopped with an internal error.
- `diff.renameLimit`, Git replacement objects, and grafts no longer affect results.
- Large Git output no longer fails at 1 MiB. Above 64 MiB, `check` exits `4` and names the limit; it never reports a partial list.

### Upgrade notes

1. Before updating CI, run the new version on the latest commit of your default branch: `pakemin check --baseline=HEAD --target=HEAD`. Exit `0` means the commit can serve as a baseline. Exit `3` lists what to repair, such as an include that was never committed, a path with different letter case, or a manifest stored in Git LFS or a submodule.
2. Repair those problems while the check is not required. If a required check already stops on an invalid baseline, the repair also exits `3`: a maintainer must review it, bypass the check once, record why, and restore the protection.
3. The v0.2.3 GitHub Actions workflow keeps working with the new version. The [CI guide](docs/getting-started/ci.md) has a shorter one that also verifies the merge commit. If you keep the old one, set the `pull_request` types to `[opened, synchronize, reopened, edited]`. Otherwise a pass stays valid after the pull request moves to a base branch with stricter rules.
4. If you used the tip of a branch as a local baseline, use the output of `git merge-base` instead. Do not do this in CI.
5. Update tools that require `contractVersion: "0"`, the exact v0 fields, or exit `1` for a missing path.

## [0.2.3] - 2026-12-25

### Fixed

- `pakemin check` no longer lets `ignore` settings in `.gitmodules` or Git configuration hide submodule changes. In 0.2.0 through 0.2.2, a change could add, update, or remove a submodule at a protected path and hide it by setting `ignore = all`, so `check` could report `pass`. This affects both `--target` and `--working-tree`. After upgrading, repositories that use these settings may see new `fail` or `requires-review` results, including for local edits inside a submodule with `--working-tree`. With `ignore = none`, untracked files inside a submodule no longer mark it as modified. Repositories without these settings get the same results as before.

### Changed

- Clarified tutorial and CLI commit comparison behavior; the CI example now reads governance from the base branch and validates the pull request manifest, so existing workflow users should update their workflow.
- Added a pull request expectation to document behavior changes alongside implementation changes.

## [0.2.2] - 2026-12-25

### Added

- `pakemin validate` warns when `.ai/context/project.md` still contains only the starter template from `pakemin init`. The exit code is unchanged, and `--links-only` does not run this check.

### Changed

- Rewrote the README around a two-step Quick Start (project context, then Git change checks) and stated the limits of `pakemin check`: it reads `.ai/pakemin.yaml`, not `.ai/rules/*.md`, and does not include untracked files.
- Added a guide for running `pakemin check` in GitHub Actions.
- Added npm keywords `agents-md`, `claude-md`, `cursor-rules`, and `cli` to `package.json`; existing keywords are unchanged.

## [0.2.1] - 2026-12-25

### Fixed

- `pakemin init` and `pakemin adapters generate` no longer write through symlinks that leave the target root (including a symlinked `.ai`, symlinked subdirectories such as `.ai/context`, `.cursor`, or `.github`, symlinked destination files, and dangling symlinks), with or without `--force`. The check runs before any write, so a rejected run creates nothing, and `--dry-run` reports the same error. The command exits non-zero and names the offending path. A target root that is itself reached through a symlink, and symlinks that resolve inside the root, keep working.

### Changed

- Documentation no longer describes the CLI as dependency-free; it has one runtime dependency, `yaml`.
- CI now smoke tests the packed npm tarball (install, `--help`, `init`, `adapters generate`, `validate --adapters`, `check`, and symlink containment).

## [0.2.0] - 2026-09-22

### Added

- Internal repository-local governance source loading and Schema v0 load-time validation. This does not add a user-facing command or verification behavior.
- Internal actual-path governance resolver for scope chains, relevant rules, and exact exception applicability. This does not add a user-facing command or verification behavior.
- Internal pure verification evaluation engine implementing the accepted Verification Contract v0 repository-level comparison and change-set validation, rule evaluation, exception application, and evidence/report construction. This does not add a user-facing command, Git collection, or task-envelope behavior.
- `pakemin check` command for repository-level verification of a Git change set, together with the internal Git comparison and change collector. It prints a deterministic report or diagnostic envelope, requires explicit comparison flags, and does not claim task-authority compliance.

### Changed

- Default adapter generation now creates only the primary `AGENTS.md`; optional compatibility adapters are generated explicitly with `--only`. Existing adapter files are never removed and never overwritten without `--force`.
- Documentation now describes the planned governance direction, layered authority, primary adapter profile, and separate versioning boundaries.

### Fixed

- `pakemin <command> --help` and `-h` print the CLI help instead of executing the command.
- `pakemin check` returns the same clear target-path errors as the other commands instead of a bare loading failure.
- `pakemin check` rejects unknown options and extra arguments with clear errors instead of silently ignoring them.
- Completed pre-release Governance Schema v0 loader and load-time validator conformance remediation.
- Hardened the internal actual-path resolver boundary and completed its pre-release acceptance coverage; no public verification command is added.
- Finalized pre-release resolver provenance, exact-exception, array-integrity, and acceptance-coverage hardening; no public verification command is added.
- Load-time and resolver exception-path validation now share one exact-path predicate, so pattern-only exception paths are rejected consistently; no public verification command is added.

## [0.1.2] - 2026-08-03

### Added

- First-time user tutorial walking through install, `init`, adapter generation, validation, and the first useful edit in `.ai`
- `CONTRIBUTING.md` with local setup, checks, branch policy, and pull request expectations

### Changed

- Removed duplicate legacy example documents from the reference repository so each concept has one canonical example
- Refreshed documentation wording to match the released `0.1.1` state
- Added a mandatory documentation consistency review to the release checklist
- The npm package now includes `docs`, `examples`, `CONTRIBUTING.md`, and `CHANGELOG.md` so README and documentation links work for npm and tarball users
- Expanded the first-time user tutorial with a Node.js prerequisite, install troubleshooting, representative command output, a language-presets pointer, and a closing step on committing project knowledge
- Corrected the roadmap's Milestone 7 statuses and synced the package metadata documentation with the packaged `files` list

### Fixed

- `pakemin validate <missing-path>` now returns a clear "target path does not exist" error instead of a list of misleading "missing" errors

## [0.1.1] - 2026-08-03

### Fixed

- **Boolean flags now recognized when given explicit values** (most safety-relevant): `--dry-run=true`, `--force=false`, and similar forms are now correctly parsed. Note: boolean flags are still recognized by presence, not by their literal value — `--force=false` still enables force; omit the flag to disable it.
- Preset auto-detection no longer discards explicitly specified IDs when using `--preset=auto,<id>`
- Added warnings for empty or whitespace-only values on `--preset` and `--only` options
- Clear error messages for non-directory and dangling symlink target paths instead of raw Node.js errors
- Markdown link validation no longer reports false positives for valid files with query strings or hash anchors

## [0.1.0] - 2026-08-02

### Added

- Initial public preview release with minimal CLI (`init`, `validate`, `adapters list/generate`, `doctor`)

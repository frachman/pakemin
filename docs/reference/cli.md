# CLI

## Purpose

The Pakemin CLI provides minimal local tooling for initializing portable-core files, validating documentation, generating thin adapters, verifying Git change sets against repository governance, and checking the local project environment.

## Installation

Install from npm:

```text
npm install -g pakemin
pakemin --help
```

For local development, run the CLI from a checkout:

```text
node ./bin/pakemin.js --help
node . --help
```

From another project, point Node at the Pakemin checkout:

```text
cd /path/to/your-project
node /path/to/pakemin init
```

Pakemin uses `0.x` versions before v1.0. Minor releases may add or adjust pre-1.0 behavior; patch releases should be compatible fixes.

Boolean flags such as `--force`, `--dry-run`, `--links-only`, and `--adapters` are enabled by presence. They do not support `--flag=false` to disable; omit the flag instead.

An option value is everything after the first `=`, so a value can contain `=` itself. For example, `--target=feature=one` selects the revision `feature=one`.

Command target paths must be directories. `pakemin init <missing-dir>` creates the missing target directory; it is the only command that creates a missing target. `pakemin validate <missing-path>`, `pakemin check <missing-path>`, and `pakemin doctor <missing-path>` return a clear missing-target error instead, and all commands return a clear error when the target path exists as a file.

Run `pakemin <command> --help` (or `-h`) to print the CLI help instead of executing the command.

## Commands

```text
pakemin init [path] [--force] [--dry-run] [--preset=<id>]
```

Creates a `.ai` portable core with category `README.md` files and compact starter documents for context, memory, rules, workflows, and templates. Existing files are not overwritten unless `--force` is provided.

Default `init` may report detected stacks and suggest preset commands. It does not apply language-specific presets unless `--preset` is provided.

Use `--preset=auto` to explicitly apply presets for detected stacks. Use `--preset=auto,<id>` to combine detected presets with explicitly listed presets.

If `--preset`, `--preset=`, or a blank `--preset` value is provided, Pakemin prints a warning and continues without applying language presets.

```text
pakemin validate [path] [--links-only] [--adapters]
```

Checks for `.ai/README.md`, required category navigation files, required starter documents, core headings, broken relative Markdown links, and Pakemin ADR filename conventions. If `.ai/pakemin.yaml` exists, `validate` also checks it and its includes.

**Manifest.** `validate` uses the same code and error codes as `check`, but exits `1` where `check` exits `3` or `4`. The output starts with one of these lines:

| Line | Meaning |
| --- | --- |
| `Checked .ai/pakemin.yaml` | The manifest and its includes were checked. Any problems follow as `error:` lines. |
| ``No .ai/pakemin.yaml found; rules for `pakemin check` were not checked`` | The project has no `.ai/pakemin.yaml` file. A file named `pakemin.yml`, for example, does not count as the manifest, and validation still passes. |

`validate` reads the files on disk, and `check` reads commits. A valid result can therefore still be followed by an error in `check`:

- `validate` does not notice that a manifest or include was never added to Git, or that the committed version differs from the one on disk.
- On macOS and Windows, an include named `Rules.yaml` can find `rules.yaml` on disk, but not in a commit.
- `validate` does not compare scopes with your files. If two scopes match the same file and neither is the parent of the other, such as `src/**` and `src/app/**`, `validate` passes. `check` exits `3` with `ambiguous-scope-match` when that file changes.
- `validate` follows a symlink in the path you give it. `check` exits `4` if the symlink is inside the repository.

Both commands treat rules inside a submodule as missing because the repository commit does not contain them.

To test the committed manifest, run `pakemin check --baseline=HEAD --target=HEAD`.

**Manifests in subfolders.** In a Git repository, `validate` also prints a warning when:

- a subfolder has its own manifest, because a check of the validated folder does not read it. This warning appears only if the validated folder has a manifest too;
- a manifest in a subfolder, or one of its includes, is invalid. The warning shows the file and the error code;
- a pattern in a subfolder's manifest matches no files relative to the Git root, but matches files when the subfolder path is added. For example, `src/**` in `packages/app/.ai/pakemin.yaml` should probably be `packages/app/src/**`.

These warnings cannot be turned off and do not affect the exit code. Ignored files and submodules are skipped. `validate` does not warn about patterns in a manifest at the Git root. If a pattern in a subfolder's manifest has more than two `**` segments, or more than two `*` in one segment, `validate` does not compare that manifest's patterns with files, because this could take minutes. In that case, it also does not detect exceptions outside their scope in that manifest.

In these cases, `validate` does not print a warning:

- The `.ai` folder of the subfolder is a symlink or a submodule.
- The path of an exception omits the subfolder path.
- Git is not installed, or the project is not in a Git repository. `validate` then skips all warnings about subfolders and does not say so.

If a subfolder was replaced on disk by a symlink to a location outside the project, `validate` reads the manifest at that location. Its messages may include field names from that file.

**Time limit in CI.** `validate` has no time limit. It can take minutes if the main manifest combines exceptions with scope patterns that have many `*` or `**`, if a manifest has thousands of scopes and exceptions, or if folders are nested hundreds of levels deep. Set `timeout-minutes` for the job that runs it.

Prints a warning when `.ai/context/project.md` still contains only the starter template that `pakemin init` creates, with or without a preset. Filling in only `Status:`, `Owner:`, or `Updated:` does not clear the warning; changing the body does. The warning does not affect the exit code, and Pakemin does not judge the quality or completeness of the content. Other starter documents are not checked for this.

When a target project contains `docs/adr`, ADR files must use the public Pakemin filename convention:

```text
0001-kebab-case.md
```

Use `--links-only` when validating documentation that is not itself a Pakemin-compatible project. It skips the portable-core checks, including the manifest and the starter template warning.

Use `--adapters` to require the primary default adapter and verify that it points to `.ai/README.md`. Existing optional compatibility adapters are also checked when present.

```text
pakemin check [path] --baseline=<revision> (--target=<revision> | --working-tree)
```

Verifies a Git change set against repository governance and prints a deterministic [Verification Contract v1](../architecture/verification-contract-v1.md) report. `--baseline` is required. Choose exactly one target form:

- `--target=<revision>` compares two commits and sets `reproducible: true`. The report does not depend on what is checked out or uncommitted.
- `--working-tree` compares the baseline with the current working tree and sets `reproducible: false`. `--target=working-tree` means the same, so a branch or tag named `working-tree` needs its full name, such as `--target=refs/heads/working-tree`.

Supplying both target forms, or neither, is a runtime `invalid-comparison` error. Unknown options and extra arguments are rejected with the same error instead of being silently ignored; use the `=` form for option values, for example `--baseline=main`. There are no silent defaults.

**Which folder is verified.** `[path]` can be a subfolder with its own `.ai/pakemin.yaml`. Pakemin uses the path as written. It exits `4` if the path goes through a symlink inside the repository or into another Git repository, including a submodule. With `--target`, this is decided from the two commits, not from the checkout. Symlinks above the repository root work, but the folder they lead to follows the same rule. To verify a submodule, run the check from inside it.

**Which changes are evaluated.** Patterns start at the Git root, also in a manifest inside a subfolder: use `packages/app/src/**`, not `src/**`. `check packages/app` reads the manifest in that folder but still evaluates the changes in the whole repository. A check from the root does not read manifests inside packages and does not report them. See [Use Pakemin in a Monorepo](../getting-started/monorepo.md).

**Where rules come from.** `check` reads `.ai/pakemin.yaml` and its includes from the baseline commit, for both target forms. A rule change therefore applies to changes that start from a baseline containing it, not to the change that makes it. The target's governance is validated, and an invalid or missing manifest there exits `3`. See the [tutorial](../getting-started/tutorial.md) for trying new rules locally.

**Which baseline is accepted.** The baseline must be an ancestor of the target, or of `HEAD` with `--working-tree`. Otherwise `check` exits `4`. Pakemin does not calculate a merge base. For a local check of a branch, pass the output of `git merge-base <base> <target>`, for example `git fetch origin`, then `pakemin check --baseline=$(git merge-base origin/main HEAD) --working-tree`. If `origin/main` does not exist, `check` exits `4` with `--baseline requires a value`. Use a local `main` only in a repository without a remote: one that is behind can make a violation pass. In a fork, use the remote of the original repository, such as `upstream`, instead of `origin`. `--baseline=HEAD --working-tree` covers only uncommitted changes: a violation that is already committed passes. For CI, follow the [CI guide](../getting-started/ci.md) instead.

**First manifest.** When only the target has a manifest, `check` exits `3` with `manifest-not-in-baseline` and also reports errors in the new manifest. A maintainer reviews and merges it first.

**Untracked files.** New files are not evaluated until they are staged with `git add`. A manifest, include, or governance symlink that is not in the Git index stops a `--working-tree` check with `governance-file-untracked` and exit `3`.

**Submodules.** A submodule is one changed path; Pakemin does not list the files inside it. An added, removed, or updated submodule is always listed, even if `.gitmodules` or Git configuration tells Git to ignore it. With `--working-tree`, uncommitted edits to tracked files inside a submodule also mark it as modified, while untracked files inside it do not.

**Local settings.** With `--working-tree`, files marked `assume-unchanged` or `skip-worktree` in Git can hide edits, and Git attributes can turn a rename into a deletion and an addition. Both paths are always listed, so the outcome is the same. A comparison of two commits is not affected by either.

| Exit | Meaning | Output |
| --- | --- | --- |
| `0` | `pass` | JSON report on stdout |
| `1` | `fail`: a rule was violated | JSON report on stdout |
| `2` | `requires-review`: a person must decide | JSON report on stdout |
| `3` | Governance in the baseline or target is missing or invalid | JSON errors on stderr |
| `4` | The check could not run, for example an invalid baseline, a path that does not exist, or an unreadable governance file | JSON errors on stderr |

Reports contain a `notices` list that never changes the outcome or exit code:

| Notice | Meaning |
| --- | --- |
| `governance-changed` | The change edits the manifest, an include, or a governance symlink |
| `untracked-files-ignored` | `--working-tree` found untracked files that were not evaluated |

Each configuration error has a `revision` of `baseline` or `target`, a source location, and a `message` with the next step where one applies. Reports keep `verificationMode: "repository"` and never claim task-authority compliance.

### Limits

Rules match the paths that Git records as changed. The check does not detect these cases:

- **Symlinked folders and submodules.** Changing a symlink or submodule lists only its own path, not the files reached through it. If `vendor` is a submodule, a rule for `vendor/src/**` does not see an update. Write a rule for `vendor` itself. A pattern such as `docs/**` also matches `docs`, so allowing it also allows a change that replaces the folder with a symlink or submodule.
- **The folder you start in.** The shell follows symlinks and enters submodules before Pakemin starts, so `cd app && pakemin check` verifies whatever `app` is in the checkout. To detect a replaced folder, start at the repository root and run `pakemin check app`.
- **Letter case.** Patterns are case-sensitive. `Locked/a.txt` does not match `locked/**`, although both are the same file on many macOS and Windows systems.
- **Deleted or moved tests.** A rule that requires a change under `test/**` is also satisfied by deleting or moving a file there, or by adding a symlink there.

Git can run programs that `.git/config` names while Pakemin reads the repository, such as Git LFS filters or a command that downloads missing files. Do not run Pakemin in a repository whose `.git` folder comes from someone you do not trust, for example in a downloaded archive.

```text
pakemin adapters list [path]
```

Lists each adapter's role (primary or optional), file status, and path.

```text
pakemin adapters generate [path] [--force] [--dry-run] [--only=agents,claude]
```

Generates the primary `AGENTS.md` adapter by default. Claude, Gemini, Cursor, and GitHub Copilot adapters remain available through explicit `--only` selection. Existing adapter files are not overwritten unless `--force` is provided.

Use `--only` with comma-separated adapter IDs to generate a subset.

If `--only`, `--only=`, or a blank `--only` value is provided, Pakemin prints a warning and generates the default adapter profile.

```text
pakemin doctor [path]
```

Prints local environment and project checks.

## Boundaries

The CLI does not define a schema, publish a package, install plugins, fetch shared frameworks, or contact vendor APIs.

Language-aware detection is advisory by default. Presets are applied only when explicitly requested.

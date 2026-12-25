# ADR-0015: Governance Revision and Comparison Base

- Status: Accepted
- Date: 2026-12-25
- Decision owners: Farandy Rachman

## Context

`pakemin check` compares two Git states, but v0.2.2 reads `.ai/pakemin.yaml` and its includes from the files on disk. Verification Contract v0 does not say which revision supplies the rules. Four problems affect the result:

- **A change can rewrite the rules that judge it.** Removing a rule in the same change set turns `fail` into `pass`. A review rule that covers the manifest can be removed in the same way.
- **The report does not identify its rules.** The same baseline and target commits can produce `fail` or `pass` depending on uncommitted files, and both reports say `reproducible: true`. This conflicts with [ADR-0013](0013-declarative-governance-schema.md), which requires identical committed inputs to resolve to identical governance.
- **A diverged baseline mixes in unrelated changes.** `check` diffs the two commits directly. If the baseline branch moved ahead, its own changes appear reversed in the diff. A trial on real project history showed a source change without tests satisfying a test rule, because the baseline branch had changed test files.
- **The checked change can hide parts of its own diff.** Git honors `ignore = all` in a committed `.gitmodules`. In v0.2.2, a change can add a submodule at a forbidden path and hide it from the change set this way.

Untracked files are a related gap. `--working-tree` skips them without saying so, and the closed v0 report has no place to mention it.

[ADR-0014](0014-least-change-verification.md) expects a future task envelope to bind a baseline revision and effective governance. That binding needs a fixed source of rules, so this decision comes first.

## Decision

### Rules come from the baseline commit

`check` reads the manifest and its includes from Git objects at the resolved baseline commit, never from the working tree or the target. This applies to `--target` and `--working-tree`. Governance Schema v0 path and symlink containment rules are resolved inside that commit's tree. Blobs are read without Git filters or text conversion, and Git replacement objects are disabled for every Git command, so a commit ID always identifies the same rules.

The target's governance is loaded and validated but does not affect rule evaluation. If it is missing or invalid, `check` stops with exit `3`, so a change cannot leave the next baseline without usable governance. Rule changes, stricter or looser, take effect for changes that start from a baseline containing them.

There is no option to read rules from anywhere else.

### Repository configuration cannot hide changes

The change set MUST NOT depend on configuration supplied by the checkout or the local user. The collector uses fixed diff options and overrides submodule ignore settings, so an added, changed, or removed submodule is always listed. This fix does not depend on the rest of this ADR and can ship earlier as a patch.

### Adding the first manifest needs a human decision

When the baseline has no manifest, `check` exits `3` and emits no governance outcome. It never falls back to the target's rules, because choosing an older baseline would then bypass the current ones.

The diagnostic distinguishes two cases: no manifest in either state (`missing-manifest`), and a manifest only in the target (`manifest-not-in-baseline`). In the second case, validation errors in the new manifest are reported too. A maintainer reviews and merges the first manifest, then makes the check required. Pull requests that are already open need a new event after that merge, because a rerun uses the old merge commit.

If the check is already required, adding the first manifest, repairing an invalid baseline manifest, or removing Pakemin needs an administrator to bypass the check once, record why, and restore the protection.

### The baseline must be an ancestor

The baseline commit MUST be an ancestor of the target commit, or of `HEAD` with `--working-tree`. Equal commits are allowed. Otherwise `check` exits `4` with `invalid-comparison`, and the message suggests `git merge-base <baseline> <target>` for local use only. For CI, it points to the CI guide instead.

Pakemin does not compute the merge base itself. One explicit commit therefore supplies both the rules and the diff base.

A merge base is not a safe CI baseline. The branch author controls where the branch starts, so an old starting point brings old rules with it.

In a shallow clone, missing history can make a real ancestor look unrelated. `check` still stops, and the message says that the clone is shallow and more history may be needed.

Ancestry is necessary but not sufficient. An older ancestor can still include unrelated changes and older rules, and a baseline that is too recent hides earlier commits in the same branch.

### CI must take the baseline from the platform

| Event | Baseline | Condition |
| --- | --- | --- |
| `pull_request` | `HEAD^1` | `HEAD` is the platform's merge commit. The workflow verifies that `HEAD^2` equals the pull request's head commit before running `check`. |
| `push` | The event's previous commit | Detects problems after the fact; it is not a gate. New branches and force pushes need separate handling. |
| Merge queue | Not supported yet | `HEAD^1` can miss commits, depending on the merge method. Needs a tested baseline first. |
| `pull_request_target` | Not supported | The default checkout is not the proposed change. |

On an ordinary branch commit, `HEAD^1` checks only the last commit and can miss an earlier violation. A result can also become outdated when the base branch moves on, so repositories should require branches to be up to date before merging.

### Local use keeps the same rule

A user who edits the manifest and runs `check --baseline=HEAD --working-tree` sees the edit listed as a change, results from the committed rules, and a `governance-changed` notice. If the edited manifest is invalid, the exit code is `3`.

Trying new rules requires a local commit, which does not need to be pushed. Commit only the governance files, then check the remaining uncommitted work:

```text
git commit -m "Try governance rules" .ai/pakemin.yaml
pakemin check --baseline=HEAD --working-tree
git reset --soft HEAD^
```

A new manifest or include must be staged with `git add` first. The last command removes the trial commit and keeps the edits.

### Contract v1 carries both changes

These semantics change what `pass` means, so reports and diagnostics use `contractVersion: "1"`. Governance Schema v0 rule and path semantics, `verificationMode`, outcomes, and exit code meanings stay the same.

Contract v1 defines `comparison.baseline` as the revision of both the rules and the diff base. It adds one required top-level report field, `notices`, an ordered array that is empty when there is nothing to report:

| Code | When | Content |
| --- | --- | --- |
| `governance-changed` | The manifest or an include differs between the baseline and the target | Affected governance paths, including a symlink and its destination |
| `untracked-files-ignored` | `--working-tree` finds untracked files that Git does not ignore | Their repository-relative paths |

Notices never change the outcome or exit code. `untracked-files-ignored` does not apply to commit comparisons. Configuration errors also state whether they came from the `baseline` or the `target`. Exact field shapes belong in the Contract v1 specification.

## Trust Boundary

This decision prevents a change from choosing its own rules when the baseline is chosen independently. It does not cover the following:

- **Whoever chooses the baseline chooses the rules.** In CI, the baseline must come from the platform, not from the change.
- **A change can alter how the check runs.** It can edit the workflow, add another job with the same name, or change a local script or action that the workflow calls. These files need separate protection, such as code owner review enforced by branch rules.
- **A change can replace the CLI.** If the workflow runs Pakemin from the project's dependencies, the change can alter the version or the program. CI must pin the CLI version outside the project and install it before checking out the change, as the documented workflow does.
- **Two changes can do what one cannot.** One merged change can loosen a rule and the next can rely on it. Required code owner review of `.ai/` and the workflow files is the actual gate; the `governance-changed` notice is not, and is easy to miss on a passing job. The documented example rule should use `changed-path-requires-review` for `.ai/pakemin.yaml` and `.ai/governance/**`. A pattern for all of `.ai/` would also require review for routine updates to project memory. Governance files stored elsewhere must be added to the rule.
- **A local result is advice.** A local user controls the repository, the baseline, and the CLI.

## Consequences

### Effect on v0.2.2 users

| Situation | v0.2.2 | After this decision |
| --- | --- | --- |
| The documented pull request workflow, rules unchanged | Rules from the merge result | Same outcome |
| A change loosens a rule and breaks the old one | Can pass | Fails under the old rule |
| A change adds a rule and must satisfy it immediately | New rule applies | New rule applies from the next change |
| The first manifest is added in a pull request | Evaluated with its own rules | Exit `3`; a maintainer decides |
| The manifest is not committed yet | Evaluated | Exit `3` |
| The baseline is the tip of a branch that moved ahead | Unrelated changes are mixed in | Exit `4` with guidance |
| A tool requires `contractVersion: "0"` or the exact v0 fields | Works | Must accept version `1` and `notices` |

The change needs a minor release with migration notes. It is not suitable for a patch release.

Reading from Git objects adds a second loading path that must match the filesystem loader. Files stored through Git filters are read as committed, so a manifest kept in Git LFS is not supported. A manifest inside a submodule is not part of the baseline commit either, so an `.ai` submodule that works in v0.2.2 will exit `3`.

### Documents to update with the implementation

Code and documentation change in one pull request. It must cover:

- `README.md`: Quick Start, limits of `check`, exit codes, and the CI section.
- `docs/architecture/verification-contract-v1.md`: new normative contract. Mark `verification-contract-v0.md` as superseded and update `docs/architecture/README.md`.
- `docs/reference/governance-schema-v0.md`: source revision, symlinks inside a commit, and diagnostic codes.
- `docs/reference/cli.md`: baseline rules, ancestry, notices, and diagnostics.
- `docs/getting-started/ci.md`: first manifest and bypass procedure, supported events, merge commit verification, CLI pinning, up-to-date branches, exit codes, and shallow clones.
- `docs/getting-started/tutorial.md` and `docs/getting-started/overview.md`: commit rules before checking against them.
- `docs/architecture/rule-model.md`, `docs/architecture/portable-core.md`, and `docs/development/testing.md`: contract references and conformance coverage.
- `docs/adr/README.md`, `docs/development/roadmap.md`, and `CHANGELOG.md`: status, contract version, and migration notes.
- CLI help text and `scripts/smoke-tarball.sh`: confirm they match the new behavior.

Before review, search the whole repository for `contractVersion`, "checked-out files", and "untracked", and run every documented command.

### Acceptance tests

| # | Setup | Expected result |
| --- | --- | --- |
| 1 | Same baseline and target, with different checkouts and uncommitted manifests | Identical reports |
| 2 | The target removes a rule that its change breaks | `fail`, exit `1`, `governance-changed` notice |
| 3 | The target removes a review rule covering the manifest | `requires-review`, exit `2` |
| 4 | The target adds a stricter rule that its change breaks | The new rule is not evaluated; it applies from the next baseline |
| 5 | The manifest exists only in the target | Exit `3`, `manifest-not-in-baseline`, no outcome |
| 6 | No manifest in either state | Exit `3`, `missing-manifest` |
| 7 | The target's manifest is invalid or deleted | Exit `3`, error attributed to the target |
| 8 | The baseline's manifest is invalid and the target repairs it | Exit `3`, error attributed to the baseline |
| 9 | An include changes while the manifest does not | Baseline include is used; `governance-changed` names the include |
| 10 | The baseline is on a diverged branch | Exit `4`, `invalid-comparison`; merge-base advice is marked as local only |
| 11 | A depth-2 clone of a pull request merge commit, using `HEAD^1` | Governance outcome is produced |
| 12 | A shallow clone lacks the history between two commits | Exit `4`; the message says the clone is shallow |
| 13 | An uncommitted manifest edit with `--working-tree` | Committed rules apply; `governance-changed` notice |
| 14 | The local trial commands in this ADR | New rules apply to the remaining changes; the reset keeps all edits |
| 15 | An untracked source file with `--working-tree` | Outcome unchanged; the path is listed in `untracked-files-ignored` |
| 16 | An ignored untracked file | No notice |
| 17 | A symlinked manifest inside `.ai` and one that escapes it, both committed | The first loads from the commit; the second exits `3` |
| 18 | The documented GitHub Actions workflow on real pull requests | Compliant passes, violating fails, first manifest exits `3` |
| 19 | A change adds a submodule at a forbidden path and sets `ignore = all` in `.gitmodules` | The submodule is listed; `fail`, exit `1` |
| 20 | A replacement object exists for the baseline commit | The original commit's rules apply |
| 21 | A branch starts before a rule was added, and is checked through the pull request merge commit | The current rule applies |
| 22 | The CI workflow runs where `HEAD^2` is not the pull request head | The workflow stops before `check` |
| 23 | A symlinked manifest's destination changes | `governance-changed` lists the symlink and its destination |

## Alternatives Considered

**Read rules from the target** keeps v0.2.2 behavior. Rejected because a change can then approve itself.

**Require both baseline and target rules to pass** applies stricter rules immediately. Rejected because the same rule ID could need two evaluations, and results would be harder to explain.

**Fall back to the target when the baseline has no manifest** makes adoption smoother. Rejected because an old baseline would become a bypass.

**Compute the merge base automatically** is convenient. Rejected because the report would use a commit the user did not name, and rules could come from a different revision than expected.

**Make every governance change return `requires-review`** makes edits harder to miss. Rejected because approval does not change exit `2`, so a required check would block every rule change. Repositories can opt in with a review rule.

**Only document the merge-base requirement** avoids a new error. Rejected because the failure is silent and can hide a violation.

**Add an option to preview uncommitted rules** avoids the trial commit. Rejected for now because it adds a second rule source that a CI workflow could select by mistake. Reconsider it if users report that trial commits get in the way.

**Treat untracked files as added changes** closes the gap more strictly. Rejected because unrelated local files would cause failures, and the change set would no longer be a Git diff.

**Defer the untracked notice** keeps Contract v1 smaller. Rejected because a closed report would need another contract version soon after.

**Amend Contract v0 in place** avoids a version change. Rejected because two meanings of `pass` would share one version.

## Non-Decisions

This ADR does not define a task envelope, approval storage, a trusted source for task authority, organization governance, the exact Contract v1 field shapes, or a merge queue baseline. Three existing behaviors stay unchanged and need separate decisions: running `check` on a subdirectory matches paths from the Git root, file type changes exit `4`, and very large diffs can exit `4` without a clear reason. It does not commit to a release number or date.

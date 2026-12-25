# Verification Contract v1

- Status: Normative specification
- Contract version: 1
- Governance schema version: 0
- Supersedes: [Verification Contract v0](verification-contract-v0.md)
- Implementation status: Implemented by `pakemin check` in v0.3.0. Earlier versions emit contract version `"0"`.

This is the provider-neutral post-flight contract for Verifiable Changes. It is derived from [ADR-0014](../adr/0014-least-change-verification.md), [ADR-0015](../adr/0015-governance-revision-and-comparison-base.md), and [Governance Schema v0](../reference/governance-schema-v0.md). It is not an agent runtime, approval system, static-analysis engine, or LLM judgment layer.

## Changes from Contract v0

- `comparison.baseline` identifies both the diff base and the source of the rules. The baseline must be an ancestor of the target.
- The target's governance is validated but never used to evaluate rules.
- Reports have one new required field, `notices`.
- Every configuration error has two new required fields, `revision` and `message`.
- New diagnostic codes: `manifest-not-in-baseline` and `governance-file-untracked` (configuration), and `governance-read-failed` (runtime).
- Rule evaluation, evidence, reason codes, outcomes, and exit code meanings are unchanged.
- Some failures move to the exit code that matches their meaning. A path to verify that does not exist or is not a directory, and a governance file that cannot be read, exited `1` with plain text in v0.2.x. They now exit `4` with the runtime envelope.

## Normative Language and Mode

MUST and MUST NOT are mandatory. SHOULD and SHOULD NOT are recommended unless a documented reason justifies deviation. MAY is optional.

Contract v1 supports repository-level verification only. Every governance report MUST contain `"verificationMode": "repository"`. A repository-mode `pass` means the observed change set satisfies applicable repository governance; it does not mean a change stayed within authority declared for a task. Absence of a task envelope is not a failure and does not disable repository checks. A v1 report MUST NOT include `taskAuthority`, an equivalent claim, or a provisional task-envelope shape.

## Normalized Inputs

Verification is a pure function of the baseline's successfully loaded and resolved Governance Schema v0 configuration, a normalized comparison descriptor, an ordered normalized change set, the notices, and effective scopes, rules, exceptions, and provenance resolved for each change-side path. Identical normalized inputs MUST produce identical evaluations, evidence, notices, ordering, outcome, and process exit code.

### Comparison

```json
{"source":"git","baseline":"<commit>","target":"<commit>","reproducible":true}
```

`source` MUST be `git`. `baseline` MUST be a full commit ID. `target` MUST be a full commit ID with `reproducible: true`, or `working-tree` with `reproducible: false`. Each supplied revision MUST be resolved once, and the resolved commit used for every later step. Examples in this document shorten commit IDs.

`baseline` is the revision of both the rules and the diff base. It MUST be an ancestor of the target commit, or of `HEAD` for a working-tree target. Equal commits are allowed. Otherwise verification stops with `invalid-comparison`. An implementation MUST NOT compute or substitute another baseline. When the repository is shallow, the message MUST say that missing history can cause this error.

For two commits, the report MUST NOT depend on the checked-out revision, uncommitted files, or the index. Replacement objects and grafts MUST NOT affect which commits, files, or ancestry are read. This contract does not prescribe Git commands or CLI flags.

### Verified Root

The verified root is the repository root or a folder below it. The Git root and the verified root's path inside it MUST be determined from the path as written, relative to the directory where the check starts. Symlinks above the Git root MAY be followed, but only until the path reaches the Git root: a symlink outside the repository can lead to one inside it, and that one is below the Git root. The starting directory itself is the one the operating system reports, after any symlinks. If the starting directory's own repository contains the path, that repository is used.

Verification MUST stop with `invalid-comparison` when any part of the path below the Git root is a symlink or another Git repository, including a submodule. For two commits, this MUST be decided from both commits and not from the files on disk; the path MUST be a directory in at least one of them. For a working-tree target, it is decided from the baseline commit and the files on disk.

Without this rule, a change can replace the verified folder with a symlink or submodule, and the check reads other governance than the baseline has at that path.

### Governance Revisions

Rules MUST be loaded from the baseline commit. They MUST NOT be loaded from the target, the working tree, or the index, and there is no fallback when the baseline has none.

| Source | Loaded from | Used for |
| --- | --- | --- |
| Baseline | The baseline commit | Rule evaluation |
| Target commit | The target commit | Validation and notices |
| Working-tree target | Files on disk, subject to [Untracked Governance Files](#untracked-governance-files) | Validation and notices |

Files in a commit are read as stored, without Git filters, line-ending conversion, or text conversion. Governance Schema v0 containment, symlink, and regular-file rules apply inside that commit's tree. A symlink is resolved from its stored target and MUST NOT be followed on disk. An absolute symlink target is always outside, for a working-tree target as well, because it names a place on one machine. Path names are case-sensitive. A submodule is not a directory in the commit, so `.ai` as a submodule is `invalid-governance-root`.

Validation covers both revisions and all of the following:

1. Governance Schema v0 source loading and load-time validation.
2. Resolution of every declared exception path, as for an empty requested path set. This rejects `exception-outside-scope` before it reaches a baseline, where it would stop every later verification.

If either revision fails, verification stops with exit `3`. A target error is reported even when the change does not touch governance files. The target's scopes are not resolved against the changed paths, so a target that makes a changed path ambiguous is reported only when it becomes the baseline.

A revision has no manifest when `.ai/pakemin.yaml` is absent, when `.ai` is absent, or when the verified root does not exist as a directory in that commit. The last two are common in a baseline from before Pakemin was adopted. None of them is `invalid-governance-root`, which applies only when `.ai` exists but is not a usable directory.

| Baseline | Target | Result |
| --- | --- | --- |
| No manifest | No manifest | `missing-manifest` for the baseline |
| No manifest | Manifest exists | `manifest-not-in-baseline` for the baseline, plus any errors in the target |
| Valid | No manifest | `missing-manifest` for the target |
| Valid | Invalid | The target's errors |
| Invalid | Valid | The baseline's errors |
| Invalid | Invalid or no manifest | The errors of both |

### Untracked Governance Files

With a working-tree target, every file and symlink used to load the target's governance MUST have an entry in the Git index. Otherwise verification stops with `governance-file-untracked`, one error per path. This applies whether or not Git ignores the file.

Without this check, a manifest can refer to a file that exists on disk but is missing from the next commit. The current run would succeed, and every run after that commit would stop with `missing-include`. For an ignored file, the `untracked-files-ignored` notice would not mention it either.

Staging the file with `git add` is enough; a commit is not required. Git needs `git add --force` for an ignored file. The content is still read from disk, including edits that are not staged.

### Changes

Only these change kinds are supported:

| Kind | Required fields |
| --- | --- |
| `added` | `path` |
| `modified` | `path` |
| `deleted` | `path` |
| `renamed` | `oldPath`, `newPath` |

Every path MUST satisfy Governance Schema v0 canonical path rules. A rename creates independently governed sides: `oldPath` with role `source` and `newPath` with role `destination`. Other kinds create one side with role `path`. Deletion remains governed. Copies, unmerged entries, file type changes, similarity thresholds, content, line counts, and semantic diffs are outside v1. A collector MUST normalize a source to these kinds without losing path facts or stop with a runtime error; it MUST NOT silently omit an unsupported change. A supported kind with missing or extra fields, a noncanonical path, identical rename source and destination, or a duplicate normalized entry is `invalid-change-set`. Duplicate identity is `(kind, path)` for non-renames and `(kind, oldPath, newPath)` for renames; verifier input MUST NOT be silently deduplicated.

Changes sort by first canonical path bytewise (`path`, or `oldPath` for a rename), then by kind in this order: `added`, `modified`, `deleted`, `renamed`, then by `newPath` bytewise. Every path array sorts bytewise by path, then role in this order: `path`, `source`, `destination`.

The change set MUST NOT depend on configuration supplied by the checkout or the local user, including rename detection limits. For two commits, it MUST NOT depend on Git attributes or on system, user, or repository Git configuration. Rename detection can still differ between Git versions, and Git attributes can affect it for a working-tree target. This only decides whether a pair of paths is one rename or a deletion and an addition; both paths are always listed, so it cannot change the outcome. A submodule is one path, and an added, updated, or removed submodule MUST always be listed.

A working-tree target relies on what Git reports for the local checkout. Index flags such as `assume-unchanged` and `skip-worktree`, and file system settings such as `core.fileMode`, can hide local edits there. They do not affect a comparison of two commits.

If Git output exceeds an implementation limit, verification MUST stop with `change-collection-failed`. A change set or notice MUST NOT be shortened, and the message MUST name the limit that was exceeded.

## Resolution and Applicability

Verification has three stages: Loaded (configuration is valid), Resolved (effective scopes, rules, and exceptions are determined for actual change-side paths), and Evaluated (a resolved rule is triggered or otherwise applicable and receives a state). An untriggered rule is omitted from `evaluations`; it is not `satisfied`, `skipped`, or `not-applicable`.

If an actual path resolves to `ambiguous-scope-match` or `exception-outside-scope`, verification stops with configuration exit `3`. No governance outcome is emitted from partially resolved input.

At most one evaluation exists per stable rule ID; it aggregates every relevant path fact. A rule is relevant when its scope appears in a change-side path's effective root-to-leaf scope chain.

`affectedPaths` is exact and deduplicated by `(path, role, changeKind)`: `allowed-paths` contains every change-side path relevant to its scope; `forbidden-paths` contains every relevant path matching a forbidden pattern, including exact paths waived by an exception; `changed-path-requires-changed-path` contains the union of triggering and matching required paths; and `changed-path-requires-review` contains every matching review path. A satisfied forbidden rule with no match has `affectedPaths: []`.

## Rule Evaluation

Each evaluation state is exactly `satisfied`, `violated`, or `indeterminate`.

### `allowed-paths`

Evaluate when at least one change-side path is relevant to the scope.

- `satisfied`: every relevant path matches at least one rule pattern or has an applicable exact-file exception targeting this rule.
- `violated`: one or more relevant paths neither match nor have that exception.

Report every nonmatching path. An exception waives only this rule for its exact path; other allowed rules remain independent.

### `forbidden-paths`

Evaluate when at least one change-side path is relevant to the scope.

- `satisfied`: no relevant path matches, or every match has an applicable exact-file exception targeting this rule.
- `violated`: one or more relevant paths match and are not excepted for this rule.

Report every unexcepted match. An excepted match remains provenance evidence.

### `changed-path-requires-changed-path`

Evaluate only when one or more relevant change-side paths match `when.changedPaths.include`.

- `satisfied`: one or more relevant change-side paths match `require.changedPaths.include`.
- `violated`: the rule is triggered and no relevant change-side path matches a required pattern.

Report all triggers and all matching required paths. This does not claim semantic coverage or a source-to-test correspondence.

### `changed-path-requires-review`

Evaluate only when one or more relevant paths match the rule's patterns. Its state is always `indeterminate`. It causes `requires-review` unless another rule is violated. Report every match and the repository-authored description when available; Pakemin MUST NOT infer approval, reviewer identity, or approval completion.

## Outcome and Exit Codes

Aggregate in this order:

1. Any `violated` evaluation produces `fail` and exit `1`.
2. Otherwise, any `indeterminate` evaluation produces `requires-review` and exit `2`.
3. Otherwise, produce `pass` and exit `0`.

An empty evaluation set after successful resolution is `pass`; the report MUST explicitly show zero evaluations. `fail` dominates `requires-review`, but every violation and review requirement remains in the report.

Configuration errors exit `3`; verifier or runtime errors exit `4`. Neither is a governance outcome. Exits `0`, `1`, and `2` MUST NOT be used for a verification that stopped without a report. Notices never change the outcome or the exit code.

### Order of Checks

Verification stops at the first step that fails and reports every error found in that step:

1. Validate the supplied arguments.
2. Resolve the revisions.
3. Check that the baseline is an ancestor.
4. Load and validate the governance of both revisions.
5. Collect changes and notices.
6. Resolve and evaluate the baseline's rules for the changed paths.

A diverged baseline therefore exits `4` even if its governance is also invalid. A runtime failure in step 4, such as an unreadable file, exits `4` and takes precedence over configuration errors from the same step.

## Governance Report

For exits `0`, `1`, and `2`, the report MUST contain exactly these top-level fields:

```json
{
  "contractVersion": "1",
  "governanceSchemaVersion": "0",
  "verificationMode": "repository",
  "outcome": "pass",
  "comparison": {"source":"git","baseline":"<commit>","target":"<commit>","reproducible":true},
  "notices": [],
  "changes": [],
  "summary": {"changes":0,"evaluations":0,"satisfied":0,"violated":0,"indeterminate":0},
  "evaluations": []
}
```

`contractVersion` is the string `"1"`; `governanceSchemaVersion` is the string `"0"`; `notices` is described in [Notices](#notices); `outcome` is `pass`, `fail`, or `requires-review`. `changes` contains normalized, ordered entries with exactly `kind` and `path` for non-renames, or exactly `kind`, `oldPath`, and `newPath` for renames. `summary` contains exactly the five documented counts. `summary.changes` equals `changes.length`; `summary.evaluations` equals `evaluations.length`; each state count equals the number of evaluations with that state. Comparison objects contain exactly `source`, `baseline`, `target`, and `reproducible`; evaluation objects contain exactly the documented fields; source objects contain exactly `layer`, `document`, and `field`; and affected-path objects contain exactly `path`, `role`, and `changeKind`. Reports MUST NOT contain authoritative `exitCode`, extensions, an unscoped top-level evidence list, or natural-language rule identifiers.

Evaluations sort by effective scope depth then rule ID. Each has these fields:

```json
{
  "ruleId":"repository.source-change-requires-tests",
  "ruleType":"changed-path-requires-changed-path",
  "state":"satisfied",
  "reasonCode":"required-changed-path-present",
  "scopeId":"repository",
  "source":{"layer":"repository","document":".ai/pakemin.yaml","field":"/rules/0"},
  "affectedPaths":[{"path":"src/app.js","role":"path","changeKind":"modified"}],
  "evidence":[],
  "explanation":"Required changed path evidence is present."
}
```

`source.layer` is exactly `repository`; `document` is a canonical source file in the baseline, relative to the verified root, and `field` is an RFC 6901 JSON Pointer relative to that document. Every affected path has canonical `path`, role `path`, `source`, or `destination`, and required `changeKind`. `explanation` is deterministic text derived from state, reason code, paths, and evidence; it adds no semantics.

Evidence is rule-scoped. It has no extension fields. Allowed kinds are `allowed-match`, `allowed-miss`, `forbidden-match`, `forbidden-clear`, `required-trigger`, `required-match`, `required-missing`, `review-match`, and `exception-applied`.

| Evidence kind | Required fields | Forbidden fields |
| --- | --- | --- |
| `allowed-match`, `forbidden-match`, `required-trigger`, `required-match`, `review-match` | `kind`, `path`, `role`, `changeKind`, `pattern` | `patterns`, `exceptionId` |
| `allowed-miss`, `forbidden-clear` | `kind`, `path`, `role`, `changeKind` | `pattern`, `patterns`, `exceptionId` |
| `exception-applied` | `kind`, `path`, `role`, `changeKind`, `exceptionId` | `patterns`; `pattern` unless explicitly tied to a matched target-rule pattern |
| `required-missing` | `kind`, `patterns` | `path`, `role`, `changeKind`, `pattern`, `exceptionId` |

Evidence emits one item for every matching `(path fact, pattern)` pair for allowed matches, forbidden matches, required triggers, required matches, and review matches. It emits one miss or clear item for every relevant path fact with no corresponding pattern match, exactly one `required-missing` with sorted required patterns when none match, and one `exception-applied` for every `(path fact, exception ID)` waiver. Patterns are literal canonical governance patterns, never internal translations. Deduplicate by the full structured tuple, then sort by kind, path, role, changeKind, pattern, and exception ID bytewise with missing values first; `patterns` sort bytewise.

## Notices

`notices` is always present and is empty when there is nothing to report. Each notice contains exactly `code` and `paths`:

```json
{"code":"governance-changed","paths":[".ai/governance/rules.yaml",".ai/pakemin.yaml"]}
```

| Code | Emitted when | `paths` |
| --- | --- | --- |
| `governance-changed` | The change set contains a governance path of the baseline or the target | Those governance paths |
| `untracked-files-ignored` | A working-tree target has untracked files that Git does not ignore | Those files |

There is at most one notice per code. Notices sort by `code`, and `paths` is nonempty, unique, and sorted bytewise. Paths are relative to the Git root, like the paths in `changes`, even when the verified root is a subdirectory. Notices contain no message or severity, and no other codes are allowed.

The governance paths of a revision are its manifest, every include, every symlink followed to reach them, and every symlink destination. If `.ai` is a symlink, it is one of these paths. A rename counts when either side is a governance path. The notice reports a file change and does not judge its meaning: a changed comment is listed, and nothing says whether a rule became stricter or looser.

`untracked-files-ignored` covers the whole Git working tree and lists every file, not only directories. An untracked nested repository is one path without a trailing slash. Git decides which files are ignored, including through the user's own ignore settings. Untracked paths are not evaluated, so they do not have to be canonical governance paths. This notice MUST NOT appear for a commit target.

File names that are not valid UTF-8 MUST NOT stop verification or be merged into one entry. If an untracked path is not valid UTF-8, or starts with `"`, it is reported in quoted form: surrounded by `"`, with `\` written as `\\`, `"` as `\"`, and each byte that is not part of a well-formed UTF-8 sequence as `\` and three octal digits. All other paths are reported unchanged. This describes the string value, before JSON escaping. Different file names therefore always give different entries.

## Rule Reason Codes

| Rule type | State | Reason code |
| --- | --- | --- |
| `allowed-paths` | `satisfied` | `allowed-paths-satisfied` |
| `allowed-paths` | `violated` | `path-not-allowed` |
| `forbidden-paths` | `satisfied` | `forbidden-paths-clear` |
| `forbidden-paths` | `violated` | `forbidden-path-matched` |
| `changed-path-requires-changed-path` | `satisfied` | `required-changed-path-present` |
| `changed-path-requires-changed-path` | `violated` | `required-changed-path-missing` |
| `changed-path-requires-review` | `indeterminate` | `human-review-required` |

Exceptions affect evidence only. If every otherwise failing path is excepted, use the normal satisfied reason code plus `exception-applied` evidence.

## Process Diagnostics

Configuration and runtime errors use a separate envelope. It MUST NOT include `outcome` or `notices`, and no partial report is emitted.

### Configuration Errors

```json
{
  "contractVersion":"1",
  "errorKind":"configuration",
  "exitCode":3,
  "errors":[{
    "code":"exception-outside-scope",
    "revision":"baseline",
    "source":{"document":".ai/pakemin.yaml","field":"/exceptions/0/paths/0"},
    "path":"infra/production/app.yaml",
    "message":"baseline: .ai/pakemin.yaml /exceptions/0/paths/0: exception-outside-scope (infra/production/app.yaml). A change cannot repair the baseline's governance without a one-time maintainer bypass."
  }]
}
```

Each error contains exactly `code`, `revision`, `source`, and `message`, plus canonical `path` for the resolution-time codes `ambiguous-scope-match` and `exception-outside-scope`. `code` is a Governance Schema v0 code or one of the codes below. `revision` is `baseline` or `target`; a working-tree target also uses `target`. `source.document` is relative to the verified root.

| Code | Trigger | `source` |
| --- | --- | --- |
| `manifest-not-in-baseline` | The baseline has no manifest and the target has one. Reported instead of `missing-manifest`, with `revision: "baseline"`. | `.ai/pakemin.yaml`, field `""` |
| `governance-file-untracked` | A file or symlink used by a working-tree target's governance is not in the Git index. | That path, field `""` |

Baseline errors come first, then target errors. Within each revision, ordering follows Governance Schema v0.

`message` is deterministic text for people. Tools MUST NOT parse it. It MUST include the revision, document, field when it is not empty, code, and path when there is one. It MUST also say what to do next in these cases:

- **An error in the baseline's governance:** the baseline cannot be repaired by a change without a one-time maintainer bypass.
- **`ambiguous-scope-match` for a changed path:** the scopes can be repaired in a separate change that does not touch that path, so no bypass is needed.
- **`manifest-not-in-baseline`:** a maintainer must review and merge the first manifest before the check can evaluate changes.
- **`governance-file-untracked`:** stage the file with `git add`, using `--force` if Git ignores it.

### Runtime Errors

```json
{
  "contractVersion":"1",
  "errorKind":"runtime",
  "exitCode":4,
  "errors":[{"code":"invalid-comparison","message":"baseline a1 is not an ancestor of target b2. For a local check, use the output of: git merge-base a1 b2. In CI, follow https://github.com/frachman/pakemin/blob/master/docs/getting-started/ci.md instead."}]
}
```

Each error contains exactly `code` and a deterministic `message`. Errors sort by code, then message. The runtime catalog is closed:

| Code | Trigger |
| --- | --- |
| `invalid-comparison` | A comparison argument is missing or invalid, the path to verify does not exist, is not a directory, or is rejected by [Verified Root](#verified-root), a revision does not resolve, or the baseline is not an ancestor |
| `governance-read-failed` | A governance file exists but cannot be read, such as a permission error or a missing Git object |
| `change-collection-failed` | Git changes or untracked files cannot be obtained completely, or the path is not in a Git working tree |
| `unsupported-change-kind` | Git reports a change outside the supported kinds |
| `invalid-change-set` | A supported entry is malformed or duplicated |
| `internal-error` | Any other failure during verification |

For a diverged baseline, the message MUST suggest a merge base for local use only and point to the CI guide for CI use. Optional low-level diagnostics do not change classification.

## Normative Examples

### Empty change set

`changes: []` with no notices produces summary counts of zero, `evaluations: []`, `notices: []`, outcome `pass`, and process exit `0`.

### Source and required test change

```json
{
  "contractVersion":"1",
  "governanceSchemaVersion":"0",
  "verificationMode":"repository",
  "outcome":"pass",
  "comparison":{"source":"git","baseline":"a1","target":"b2","reproducible":true},
  "notices":[],
  "changes":[{"kind":"modified","path":"src/app.js"},{"kind":"modified","path":"test/app.test.js"}],
  "summary":{"changes":2,"evaluations":1,"satisfied":1,"violated":0,"indeterminate":0},
  "evaluations":[{
    "ruleId":"repository.source-change-requires-tests",
    "ruleType":"changed-path-requires-changed-path",
    "state":"satisfied",
    "reasonCode":"required-changed-path-present",
    "scopeId":"repository",
    "source":{"layer":"repository","document":".ai/pakemin.yaml","field":"/rules/0"},
    "affectedPaths":[{"path":"src/app.js","role":"path","changeKind":"modified"},{"path":"test/app.test.js","role":"path","changeKind":"modified"}],
    "evidence":[{"kind":"required-match","path":"test/app.test.js","role":"path","changeKind":"modified","pattern":"test/**"},{"kind":"required-trigger","path":"src/app.js","role":"path","changeKind":"modified","pattern":"src/**"}],
    "explanation":"Required changed path evidence is present."
  }]
}
```

Expected exit: `0`.

### A change loosens the rule it breaks

The baseline requires a `test/**` change with every `src/**` change. The target removes that rule and changes `src/app.js` only:

```json
{
  "contractVersion":"1",
  "governanceSchemaVersion":"0",
  "verificationMode":"repository",
  "outcome":"fail",
  "comparison":{"source":"git","baseline":"a1","target":"b2","reproducible":true},
  "notices":[{"code":"governance-changed","paths":[".ai/pakemin.yaml"]}],
  "changes":[{"kind":"modified","path":".ai/pakemin.yaml"},{"kind":"modified","path":"src/app.js"}],
  "summary":{"changes":2,"evaluations":1,"satisfied":0,"violated":1,"indeterminate":0},
  "evaluations":[{
    "ruleId":"repository.source-change-requires-tests",
    "ruleType":"changed-path-requires-changed-path",
    "state":"violated",
    "reasonCode":"required-changed-path-missing",
    "scopeId":"repository",
    "source":{"layer":"repository","document":".ai/pakemin.yaml","field":"/rules/0"},
    "affectedPaths":[{"path":"src/app.js","role":"path","changeKind":"modified"}],
    "evidence":[{"kind":"required-missing","patterns":["test/**"]},{"kind":"required-trigger","path":"src/app.js","role":"path","changeKind":"modified","pattern":"src/**"}],
    "explanation":"Required changed path evidence is missing."
  }]
}
```

Expected exit: `1`.

### Governance revision fixtures

| Facts | Required result |
| --- | --- |
| The same two commits are compared from different checkouts with different uncommitted manifests. | Identical reports. |
| The target adds a rule that its own change breaks. | The new rule is not evaluated; `governance-changed`. |
| The target removes a review rule that covers the manifest. | `requires-review`, exit `2`, `governance-changed`. |
| An include changes while the manifest does not. | The baseline include is used; `governance-changed` lists the include. |
| The manifest is a symlink inside `.ai`, and only its destination changes. | `governance-changed` lists the destination. |
| The manifest is a symlink inside `.ai`, and a change points it to another file in `.ai`. | `governance-changed` lists the symlink. |
| A committed manifest symlink leaves `.ai`. | `manifest-outside-ai`, exit `3`. |
| The baseline has no `.ai`, and the target adds a valid manifest. | `manifest-not-in-baseline` for `baseline` only, exit `3`. |
| The verified root is a subdirectory that the baseline does not contain, and the target adds it with a valid manifest. | `manifest-not-in-baseline` for `baseline` only, exit `3`. |
| Neither revision has `.ai`. | `missing-manifest` for `baseline`, exit `3`. |
| `.ai` is a regular file in the baseline. | `invalid-governance-root` for `baseline`, exit `3`. |
| Only the target has a manifest, and that manifest has an unknown rule type. | `manifest-not-in-baseline` for `baseline`, then `unknown-rule-type` for `target`; exit `3`. |
| The target adds an exception outside its scope. | `exception-outside-scope` for `target`, exit `3`, even if no changed path uses it. |
| The baseline already contains that exception and the target repairs it. | `exception-outside-scope` for `baseline`, exit `3`; the message gives the location and mentions the bypass. |
| The baseline is on a diverged branch and its governance is invalid. | `invalid-comparison`, exit `4`. |
| The baseline manifest's Git object is missing. | `governance-read-failed`, exit `4`. |
| With a working-tree target, the manifest includes a new file that is not staged, ignored or not. | `governance-file-untracked` for `target`, exit `3`. |
| The same file is staged with `git add --force`. | The file is accepted; `governance-changed` lists the include and the manifest. |
| A working-tree target has `src/new.js` untracked and `dist/out.js` ignored. | `untracked-files-ignored` lists only `src/new.js`; the outcome is unchanged. |
| Two untracked files are named `x` followed by the byte `ff`, and `x` followed by the byte `fe`. | `untracked-files-ignored` lists `"x\376"` and `"x\377"`, including the quotes, in that order; the outcome is unchanged. |
| The path to verify does not exist. | `invalid-comparison`, exit `4`, runtime envelope. |
| The list of untracked files exceeds the implementation limit. | `change-collection-failed`, exit `4`, no report. |

### Other required fixtures

| Facts | Evaluation and result |
| --- | --- |
| `src/app.js` changes without a required test path. | `repository.source-change-requires-tests` is `violated` with `required-changed-path-missing`; `fail`, exit `1`. |
| `infra/production/app.yaml` changes under a matching forbidden rule. | `forbidden-paths` is `violated` with `forbidden-path-matched`; `fail`, exit `1`. |
| An exact exception waives `repository.protect-shared-ui`, but another forbidden rule matches `packages/ui/Button.tsx`. | The target rule is satisfied with `exception-applied`; the other rule is violated; `fail`, exit `1`. |
| `.github/workflows/ci.yml` changes under a review rule. | `indeterminate` with `human-review-required`; `requires-review`, exit `2`. |
| A forbidden path and review-required workflow both change. | The report retains violated and indeterminate evaluations; `fail`, exit `1`. |
| `packages/ui/Legacy.tsx` is renamed to an excepted `packages/ui/Button.tsx`. | Source and destination are separate affected paths; the destination may be excepted while the source remains independently evaluated. |
| Resolving `apps/docs/index.md` matches unrelated scopes. | Configuration diagnostic `ambiguous-scope-match`, exit `3`, no `outcome`. |
| Comparison lacks a valid baseline or target. | Runtime diagnostic `invalid-comparison`, exit `4`, no `outcome`. |

### Errata fixtures

| Facts | Required result |
| --- | --- |
| One allowed path matches `apps/**` and `apps/docs/**`. | Two `allowed-match` evidence items, one per literal pattern. |
| One forbidden path matches and has an exact exception. | Both `forbidden-match` and `exception-applied` evidence for its path fact. |
| A relevant forbidden rule has no match. | `satisfied`, `forbidden-paths-clear`, `affectedPaths: []`, and one `forbidden-clear` evidence item per relevant path. |
| Rename `src/old.js` to `src/new.js`. | Distinct affected paths with roles `source` and `destination`, each with `changeKind: "renamed"`. |
| Two identical normalized `modified` entries for `src/app.js`. | Runtime diagnostic `invalid-change-set`, exit `4`, no `outcome`. |
| A `modified` entry contains `oldPath` or a noncanonical `path`. | Runtime diagnostic `invalid-change-set`, exit `4`, no partial report. |

## Conformance

A conforming implementation MUST accept Governance Schema v0 inputs and no undocumented rule types; preserve its scope, rule, exception, and path semantics; load rules only from the baseline; validate the governance of both revisions; emit identical normalized evaluations and notices for identical inputs; never call an LLM or infer approval; never treat process errors as governance failures; never claim task-authority compliance in repository mode; preserve rule-scoped evidence and source provenance; retain violations and review requirements when fail dominates; produce specified stable array ordering; pass all normative fixtures; and remain usable without private organization governance.

Byte-for-byte JSON serialization, whitespace, and object-key order are not required; determinism applies to semantic content and specified arrays. Task-aware verification remains architecturally accepted but deferred until a task-envelope contract exists. This contract defines the report and evaluation semantics, not the command surface.

## Protecting Governance Files

This section is guidance, not a conformance requirement.

A `governance-changed` notice is easy to miss on a passing job. To require a person to review rule changes, add a review rule for the governance files:

```yaml
rules:
  - id: repository.governance-change-requires-review
    type: changed-path-requires-review
    scope: repository
    paths:
      - ".ai/pakemin.yaml"
      - ".ai/governance/**"
```

A pattern such as `.ai/**` also matches project memory, so routine updates to `.ai/memory/active.md` would require review every time.

The narrow patterns cover only the listed locations. Add every governance path outside `.ai/governance/`: each include stored elsewhere, each symlink used to reach the manifest or an include, and each symlink destination. If `.ai` is a symlink, add `.ai` and its destination. Update the list whenever an include or symlink moves. The paths in a `governance-changed` notice help to find missing entries.

The rule in the baseline decides. A change that removes this rule still requires review, but the next change does not. Required code owner review remains the actual gate.

## Moving from Contract v0

- Tools that require `contractVersion: "0"` or the exact v0 fields must accept version `1`, `notices`, and the new error fields.
- In v0.2.x, a path that does not exist or is not a directory, or a governance file that cannot be read, exited `1` with plain text. Scripts that treat exit `1` as a rule violation no longer confuse the two, but scripts that match the old text or exit code must expect exit `4` and a JSON envelope.
- With `--working-tree`, a manifest or include that is not in the Git index now stops with `governance-file-untracked` and exit `3`. In v0.2.x it was used without a warning. Stage new governance files with `git add`, or `git add --force` if Git ignores them, before running the check.
- Before upgrading, run the new version on the latest commit of the default branch:

  ```text
  pakemin check --baseline=HEAD --target=HEAD
  ```

  Exit `0` means that commit can serve as a baseline. Exit `3` lists what to repair first. Contract v0 loaded files from disk, so this can reveal problems that were hidden before, such as an include that was never committed, a path with different letter case, or a manifest stored in Git LFS.
- Repair these problems before the check is required. If a required check already stops on an invalid baseline, such as an exception outside its scope, a pull request with the repair also exits `3`. A maintainer must review the repair, bypass the check once, record why, and restore the protection.

# Run Pakemin in CI

This guide describes the required pull request gates for Contract v1. The final workflow from Nexus is pending; insert and verify it here before release:

> **Pending Nexus:** final workflow example and verified example output will be added here. No output is shown until supplied and checked against the implementation.

The first pull request that adds `.ai/pakemin.yaml` cannot be evaluated under its own rules. It exits `3` with `manifest-not-in-baseline`. A maintainer must review and merge that manifest first, then make the check required. Existing pull requests need a new event after the merge because reruns use their original merge commit. If the check is already required, a one-time administrator bypass is needed to add the first manifest or repair/remove an invalid baseline; record the reason and restore protection.

For `pull_request`, CI takes the baseline from the platform merge commit's first parent (`HEAD^1`) and verifies `HEAD^2` is the pull request head before invoking Pakemin. Keep the branch up to date with the base branch and require that condition before merging. Do not use `git merge-base` in CI: Pakemin does not compute it, and an older baseline can bring older rules. A merge-base suggestion from an error is for local diagnosis only. Push events are post-facto checks, and merge queue and `pull_request_target` baselines are not supported by the accepted ADR.

The baseline supplies both the rules and the diff base. A governance change is validated in its target but does not govern itself; its rules apply to subsequent changes once committed in the baseline. Notices such as `governance-changed` do not change the result or exit code. Keep CI's Pakemin version pinned outside the proposed change and protect workflow changes too.

| Exit | Meaning | Job result |
| --- | --- | --- |
| `0` | `pass` | Passes |
| `1` | `fail` | Fails |
| `2` | `requires-review` | Fails by default |
| `3` | Invalid/missing baseline or target governance, including first manifest | Fails |
| `4` | Runtime or invalid comparison, including non-ancestor baseline | Fails |

A review rule can narrowly cover the manifest and governance directory:

```yaml
rules:
  - id: repository.governance-change-requires-review
    type: changed-path-requires-review
    scope: repository
    paths:
      - ".ai/pakemin.yaml"
      - ".ai/governance/**"
```

Add other included governance paths and symlink paths if used. This rule requires a human decision for matching changes; enforce that decision through required Code Owner review and branch protection. The example intentionally does not cover all of `.ai/`.

`CODEOWNERS` only requests review. Require Code Owner review, dismiss stale approvals, require the Pakemin status check, and require branches to be up to date in branch protection or a ruleset. Also protect the workflow and `CODEOWNERS` files. Local ancestry advice is not a CI baseline policy.

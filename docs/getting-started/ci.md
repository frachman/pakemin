# Run Pakemin in CI

This GitHub Actions workflow checks pull requests with the platform merge commit as the target and its first parent as the baseline. It installs the pinned CLI before checkout, fetches both parents, and checks that the second parent is the pull request head.

```yaml
# .github/workflows/pakemin.yml
name: Pakemin

on:
  pull_request:

permissions:
  contents: read

jobs:
  check:
    name: Pakemin check
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: "24"
          package-manager-cache: false

      - name: Install Pakemin
        run: npm install --global --ignore-scripts pakemin@0.3.0

      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 2
          persist-credentials: false

      - name: Check pull request against governance
        env:
          PR_HEAD: ${{ github.event.pull_request.head.sha }}
        run: |
          if [ "$(git rev-parse HEAD^2)" != "$PR_HEAD" ]; then
            echo "Pull request head does not match merge commit parent" >&2
            exit 4
          fi
          pakemin check --baseline=HEAD^1 --target=HEAD
```

The baseline is `HEAD^1`, the platform merge commit's base parent. Pakemin reads rules from that commit and diffs it against the merge target. On an ordinary branch commit, `HEAD^1` covers only the latest commit and can miss earlier violations. A shallow clone that lacks required history can exit `4`. Never compute a merge-base for CI; merge-base advice is for local diagnosis only. Require branches to be up to date before merging.

The first pull request adding `.ai/pakemin.yaml` exits `3` with `manifest-not-in-baseline`. A maintainer must review and merge the manifest before making Pakemin required. Open pull requests need a new event after that merge because reruns use the original merge commit. If the check is already required, an administrator must bypass it once to add the first manifest, repair an invalid baseline, or remove Pakemin; record the reason and restore protection.

Committed rules apply to subsequent changes. The target governance is validated but does not govern its own change. Notices do not change the outcome or exit code. Exit `3` also covers unstaged governance files in a working-tree check. Exit `4` includes invalid comparisons and runtime problems such as a missing path or unreadable governance file.

By default, exit `2` (`requires-review`) fails the job. If Code Owner review is enforced for the matching paths, replace the check step's `run` body with this variant:

```yaml
        run: |
          if [ "$(git rev-parse HEAD^2)" != "$PR_HEAD" ]; then
            echo "Pull request head does not match merge commit parent" >&2
            exit 4
          fi
          code=0
          pakemin check --baseline=HEAD^1 --target=HEAD || code=$?
          if [ "$code" -eq 2 ]; then
            echo "::warning title=Pakemin::Human review required. See the report in this log."
            exit 0
          fi
          exit "$code"
```

Example review rule:

```yaml
rules:
  - id: repository.governance-change-requires-review
    type: changed-path-requires-review
    scope: repository
    paths:
      - ".ai/pakemin.yaml"
      - ".ai/governance/**"
```

Add every include path outside `.ai/governance/`, plus any symlink used to reach the manifest or include and each symlink destination. Update the rule when those paths move. `.ai/**` also matches `.ai/memory/active.md`, causing routine memory edits to require review. The listed narrow paths require human review only for those paths.

```text
# .github/CODEOWNERS
/.ai/pakemin.yaml      @your-org/maintainers
/.ai/governance/       @your-org/maintainers
/.github/workflows/    @your-org/maintainers
/.github/CODEOWNERS    @your-org/maintainers
```

`CODEOWNERS` only requests review. Require Code Owner review, dismiss stale approvals, require the `Pakemin check` status, and require branches to be up to date in branch protection or a ruleset. Code owners need write access, and authors cannot approve their own pull requests. Protect the workflow and `CODEOWNERS` files too.

Exit `2` remains a review outcome; approving does not change a rerun's result. See [Moving from Contract v0](../architecture/verification-contract-v1.md#moving-from-contract-v0) for migration details.

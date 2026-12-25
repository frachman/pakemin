# Run Pakemin in CI

This guide runs `pakemin check` on pull requests and explains review controls. Merge `.ai/pakemin.yaml` into the base branch first; a PR that first adds the manifest is checked without it and exits `3`.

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
        run: npm install --global --ignore-scripts pakemin@0.2.2

      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 2
          persist-credentials: false

      - name: Check pull request against governance
        run: |
          target="$(git rev-parse HEAD)"
          baseline="$(git rev-parse HEAD^1)"
          # Validate governance in the pull request result before checking the base.
          pakemin check --baseline="$target" --target="$target" >/dev/null
          git checkout --quiet --detach "$baseline"
          pakemin check --baseline="$baseline" --target="$target"
```

This recipe requires the default `pull_request` checkout, where `HEAD` is the pull request merge commit and `HEAD^1` is the current base. Save both commit IDs before checking out the base because Pakemin reads governance from the checked-out files, not from either comparison commit. On an ordinary branch commit, `HEAD^1` checks only the last commit and can miss earlier violations. Do not use a merge-base as the CI baseline: an older starting point can bring older rules. Keep `fetch-depth: 2` so both commits are available.

| Exit | Meaning | Job result |
| --- | --- | --- |
| `0` | `pass` | Passes |
| `1` | `fail`: a rule was violated | Fails |
| `2` | `requires-review`: a person must decide | Fails by default |
| `3` | Governance configuration is missing or invalid | Fails |
| `4` | Runtime error, such as a revision that does not resolve | Fails |

Approving the pull request does not change exit `2`: a rerun returns the same result. **Optional exit `2` warning variant:** if you use `changed-path-requires-review` rules and enforce approval through code owners, replace the last step with this one to report exit `2` as a warning. Every other non-zero exit still fails the job.

```yaml
      - name: Check pull request against governance
        run: |
          target="$(git rev-parse HEAD)"
          baseline="$(git rev-parse HEAD^1)"
          # Validate governance in the pull request result before checking the base.
          pakemin check --baseline="$target" --target="$target" >/dev/null
          git checkout --quiet --detach "$baseline"
          code=0
          pakemin check --baseline="$baseline" --target="$target" || code=$?
          if [ "$code" -eq 2 ]; then
            echo "::warning title=Pakemin::Human review required. See the report in this log."
            exit 0
          fi
          exit "$code"
```

## Limits of `check`

`pakemin check` reads Git diffs, so `--working-tree` does not see untracked files; stage new files with `git add` first. The check reads rules from the checked-out base files in this workflow. A pull request can change rules for the next pull request, and can edit this workflow; require human review for governance and workflow changes. This recipe applies only to the default `pull_request` merge checkout; do not use its `HEAD^1` instruction on an ordinary branch commit.

```text
# .github/CODEOWNERS
/.ai/                 @your-org/maintainers
/.github/workflows/   @your-org/maintainers
/.github/CODEOWNERS   @your-org/maintainers
```

`CODEOWNERS` alone only requests a review. In the branch protection rule or ruleset for your default branch, require a pull request, **require review from Code Owners**, dismiss stale approvals when new commits are pushed, and make `Pakemin check` a required status check. Code owners need write access to the repository, and authors cannot approve their own pull requests.

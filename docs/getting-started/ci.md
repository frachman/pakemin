# Run Pakemin in CI

This workflow runs `pakemin check` on every pull request. Create `.ai/pakemin.yaml` first: without it, `check` exits `3`.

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
        run: pakemin check --baseline=HEAD^1 --target=HEAD
```

On `pull_request`, the default checkout is a merge commit: `HEAD^1` is the base branch and `HEAD` is the merged result. Keep `fetch-depth: 2`, because the default depth of 1 does not include `HEAD^1`.

| Exit | Meaning | Job result |
| --- | --- | --- |
| `0` | `pass` | Passes |
| `1` | `fail`: a rule was violated | Fails |
| `2` | `requires-review`: a person must decide | Fails by default |
| `3` | Governance configuration is missing or invalid | Fails |
| `4` | Runtime error, such as a revision that does not resolve | Fails |

Approving the pull request does not change exit `2`: a rerun returns the same result. If you use `changed-path-requires-review` rules and enforce approval through code owners, replace the last step with this one to report exit `2` as a warning. Every other non-zero exit still fails the job.

```yaml
      - name: Check pull request against governance
        run: |
          code=0
          pakemin check --baseline=HEAD^1 --target=HEAD || code=$?
          if [ "$code" -eq 2 ]; then
            echo "::warning title=Pakemin::Human review required. See the report in this log."
            exit 0
          fi
          exit "$code"
```

## Limits of `check`

`pakemin check` reads Git diffs, so `--working-tree` does not see untracked files; stage new files with `git add` first. It also reads the rules from the checked-out files, so a pull request that loosens `.ai/pakemin.yaml` is checked against its own loosened rules and can pass. A pull request can edit the workflow in the same way. Require human review for both.

```text
# .github/CODEOWNERS
/.ai/                 @your-org/maintainers
/.github/workflows/   @your-org/maintainers
/.github/CODEOWNERS   @your-org/maintainers
```

`CODEOWNERS` alone only requests a review. In the branch protection rule or ruleset for your default branch, require a pull request, **require review from Code Owners**, dismiss stale approvals when new commits are pushed, and make `Pakemin check` a required status check. Code owners need write access to the repository, and authors cannot approve their own pull requests.

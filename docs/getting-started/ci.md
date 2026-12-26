# Run Pakemin in CI

This guide runs `pakemin check` on pull requests and explains review controls. Merge `.ai/pakemin.yaml` into the base branch first; see [Add the first manifest](#add-the-first-manifest).

```yaml
# .github/workflows/pakemin.yml
name: Pakemin

on:
  pull_request:
    types: [opened, synchronize, reopened, edited]

permissions:
  contents: read

jobs:
  check:
    name: Pakemin check
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: "24"
          package-manager-cache: false

      - name: Install Pakemin
        run: npm install --global --ignore-scripts pakemin@0.3.1

      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 2
          persist-credentials: false

      - name: Check pull request against governance
        env:
          PR_HEAD: ${{ github.event.pull_request.head.sha }}
        run: |
          if [ "$(git rev-parse HEAD^2)" != "$PR_HEAD" ]; then
            echo "::error title=Pakemin::HEAD is not the merge commit of this pull request."
            exit 4
          fi
          pakemin check --baseline=HEAD^1 --target=HEAD
```

`HEAD` is the merge commit that GitHub creates for the pull request. Its first parent, `HEAD^1`, is the base branch commit it was built on. Pakemin uses it for both the rules and the comparison, so a pull request cannot loosen a rule to pass its own check.

- **Keep the merge commit test.** On an ordinary branch commit, `HEAD^1` covers only the last commit and can miss an earlier violation. The step stops if `HEAD^2` is not the pull request head.
- **Keep the install step before the checkout, with a fixed version.** Installing from the project's dependencies would let a pull request change the tool that checks it.
- **Keep `fetch-depth: 2`.** Both parents must be available. In a clone without enough history, `check` exits `4`.
- **Keep `edited` in `types`.** GitHub does not run a pull request workflow by default when the base branch changes, so a pass against a base with looser rules would stay valid for the new base. `edited` also runs the check when the title or description changes. Do not filter those runs with a job-level `if`: GitHub reports a skipped job as successful, even when the check is required.
- **Keep `timeout-minutes`.** It stops a check that takes unusually long, such as one slowed down by a complex path pattern. The job then fails.
- **Run the check from the repository root.** To verify a subfolder, pass it as an argument, such as `pakemin check packages/app ...`. Do not use `working-directory` for it: a pull request can replace the folder with a symlink or submodule, and the shell enters that before Pakemin starts.
- **Do not use a merge base as the CI baseline.** The branch author controls where a branch starts, and an older starting point brings older rules. The merge base suggested in error messages is for local checks only.

| Exit | Meaning | Job result |
| --- | --- | --- |
| `0` | `pass` | Passes |
| `1` | `fail`: a rule was violated | Fails |
| `2` | `requires-review`: a person must decide | Fails by default |
| `3` | Governance in the base or in the pull request result is missing or invalid | Fails |
| `4` | The check could not run, such as an invalid baseline or an unreadable file | Fails |

Notices in the report, such as `governance-changed`, never change the exit code. Before relying on the check, read [what it does not detect](../reference/cli.md#limits).

## Supported Events

| Event | Support |
| --- | --- |
| `pull_request` | Supported with the workflow above. |
| `push` | Finds problems after the fact; it is not a gate. Use the previous commit from the event as the baseline, and handle new branches and force pushes separately. |
| Merge queue | Not supported yet. |
| `pull_request_target` | Not supported. Its default checkout is not the proposed change. |

## Add the First Manifest

A pull request that adds `.ai/pakemin.yaml` exits `3` with `manifest-not-in-baseline`, because the base branch has no rules yet. The output also lists any errors in the new manifest.

1. Run `pakemin validate` to find errors in the manifest before you open the pull request. Then review and merge it before making `Pakemin check` a required status check.
2. Make the check required.
3. Update pull requests that are already open. Rerunning their job is not enough, because it uses the old merge commit.

If the check is already required, an administrator must bypass it once to add the first manifest, repair an invalid manifest in the base branch, or remove Pakemin. Review the change, record why the bypass was needed, and restore the protection.

## Require Human Review

A pull request can change the rules for later pull requests, and it can change this workflow. `.gitmodules` decides which repository a submodule comes from. Protect them with code owners:

```text
# .github/CODEOWNERS
/.ai/                 @your-org/maintainers
/.github/workflows/   @your-org/maintainers
/.github/CODEOWNERS   @your-org/maintainers
/.gitmodules          @your-org/maintainers
```

`CODEOWNERS` alone only requests a review. In the branch protection rule or ruleset for your default branch:

- Require a pull request and **require review from Code Owners**.
- Dismiss stale approvals when new commits are pushed.
- Make `Pakemin check` a required status check.
- Require branches to be up to date before merging, because a result can become outdated when the base branch changes.

Code owners need write access to the repository, and authors cannot approve their own pull requests.

You can also make rule changes visible in the check result with a review rule:

```yaml
rules:
  - id: repository.governance-change-requires-review
    type: changed-path-requires-review
    scope: repository
    paths:
      - ".ai/pakemin.yaml"
      - ".ai/governance/**"
```

Add every include stored outside `.ai/governance/`, every symlink used to reach a governance file, and each symlink destination. Avoid `.ai/**` here: it also matches `.ai/memory/active.md`, so routine memory updates would exit `2`.

### Report Exit `2` as a Warning

Approving a pull request does not change exit `2`: a rerun returns the same result. If you use review rules and enforce approval through code owners, replace the last step with this one. Every other non-zero exit still fails the job.

```yaml
      - name: Check pull request against governance
        env:
          PR_HEAD: ${{ github.event.pull_request.head.sha }}
        run: |
          if [ "$(git rev-parse HEAD^2)" != "$PR_HEAD" ]; then
            echo "::error title=Pakemin::HEAD is not the merge commit of this pull request."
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

## Upgrade from v0.2.x

The v0.2.3 workflow, which checks out the base before running `check`, keeps working with v0.3.1. If you keep it, add the `types` line from the workflow above. Before changing the version, run `pakemin check --baseline=HEAD --target=HEAD` with v0.3.1 on your default branch and repair any errors. See [Moving from Contract v0](../architecture/verification-contract-v1.md#moving-from-contract-v0).

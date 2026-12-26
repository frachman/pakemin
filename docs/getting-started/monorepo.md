# Use Pakemin in a Monorepo

This guide sets up one manifest for a repository with several packages. Each package gets a rule that source changes need test changes in the same package. The test suite runs the manifest, command, and results on this page.

## Write One Manifest at the Root

Put the rules in `.ai/pakemin.yaml` at the Git root. This example has two packages, `packages/app` and `packages/app-web`:

<!-- test: manifest -->
```yaml
# .ai/pakemin.yaml
formatVersion: "0"
scopes:
  - id: repository
    paths: ["**"]
rules:
  - id: repository.known-packages
    type: allowed-paths
    scope: repository
    paths:
      - "package.json"
      - "package-lock.json"
      - "README.md"
      - "AGENTS.md"
      - ".gitignore"
      - ".ai/**"
      - ".github/**"
      - "docs/**"
      - "packages/app/**"
      - "packages/app-web/**"
  - id: repository.no-replaced-folders
    type: forbidden-paths
    scope: repository
    paths: [".ai", ".github", "docs", "packages/*", "packages/*/src", "packages/*/test"]
  - id: app.source-change-requires-tests
    type: changed-path-requires-changed-path
    scope: repository
    when:
      changedPaths:
        include: ["packages/app/src/**"]
    require:
      changedPaths:
        include: ["packages/app/test/**"]
  - id: app-web.source-change-requires-tests
    type: changed-path-requires-changed-path
    scope: repository
    when:
      changedPaths:
        include: ["packages/app-web/src/**"]
    require:
      changedPaths:
        include: ["packages/app-web/test/**"]
```

- **`repository.known-packages`** lists every file and folder that may change. A new folder directly in `packages/` fails until you register it. List root files by name instead of using `*`, because `*` also allows a new symlink or submodule at the root.
- **`repository.no-replaced-folders`** stops a change from replacing a listed folder with a symlink or submodule. It is needed because `docs/**` also matches `docs` itself, not only the files in it. For a package, the deleted tests would even count as changed tests. The rule also rejects `.ai` as a symlink, which Pakemin otherwise supports, and files directly in `packages/`, such as `packages/README.md`. When you allow another folder, add it here too.
- **One rule for each package** keeps tests in the right place. A single rule with `packages/*/src/**` and `packages/*/test/**` would accept tests from any package.

Replace `docs/**` and the root files with the paths in your repository. Keep the list short: only the packages need tests, so code in other allowed folders can change without them. Changes to `.github/**` also pass, including changes to the workflow that runs this check. Protect `.github/` and `.ai/` with [code owners](ci.md#require-human-review).

Commit the manifest, then check that it is valid. Exit `0` means it can be used, and exit `3` lists what to repair:

<!-- test: validate -->
```text
pakemin check --baseline=HEAD --target=HEAD
```

In a project created with `pakemin init`, `pakemin validate` checks the manifest before you commit it. It also warns about invalid manifests inside packages, but still exits `0` for them. See the [CLI reference](../reference/cli.md) for what it reads.

## Check a Change

Run the check from the Git root after staging your change:

<!-- test: check -->
```text
git fetch origin
pakemin check --baseline=$(git merge-base origin/main HEAD) --working-tree
```

This covers the commits on your branch and your uncommitted changes. Replace `main` with the branch you will merge into. If `origin/main` does not exist, `check` exits `4` with `--baseline requires a value`.

Use `git merge-base main HEAD` only in a repository without a remote. A local `main` that is behind the remote, or that you commit to directly, can hide a violation.

In a fork, `origin` is your copy and can be behind. Use the remote of the original repository, such as `upstream`:

<!-- test: check-fork -->
```text
git fetch upstream
pakemin check --baseline=$(git merge-base upstream/main HEAD) --working-tree
```

A shorter form is enough only if you have not committed anything on the branch yet:

<!-- test: check-uncommitted -->
```text
pakemin check --baseline=HEAD --working-tree
```

It compares with your last commit, so a violation passes as soon as it is committed.

To run it on pull requests, see [Run Pakemin in CI](ci.md). That guide also explains how to require review for rule changes.

## Add a Package

Rules come from the commit you compare with, so a package cannot be registered and added in the same pull request. First, open a pull request that only changes the manifest. Add the path to `repository.known-packages`:

<!-- test: new-package-path -->
```yaml
      - "packages/api/**"
```

In the same pull request, add the rule for the package. With only the path, the package can change without tests:

<!-- test: new-package-rule -->
```yaml
  - id: api.source-change-requires-tests
    type: changed-path-requires-changed-path
    scope: repository
    when:
      changedPaths:
        include: ["packages/api/src/**"]
    require:
      changedPaths:
        include: ["packages/api/test/**"]
```

After it is merged, add the package in the next pull request. A new root file needs to be added to `repository.known-packages` in a separate pull request and merged before the file is added.

## Expected Results

<!-- test: results -->
| Change | Exit | Rule |
| --- | --- | --- |
| Source and tests in `packages/app` | `0` | - |
| Only source in `packages/app` | `1` | `app.source-change-requires-tests` |
| Source in `packages/app`, tests in `packages/app-web` | `1` | `app.source-change-requires-tests` |
| Source moved from `packages/app` to `packages/app-web`, tests only in `packages/app-web` | `1` | `app.source-change-requires-tests` |
| New `packages/api`, not registered | `1` | `repository.known-packages` |
| New `packages/api`, registered in the same change | `1` | `repository.known-packages` |
| Only the registration of `packages/api` | `0` | - |
| New `packages/api` with tests, after the registration is merged | `0` | - |
| New `packages/api` without tests, after the registration is merged | `1` | `api.source-change-requires-tests` |
| Ordinary changes in `docs` and `.github/workflows` | `0` | - |
| `packages/app` replaced by a symlink | `1` | `repository.no-replaced-folders` |
| `packages/app` replaced by a submodule | `1` | `repository.known-packages`, `repository.no-replaced-folders` |
| `packages/app/src` replaced by a symlink, with changed tests | `1` | `repository.no-replaced-folders` |
| `packages/app/test` replaced by a symlink, with changed source | `1` | `repository.no-replaced-folders` |
| `docs` replaced by a symlink | `1` | `repository.no-replaced-folders` |
| `docs` replaced by a submodule | `1` | `repository.known-packages`, `repository.no-replaced-folders` |
| `.github` replaced by a symlink | `1` | `repository.no-replaced-folders` |
| `.ai` replaced by a symlink | `1` | `repository.no-replaced-folders` |
| New symlink `tools` at the repository root | `1` | `repository.known-packages` |
| Only source in `packages/app`, and its rule removed in the same change | `1` | `app.source-change-requires-tests` |
| Only source in `packages/app`, and `packages/app/.ai/pakemin.yaml` without rules | `1` | `app.source-change-requires-tests` |

In these examples, the symlinks point to folders that the manifest allows. If a change also breaks other rules, the report lists those too.

## Limits

These changes exit `0`:

<!-- test: limits -->
- Deleting a test or moving it to another package counts as a test change.
- Moving source into the test folder of the same package, such as `packages/app/test/moved.js`, counts as a test change.
- Adding a symlink or submodule inside a test folder, such as `packages/app/test/unit`, counts as a test change.
- Code outside `src`, such as `packages/app/lib/index.js`, does not need tests. Letter case matters: `packages/app/Src/index.js` is also outside `src`.
- A new package inside an allowed folder, such as `packages/app/plugins/api` or `docs/api`, does not need to be registered.
- A new submodule inside a package, such as `packages/app/lib`, passes if `.gitmodules` does not change. The check does not see the files in it.
- A root file that the manifest lists but that does not exist yet, such as `AGENTS.md`, can be added as a submodule if `.gitmodules` does not change.
- A manifest inside a package is not read when you check from the root. The report does not mention it. `pakemin validate` prints a warning.
- Patterns start at the Git root. `src/**` does not match `packages/app/src/index.js`.

A pass does not prove that the tests cover the change. See the [limits of `check`](../reference/cli.md#limits) for the rest.

<div align="center">
  <img src="assets/pakemin-logo.svg" alt="Pakemin logo" width="140">

  <h1>Pakemin</h1>

  <p>Open-source AI engineering governance for coding agents.</p>

  <p>
    <a href="https://www.npmjs.com/package/pakemin"><img src="https://img.shields.io/npm/v/pakemin.svg" alt="npm version"></a>
    <a href="https://www.npmjs.com/package/pakemin"><img src="https://img.shields.io/npm/dm/pakemin.svg" alt="npm downloads"></a>
    <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D18-brightgreen" alt="Node.js 18 or newer"></a>
    <a href="https://github.com/frachman/pakemin/actions/workflows/ci.yml"><img src="https://img.shields.io/badge/platforms-Linux%20%7C%20macOS-blue" alt="Linux and macOS"></a>
    <a href="https://github.com/frachman/pakemin/actions/workflows/ci.yml"><img src="https://github.com/frachman/pakemin/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  </p>
</div>

Keep project context in one place. Point your coding agents to it. Check Git changes against path-based rules.

Pakemin is an open-source, vendor-agnostic framework for keeping project knowledge readable, version-controlled, and available to coding agents. Its name comes from the Javanese idea of `pakem`: a trusted rule, pattern, or reference point.

## Why Pakemin

AI coding tools load project instructions from different places, such as `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, Cursor rules, and GitHub Copilot instructions. When each file becomes a separate source of truth, guidance gets duplicated and drifts. Pakemin keeps the shared project context in a project-owned `.ai/` directory and generates thin adapter files that point supported agents to it.

Teams maintain the context, rules, workflows, and memory in version-controlled files. Keep `.ai/memory/active.md` current with the owner and status of ongoing work so teammates and other agents can pick it up. Pakemin provides scaffolding and local checks; the team remains responsible for the content and for reviewing changes to it.

## Quick Start

Install the CLI (requires Node.js 18 or newer):

```text
npm install -g pakemin
pakemin --help
```

Pakemin is tested on Linux and macOS. Windows is not fully supported yet.

### 1. Initialize context and validate the project

From your project root:

```text
pakemin init
```

Edit `.ai/context/project.md` to describe the project and its purpose. Then generate the default adapter and validate the portable-core structure, Markdown links, and adapters:

```text
pakemin adapters generate
pakemin validate --adapters
```

`validate` checks local structure and links. If `.ai/pakemin.yaml` exists, it also checks that the manifest and its included files are valid. It does not check your changes against those rules or establish that the project context is complete. For a guided walkthrough, see the [First-Time User Tutorial](docs/getting-started/tutorial.md).

### 2. Add governance rules and check Git changes

`pakemin init` does not create `.ai/pakemin.yaml`. Create it yourself when you are ready to define repository-level path rules. This minimal example requires a test path to change whenever a source path changes:

```yaml
formatVersion: "0"
scopes:
  - id: repository
    paths: ["**"]
rules:
  - id: repository.source-change-requires-tests
    type: changed-path-requires-changed-path
    scope: repository
    when:
      changedPaths:
        include: ["src/**"]
    require:
      changedPaths:
        include: ["test/**"]
```

`check` compares Git changes, so the project must be a Git repository with at least one commit. Commit the Pakemin files first so they are part of the baseline:

```text
git add .ai AGENTS.md
git commit -m "Add Pakemin context and rules"
```

Now change a file under `src/` without changing anything under `test/`, then stage it and run the check:

```text
git add src
pakemin check --baseline=HEAD --working-tree
```

The report shows `"outcome": "fail"` and the command exits `1`. Change a file under `test/` as well, run `git add test`, and repeat the check: the outcome is `pass` and the exit code is `0`.

`--baseline=HEAD` covers only changes that you have not committed. If you work on a branch and may have committed already, check the whole branch. Replace `main` with the branch you will merge into:

```text
git fetch origin
pakemin check --baseline=$(git merge-base origin/main HEAD) --working-tree
```

If `origin/main` does not exist, `check` exits `4` with `--baseline requires a value`. Use a local `main` only in a repository without a remote, because one that is behind can hide a violation. In a fork, use the remote of the original repository, such as `upstream`, instead of `origin`.

`check` reads its rules from the baseline commit: `.ai/pakemin.yaml` and any includes it declares, not `.ai/rules/*.md`. A rule change therefore applies to later changes, not to the change that makes it, so commit your rules before checking against them. The [tutorial](docs/getting-started/tutorial.md#try-new-rules-locally) shows how to try new rules locally.

Stage new files with `git add` before checking the working tree. Untracked files are not evaluated; the report lists them under `notices`. An untracked manifest or include stops the check with exit `3`.

The check evaluates repository path rules. It does not enforce task authority or prove that a change is correct. See the [CLI reference](docs/reference/cli.md) and [Governance Schema v0](docs/reference/governance-schema-v0.md) for details.

### 3. Run the check in CI

This GitHub Actions workflow runs `pakemin check` on every pull request:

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

The manifest must already exist in the base branch. The first pull request that adds it will exit with code `3`.

The baseline is the first parent of the pull request merge commit, so the check uses the current base branch rules and a pull request cannot loosen a rule to pass its own check. Rule changes still affect later pull requests, and a pull request can also change this workflow. Require human review for both, and require branches to be up to date before merging, because a result can become outdated when the base branch changes.

By default, exit `2` (`requires-review`) fails the job. See [Run Pakemin in CI](docs/getting-started/ci.md) for exit codes, code owner setup, and an option to report exit `2` as a warning. For a repository with several packages, see [Use Pakemin in a Monorepo](docs/getting-started/monorepo.md).

## What Pakemin Creates

`pakemin init` creates a portable core with starter documents for project context, memory, rules, workflows, skills, templates, and overrides:

```text
.ai/
├── README.md
├── context/
├── memory/
├── rules/
├── workflows/
├── skills/
├── templates/
└── overrides/
```

`pakemin adapters generate` creates `AGENTS.md` by default. Optional compatibility adapters for Claude, Gemini, Cursor, and GitHub Copilot use the IDs `claude`, `gemini`, `cursor`, and `copilot`:

```text
pakemin adapters generate --only=agents,claude
```

## Language Presets

`init` is language-neutral by default. When it detects common project files, it reports the detected stack and suggests an explicit preset. Presets add starter content to `.ai/context` and `.ai/rules`; they do not install dependencies, modify source code, or run build tools.

```text
pakemin init --preset=node
pakemin init --preset=auto
pakemin init --preset=auto,rust
```

Available presets are `go`, `java`, `node`, `python`, `rust`, `dotnet`, and `ruby`. Use `auto,<id>` to combine detected stacks with an explicit preset. See [preset reference](docs/reference/presets.md).

## CLI Commands

```text
pakemin init [path] [--force] [--dry-run] [--preset=<id>]
pakemin validate [path] [--links-only] [--adapters]
pakemin check [path] --baseline=<revision> (--target=<revision> | --working-tree)
pakemin adapters list [path]
pakemin adapters generate [path] [--force] [--dry-run] [--only=agents,claude]
pakemin doctor [path]
```

`check` exits `0` for `pass`, `1` for `fail`, and `2` for `requires-review`. Configuration errors (including missing or invalid governance configuration) exit `3`; runtime errors exit `4`. It prints a JSON report on stdout for governance outcomes and a JSON diagnostic on stderr for errors. See the [CLI reference](docs/reference/cli.md).

## What Pakemin Is and Is Not

Pakemin keeps project knowledge independent of a particular AI vendor, readable and editable by humans, and version-controlled with the project. It supports gradual adoption in existing repositories through a portable `.ai/` core and thin adapters.

Pakemin is not an LLM wrapper, chat application, prompt marketplace, hosted memory database, MCP replacement, plugin marketplace, or autonomous development platform. Its current `check` command verifies repository-level Git changes against declarative path-based governance; it does not make task-aware authority judgments.

## Repository Guide

- [Documentation overview](docs/README.md)
- [Getting started](docs/getting-started/README.md)
- [First-Time User Tutorial](docs/getting-started/tutorial.md)
- [Run Pakemin in CI](docs/getting-started/ci.md)
- [Use Pakemin in a Monorepo](docs/getting-started/monorepo.md)
- [Architecture](docs/architecture/README.md)
- [Reference](docs/reference/README.md)
- [CLI reference](docs/reference/cli.md)
- [Development](docs/development/README.md)
- [Architecture decision records](docs/adr/README.md)
- [Examples](examples/README.md)

## What’s new (Unreleased)

- `pakemin validate` checks manifests and included files, and warns about manifest issues in monorepos.
- Validation no longer runs programs named by repository content, and escapes repository supplied messages in output.
- The [monorepo guide](docs/getting-started/monorepo.md) explains manifest setup and validation across packages.

## Current Status

Current stable: `v0.3.1`.

The stable release includes project-owned `.ai` scaffolding, thin adapter generation, structural and Markdown-link validation, language presets, and repository governance verification through `pakemin check`. Task-aware verification remains deferred until a task-envelope contract exists. Plugin architecture, shared framework distribution, hosted services, and release automation remain outside the current scope.

## Support

If Pakemin helps your project, give it a star, share it, or open an issue or pull request. Bug reports, adapter improvements, documentation fixes, and language preset feedback are welcome during the public preview stage. Report security vulnerabilities privately, as described in [SECURITY.md](SECURITY.md). See [CONTRIBUTING.md](CONTRIBUTING.md) to set up a local checkout and contribute.

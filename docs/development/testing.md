# Testing

## Purpose

This document describes how to verify Pakemin during public preview development.

## Automated Checks

Install the locked dependency graph before running checks:

```text
npm ci
```

Run the Node.js test suite:

```text
npm test
```

Run repository documentation validation:

```text
npm run validate
```

Validate the reference repository as a Pakemin-compatible project:

```text
node ./bin/pakemin.js validate examples/saas-reference-repository --adapters
```

The same checks run in CI on Linux and macOS for pushes to `master` and `v*` release branches, and for pull requests that are not drafts. CI skips a draft and starts when it is marked ready for review. GitHub shows skipped checks as successful, so they are not evidence that the tests passed. The required check `Test and validate` covers the Linux jobs only. The macOS jobs run as separate informational checks, so a macOS runner outage does not block a merge.

The Node.js suite includes focused repository-local governance loader, schema, path-pattern, and actual-path resolver tests. It has separate load-time 36/36 and resolution-time 2/2 conformance inventories; the resolution inventory maps each normative code one-to-one to an executable full-diagnostic fixture. Resolver boundary coverage includes RFC 6901 provenance, exact exception paths, audit fields, dense arrays, and source coherence. Direct resolver tests cover topologies, included-source provenance, ordering, closed failures, isolation, and the CLI boundary. A separate verification suite covers comparison-descriptor and normalized change-set validation plus the pure Verification Contract v1 evaluation engine: resolution-driven relevance, per-type rule evaluation, exception application, rule-scoped evidence, deterministic ordering, and the closed configuration and runtime envelopes. A Git-collection suite builds real temporary repositories to cover added/modified/deleted/renamed normalization, working-tree collection, revision resolution, ancestry, shallow clones, independence from local Git settings, and failure classification. Governance sources are loaded through one path walker for disk and commits; every load-time conformance fixture runs against both, and a commit-source suite covers symlinks, filters, replacement objects, submodules, and subdirectories. A governance-revision suite covers the ADR-0015 acceptance cases that do not need GitHub: rules from the baseline, validation of both revisions, notices, untracked governance files, and exit codes when a check cannot run. A CLI suite spawns `pakemin check` end-to-end for pass/fail/requires-review reports, configuration and runtime envelopes, stream separation, working-tree mode, and determinism. Loader-security fixtures cover YAML features, special object keys, symlinks, containment, and parser-boundary isolation. It does not run a task envelope or task-aware verification.

The monorepo guide suite reads its manifest, commands, and expected results from the guide and the CI guide, so a change to either document is tested too. The `validate` suite checks each invalid manifest with `validate` and with `check`, so the two commands cannot disagree about it.

## Requirements for Changes

- Test runnable examples from the document itself. Read the manifest and command from the file instead of copying them into the test, and check the documented exit code.
- Cover each rule or promise with a case that passes, a case that fails, and at least one attempt to get around it: a moved or deleted file, a symlink, a new package, or a rule changed in the same pull request.
- Show that each new test can fail. Run it without the fix, or with the rule removed, and describe the result in the pull request.
- Give invalid input a defined exit code. It must not pass silently.
- Compare exit codes with the latest npm release. Explain every difference and list it in `CHANGELOG.md`.

If you find a violation that passes and is not a [documented limit](../reference/cli.md#limits), report it as described in [SECURITY.md](../../SECURITY.md), not in a public issue or pull request.

## End-to-End Smoke Test

Use a temporary project directory:

```text
node ./bin/pakemin.js init /tmp/pakemin-smoke
node ./bin/pakemin.js adapters generate /tmp/pakemin-smoke
node ./bin/pakemin.js adapters list /tmp/pakemin-smoke
node ./bin/pakemin.js validate /tmp/pakemin-smoke --adapters
node ./bin/pakemin.js doctor /tmp/pakemin-smoke
```

Expected result: initialization creates `.ai`, default adapter generation creates `AGENTS.md`, adapter listing identifies primary and optional roles, and validation passes.

## npm Smoke Test

After a package is published, install it from npm and run a temporary-project smoke test:

```text
npm install -g pakemin
pakemin --version
pakemin init /tmp/pakemin-npm-smoke
pakemin adapters generate /tmp/pakemin-npm-smoke
pakemin validate /tmp/pakemin-npm-smoke --adapters
```

Expected result: the installed version matches the release, initialization creates the v1 scaffold, adapter generation succeeds, and validation passes.

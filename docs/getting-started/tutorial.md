# First-Time User Tutorial

This tutorial covers project setup and a first governance check. For the complete command sequence from initialization through `check`, use the [README Quick Start](../../README.md#quick-start).

## 1. Install Pakemin

Pakemin requires Node.js 18 or newer. Confirm your version before continuing:

```text
node --version
```

Install the CLI globally from npm:

```text
npm install -g pakemin
```

Confirm it is available:

```text
pakemin --help
```

If `pakemin` is not found after a global install, the `npm` global binaries directory is not on your `PATH` — a common issue with nvm-managed Node installs. Run `npm prefix -g` to print the global npm prefix; the global binaries directory is the `bin` directory under that prefix. Add that `bin` directory to `PATH` (and to your shell profile) so the command resolves, then rerun `pakemin --help`.

## 2. Initialize a Project

From inside your project directory, initialize the portable `.ai` core:

```text
cd /path/to/your-project
pakemin init
```

`pakemin init` creates the project-owned portable core. A successful run prints `Initialized Pakemin portable core` followed by one `created:` line for every file it writes, for example:

```text
Initialized Pakemin portable core
created: .ai/README.md
created: .ai/context/README.md
created: .ai/context/project.md
created: .ai/workflows/feature.md
created: .ai/templates/task.md
```

Use this output to confirm the command ran successfully — if you see it, your `.ai` structure is in place:

```text
.ai
├── README.md
├── context/
├── memory/
├── rules/
├── workflows/
├── skills/
├── templates/
└── overrides/
```

If your project already uses a supported language stack, you can get more tailored starter content with a preset instead, such as `pakemin init --preset=go` — see [Language Presets](../../README.md#language-presets).

## 3. Generate Adapters After Init

Run adapter generation **after** `pakemin init`:

```text
pakemin adapters generate
```

This must run after `init` because adapters are thin files that point AI coding tools to the `.ai/README.md` portable core. The default command creates `AGENTS.md`. Generate a compatibility adapter only when your tool needs one, for example `pakemin adapters generate --only=claude`.

## 4. Validate the Project

Validate your project structure and links:

```text
pakemin validate --adapters
```

A passing validation confirms required starter files are present and your internal Markdown links resolve. The output also says that no `.ai/pakemin.yaml` was found. You add that file in step 7.

At this point you will also see a warning that `.ai/context/project.md` still contains only the starter template. It does not fail validation, and step 5 resolves it.

### What a validation error looks like

If you run `pakemin validate --adapters` before generating adapters, you will see an error for the required default adapter:

```text
error: AGENTS.md is missing
Pakemin validation failed with 1 error(s)
```

This is expected before step 3. Resolve it by running `pakemin adapters generate` first (see step 3), then re-running `pakemin validate --adapters`.

## 5. Make Your First Useful Edit

Look at the starter documents `init` created. Open one, for example the context or memory starter, and complete its fields:

```text
.ai/context/project.md
```

Fill in the `Status:`, `Owner:`, and `Updated:` fields with values that match your project, and add one real sentence about your project in the body.

Re-run validation to confirm your edit stays consistent:

```text
pakemin validate --adapters
```

Validation confirms the starter structure and links. It does not assess whether your project description is complete; review that content with your team.

## Before the Governance Check

The remaining steps require a Git repository. If your project is not one yet, run `git init` first. Commit the governance manifest before the change you want to check so it is present at the baseline revision. Adjust `src/**` and `test/**` in the example rule to match your repository.

## 6. Commit Your Project Knowledge

The whole point of the portable-core model is that project knowledge belongs to the project. Commit `.ai/`, `AGENTS.md`, and any compatibility adapters you intentionally generated so the knowledge records and adapters are tracked, shared, and reviewed with the rest of your code:

```text
git add .ai AGENTS.md
git commit -m "Add Pakemin portable core and adapters"
```

From here, your team and your AI coding agents read the same version-controlled source of truth.

## 7. Verify a Change with Governance Rules

`pakemin check` adds repository-level verification. Governance rules are declarative and live in a project-owned `.ai/pakemin.yaml`. A minimal example requires a test change whenever a source file changes:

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

Run `pakemin validate` to check the file. Then commit it before you change anything else, because `check` reads rules from the baseline commit. Then create a source change without its required test change and commit that too:

```text
git add .ai/pakemin.yaml
git commit -m "Add repository governance"
# change src/app.js without touching test/
git add -A
git commit -m "Update app without tests"
```

Verify the change against governance, comparing the governance commit with the change commit:

```text
pakemin check --baseline=<governance-revision> --target=<change-revision>
```

Any revision Git accepts works here: a branch name, a tag, or a commit ID. The baseline must be an ancestor of the target.

This change breaks the rule, so `check` prints a JSON report with `"outcome": "fail"` and exits `1`. Commit a matching `test/app.test.js` change, then rerun the check with the new target commit to see `"outcome": "pass"` and exit `0`. A rule that requires human review instead exits `2` with `"outcome": "requires-review"`.

`check` requires an explicit `--baseline` and exactly one of `--target=<revision>` or `--working-tree`; it never infers a comparison for you. See the [CLI reference](../reference/cli.md) for the full contract.

### Try New Rules Locally

Rules come from the baseline commit, so an uncommitted rule change has no effect yet. To try one, commit only the governance files, check your remaining uncommitted work, then remove the trial commit. You do not need to push it:

```text
git commit -m "Try governance rules" .ai/pakemin.yaml
pakemin check --baseline=HEAD --working-tree
git reset --soft HEAD^
```

The last command keeps your edits. `--baseline=HEAD` is needed here because the trial commit holds the rules. It does not cover earlier commits on your branch; for those, run `git fetch origin`, then `pakemin check --baseline=$(git merge-base origin/main HEAD) --working-tree`. Replace `main` with the branch you will merge into. If `origin/main` does not exist, `check` exits `4` with `--baseline requires a value`; use a local `main` only in a repository without a remote. In a fork, use the remote of the original repository, such as `upstream`, instead of `origin`. Stage a new manifest or include with `git add` first, and name every changed governance file in the commit command.

If you used `check` before v0.3.0, see [Moving from Contract v0](../architecture/verification-contract-v1.md#moving-from-contract-v0).

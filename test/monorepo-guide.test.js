import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { parse, stringify } from "yaml";

// The manifest, commands, and expected results come from the documents, so an example that stops working fails here.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BIN = path.join(ROOT, "bin/pakemin.js");
const document = (name) => fs.readFileSync(path.join(ROOT, name), "utf8").replaceAll("\r\n", "\n");
const GUIDE = document("docs/getting-started/monorepo.md");
const CI_GUIDE = document("docs/getting-started/ci.md");

// Commands come from Markdown and run on the reader's machine, so only read-only checks are accepted.
const MERGE_BASE = "$(git merge-base origin/main HEAD)";
const REVISION = String.raw`(?:HEAD(?:\^1)?|\$\(git merge-base (?:origin|upstream)/main HEAD\))`;
const CHECK_COMMAND = new RegExp(`^pakemin check(?: --(?:baseline|target)=${REVISION}| --working-tree)+$`);

const MANIFEST = block("manifest");
const [FETCH, ...LOCAL_COMMAND] = block("check").split("\n");
const LOCAL_CHECK = commandArguments(LOCAL_COMMAND.join("\n"));
const [FORK_FETCH, ...FORK_COMMAND] = block("check-fork").split("\n");
const FORK_CHECK = commandArguments(FORK_COMMAND.join("\n"));
const UNCOMMITTED_CHECK = commandArguments(block("check-uncommitted"));
const [CI_STEP, CI_WARNING_STEP] = ciSteps();
const CI_CHECK = commandArguments(CI_STEP.at(-1));
const LOCAL_MAIN_CHECK = (root) => [`--baseline=${mergeBase(root, "main")}`, "--working-tree"];
const REGISTERED = register(MANIFEST);
const RESULTS = results();
const LIMITS = limits();

const APP = "packages/app/src/index.js";
const APP_TEST = "packages/app/test/index.js";
const WEB_TEST = "packages/app-web/test/index.js";
const API = { "packages/api/src/index.js": "new\n" };
const API_WITH_TESTS = { ...API, "packages/api/test/index.js": "new\n" };
const NO_RULES = 'formatVersion: "0"\nscopes:\n  - id: repository\n    paths: ["**"]\n';

// One entry for each row of the results table. `manifest` is the merged manifest, when it is not the one from the guide.
const SCENARIOS = {
  "Source and tests in `packages/app`": { change: (root) => edit(root, APP, APP_TEST) },
  "Only source in `packages/app`": { change: (root) => edit(root, APP) },
  "Source in `packages/app`, tests in `packages/app-web`": { change: (root) => edit(root, APP, WEB_TEST) },
  "Source moved from `packages/app` to `packages/app-web`, tests only in `packages/app-web`": { change: (root) => { move(root, APP, "packages/app-web/src/moved.js"); edit(root, WEB_TEST); } },
  "New `packages/api`, not registered": { change: (root) => write(root, API_WITH_TESTS) },
  "New `packages/api`, registered in the same change": { change: (root) => write(root, { ...API_WITH_TESTS, ".ai/pakemin.yaml": REGISTERED }) },
  "Only the registration of `packages/api`": { change: (root) => write(root, { ".ai/pakemin.yaml": REGISTERED }) },
  "New `packages/api` with tests, after the registration is merged": { manifest: REGISTERED, change: (root) => write(root, API_WITH_TESTS) },
  "New `packages/api` without tests, after the registration is merged": { manifest: REGISTERED, change: (root) => write(root, API) },
  "Ordinary changes in `docs` and `.github/workflows`": { change: (root) => { edit(root, "docs/README.md", ".github/workflows/ci.yml"); write(root, { "docs/new.md": "new\n" }); } },
  "`packages/app` replaced by a symlink": { change: (root) => { write(root, { "docs/app/src/index.js": "new\n" }); link(root, "../docs/app", "packages/app"); } },
  "`packages/app` replaced by a submodule": { change: (root) => submodule(root, "packages/app") },
  "`packages/app/src` replaced by a symlink, with changed tests": { change: (root) => { write(root, { "docs/src/index.js": "new\n" }); link(root, "../../docs/src", "packages/app/src"); edit(root, APP_TEST); } },
  "`packages/app/test` replaced by a symlink, with changed source": { change: (root) => { edit(root, APP); link(root, "../../docs", "packages/app/test"); } },
  "`docs` replaced by a symlink": { change: (root) => link(root, "packages/app", "docs") },
  "`docs` replaced by a submodule": { change: (root) => submodule(root, "docs") },
  "`.github` replaced by a symlink": { change: (root) => link(root, "docs", ".github") },
  "`.ai` replaced by a symlink": { change: (root) => { write(root, { "docs/ai/pakemin.yaml": MANIFEST }); link(root, "docs/ai", ".ai"); } },
  "New symlink `tools` at the repository root": { change: (root) => link(root, "docs", "tools") },
  "Only source in `packages/app`, and its rule removed in the same change": { change: (root) => { edit(root, APP); write(root, { ".ai/pakemin.yaml": without(MANIFEST, "app.source-change-requires-tests") }); } },
  "Only source in `packages/app`, and `packages/app/.ai/pakemin.yaml` without rules": { change: (root) => { edit(root, APP); write(root, { "packages/app/.ai/pakemin.yaml": NO_RULES }); } }
};

test("every documented result has a scenario", () => {
  assert.deepEqual([...RESULTS.keys()].sort(), Object.keys(SCENARIOS).sort());
});

for (const [name, { exit, rules }] of RESULTS) {
  const { manifest = MANIFEST, change } = SCENARIOS[name] ?? {};
  if (!change) continue;

  test(`monorepo guide: ${name} exits ${exit}`, (t) => {
    assert.deepEqual(check(t, manifest, change), { exit, violated: rules });
  });

  // Shows that the documented rules cause the failure, not something else in the example.
  if (rules.length) test(`monorepo guide: ${name} passes without ${rules.join(" and ")}`, (t) => {
    assert.deepEqual(check(t, without(manifest, ...rules), change), { exit: 0, violated: [] });
  });
}

test("replacing the packages folder or adding a linked package fails too", (t) => {
  const parent = (root) => { write(root, { "docs/app/src/index.js": "new\n" }); link(root, "docs", "packages"); };
  assert.deepEqual(check(t, MANIFEST, parent), { exit: 1, violated: ["repository.known-packages"] });
  assert.deepEqual(check(t, without(MANIFEST, "repository.known-packages"), parent), { exit: 0, violated: [] });
  assert.deepEqual(check(t, REGISTERED, (root) => link(root, "app", "packages/api")), { exit: 1, violated: ["repository.no-replaced-folders"] });
});

test("the reasons given for each rule hold", (t) => {
  const passes = { exit: 0, violated: [] };
  const tools = (root) => link(root, "docs", "tools");
  assert.deepEqual(check(t, MANIFEST.replace('- "package.json"', '- "*"'), tools), passes, "`*` allows a symlink at the root");
  assert.deepEqual(check(t, MANIFEST, (root) => write(root, { "packages/README.md": "new\n" })).violated, ["repository.known-packages", "repository.no-replaced-folders"]);
  assert.deepEqual(check(t, MANIFEST.replaceAll("packages/app/", "packages/*/"), (root) => edit(root, APP, WEB_TEST)), passes, "one rule for all packages accepts tests from any package");
  assert.deepEqual(check(t, without(REGISTERED, "api.source-change-requires-tests"), (root) => write(root, API)), passes, "a path without a rule does not require tests");
});

test("the documented command shows whether a committed manifest is valid", (t) => {
  const args = commandArguments(block("validate"));
  for (const [manifest, exit] of [[MANIFEST, 0], [MANIFEST.replace('formatVersion: "0"', 'formatVersion: "9"'), 3], ["", 3], [MANIFEST.replace("type: allowed-paths", "type: allowed"), 3]]) {
    const root = repository(t, manifest);
    assert.equal(run(root, args).status, exit, manifest.slice(0, 40));
  }
});

test("the main command finds a committed violation and the short form does not", (t) => {
  const root = repository(t, MANIFEST);
  edit(root, APP);
  assert.equal(outcome(root, UNCOMMITTED_CHECK).exit, 1);
  commit(root);
  assert.equal(outcome(root, UNCOMMITTED_CHECK).exit, 0);
  assert.equal(outcome(root, LOCAL_CHECK).exit, 1);
});

test("the main command finds a violation when the local main is behind", (t) => {
  assert.equal(FETCH, "git fetch origin");
  const root = repository(t, MANIFEST);
  const remote = path.join(temporary(t), "remote.git");
  git(root, "init", "-q", "--bare", remote);
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "origin", "main");
  mergeByColleague(t, remote);

  git(root, ...FETCH.split(" ").slice(1));
  git(root, "checkout", "-q", "-B", "change", "origin/main");
  edit(root, APP);
  commit(root);
  assert.equal(outcome(root, LOCAL_MAIN_CHECK(root)).exit, 0);
  assert.equal(outcome(root, LOCAL_CHECK).exit, 1);
});

test("the command for a fork finds a violation when the fork is behind", (t) => {
  assert.equal(FORK_FETCH, "git fetch upstream");
  const root = repository(t, MANIFEST);
  const [fork, original] = ["fork.git", "original.git"].map((name) => path.join(temporary(t), name));
  for (const [name, remote] of [["origin", fork], ["upstream", original]]) {
    git(root, "init", "-q", "--bare", remote);
    git(root, "remote", "add", name, remote);
    git(root, "push", "-q", name, "main");
  }
  mergeByColleague(t, original);

  git(root, ...FETCH.split(" ").slice(1));
  git(root, ...FORK_FETCH.split(" ").slice(1));
  git(root, "checkout", "-q", "-B", "change", "upstream/main");
  edit(root, APP);
  commit(root);
  assert.equal(outcome(root, LOCAL_CHECK).exit, 0);
  assert.equal(outcome(root, FORK_CHECK).exit, 1);
});

test("the main command finds a violation committed directly to main", (t) => {
  const root = repository(t, MANIFEST);
  git(root, "checkout", "-q", "main");
  edit(root, APP);
  commit(root);
  assert.equal(outcome(root, LOCAL_MAIN_CHECK(root)).exit, 0);
  assert.equal(outcome(root, LOCAL_CHECK).exit, 1);
});

test("the main command stops when origin/main does not exist", (t) => {
  const root = repository(t, MANIFEST);
  git(root, "update-ref", "-d", "refs/remotes/origin/main");
  const result = run(root, LOCAL_CHECK);
  assert.equal(result.status, 4);
  assert.match(JSON.parse(result.stderr).errors[0].message, /--baseline requires a value$/);
  assert.ok(GUIDE.includes("exits `4` with `--baseline requires a value`"));
});

test("documents that show the short form also show how to check a whole branch", () => {
  const guides = ["docs/getting-started", "docs/reference"].flatMap((folder) => fs.readdirSync(path.join(ROOT, folder)).filter((name) => name.endsWith(".md")).map((name) => `${folder}/${name}`));
  const files = ["README.md", ...guides];
  const short = files.filter((name) => document(name).includes("--baseline=HEAD --working-tree"));
  assert.ok(short.length >= 4, short.join(", "));
  for (const name of short) {
    assert.ok(document(name).includes("git fetch origin"), name);
    assert.ok(document(name).includes(`pakemin check --baseline=${MERGE_BASE} --working-tree`), name);
  }
});

test("the README and the CI guide show the same workflow", () => {
  assert.equal(workflow(document("README.md")), workflow(CI_GUIDE));
});

test("only check commands are accepted from the documents", () => {
  for (const command of ["pakemin init /tmp/x --force", "pakemin check /tmp/x --working-tree", "pakemin check --baseline=HEAD --working-tree; touch x", "pakemin check --baseline=$(touch x) --working-tree", "pakemin check --baseline=HEAD --working-tree\npakemin init x", "git status"]) {
    assert.throws(() => commandArguments(command), /not an accepted check command/, command);
  }
});

test("Git variables from the caller do not reach the example repositories", (t) => {
  const previous = process.env.GIT_DIR;
  process.env.GIT_DIR = path.join(os.tmpdir(), "pakemin-missing-git-dir");
  try {
    assert.equal(check(t, MANIFEST, (root) => edit(root, APP)).exit, 1);
  } finally {
    if (previous === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = previous;
  }
});

test("both CI steps return the documented exit codes", { skip: process.platform === "win32" }, (t) => {
  const review = `${NO_RULES}${CI_GUIDE.match(/```yaml\n(rules:\n[\s\S]*?)```/)[1]}`;
  const cases = [
    { name: "pass", manifest: MANIFEST, change: (root) => edit(root, APP, APP_TEST), step: 0, warning: 0 },
    { name: "fail", manifest: MANIFEST, change: (root) => edit(root, APP), step: 1, warning: 1 },
    { name: "requires review", manifest: review, change: (root) => fs.appendFileSync(path.join(root, ".ai/pakemin.yaml"), "# note\n"), step: 2, warning: 0 },
    { name: "invalid manifest", manifest: MANIFEST, change: (root) => write(root, { ".ai/pakemin.yaml": "" }), step: 3, warning: 3 },
    { name: "not the pull request", manifest: MANIFEST, change: (root) => edit(root, APP, APP_TEST), head: "main", step: 4, warning: 4 }
  ];
  const bin = temporary(t);
  fs.writeFileSync(path.join(bin, "pakemin"), `#!/bin/sh\nexec "${process.execPath}" "${BIN}" "$@"\n`, { mode: 0o755 });
  for (const { name, manifest, change, head = "change", step, warning } of cases) {
    const root = repository(t, manifest);
    change(root);
    commit(root);
    const env = { ...cleanEnvironment(), PATH: `${bin}${path.delimiter}${process.env.PATH}`, PR_HEAD: git(root, "rev-parse", head) };
    git(root, "checkout", "-q", "main");
    git(root, "merge", "-q", "--no-ff", "-m", "merge", "change");
    const runStep = (lines) => spawnSync("bash", ["-e", "-c", lines.join("\n")], { cwd: root, encoding: "utf8", env });
    assert.equal(runStep(CI_STEP).status, step, name);
    const warned = runStep(CI_WARNING_STEP);
    assert.equal(warned.status, warning, `${name}, with the warning step`);
    assert.equal(warned.stdout.includes("::warning"), name === "requires review", name);
  }
});

const UNPREFIXED = MANIFEST.replace('include: ["packages/app/src/**"]', 'include: ["src/**"]');
const STRICT_PACKAGE = { "packages/app/.ai/pakemin.yaml": `${NO_RULES}rules:\n  - id: app.locked\n    type: forbidden-paths\n    scope: repository\n    paths: ["packages/app/**"]\n` };

// One entry for each point in the guide's limits, with the exact text. Every change passes, so a change in behavior or in
// the text must also change the other.
const PASSING = {
  "Deleting a test or moving it to another package counts as a test change.": [
    { change: (root) => { edit(root, APP); fs.rmSync(path.join(root, APP_TEST)); } },
    { change: (root) => { edit(root, APP); move(root, APP_TEST, "packages/app-web/test/moved.js"); } }
  ],
  "Moving source into the test folder of the same package, such as `packages/app/test/moved.js`, counts as a test change.": [
    { change: (root) => move(root, APP, "packages/app/test/moved.js") }
  ],
  "Adding a symlink or submodule inside a test folder, such as `packages/app/test/unit`, counts as a test change.": [
    { change: (root) => { edit(root, APP); link(root, "../../../docs", "packages/app/test/unit"); } },
    { change: (root) => { edit(root, APP); nestedRepository(root, "packages/app/test/unit"); } }
  ],
  "Code outside `src`, such as `packages/app/lib/index.js`, does not need tests. Letter case matters: `packages/app/Src/index.js` is also outside `src`.": [
    { change: (root) => write(root, { "packages/app/lib/index.js": "new\n" }) },
    { change: (root) => write(root, { "packages/app/Src/index.js": "new\n" }), caseSensitive: true }
  ],
  "A new package inside an allowed folder, such as `packages/app/plugins/api` or `docs/api`, does not need to be registered.": [
    { change: (root) => write(root, { "packages/app/plugins/api/package.json": "{}\n", "packages/app/plugins/api/src/index.js": "new\n" }) },
    { change: (root) => write(root, { "docs/api/package.json": "{}\n", "docs/api/src/index.js": "new\n" }) }
  ],
  "A new submodule inside a package, such as `packages/app/lib`, passes if `.gitmodules` does not change. The check does not see the files in it.": [
    { change: (root) => nestedRepository(root, "packages/app/lib") }
  ],
  "A root file that the manifest lists but that does not exist yet, such as `AGENTS.md`, can be added as a submodule if `.gitmodules` does not change.": [
    { change: (root) => nestedRepository(root, "AGENTS.md") }
  ],
  "A manifest inside a package is not read when you check from the root. The report does not mention it. `pakemin validate` prints a warning.": [
    { change: (root) => edit(root, APP, APP_TEST), files: STRICT_PACKAGE }
  ],
  "Patterns start at the Git root. `src/**` does not match `packages/app/src/index.js`.": [
    { change: (root) => edit(root, APP), manifest: UNPREFIXED }
  ]
};

test("every documented limit has a case", () => {
  assert.deepEqual([...LIMITS].sort(), Object.keys(PASSING).sort());
  assert.notEqual(UNPREFIXED, MANIFEST);
});

for (const [limit, cases] of Object.entries(PASSING)) {
  test(`monorepo guide limit: ${limit}`, (t) => {
    for (const { change, manifest = MANIFEST, files, caseSensitive } of cases) {
      if (caseSensitive && !hasCaseSensitiveFiles(t)) continue;
      assert.deepEqual(check(t, manifest, change, files), { exit: 0, violated: [] });
    }
  });
}

// Runs the local command before and after the commit, and the CI command after it. All must agree.
function check(t, manifest, change, files = {}) {
  const root = repository(t, manifest, files);
  change(root);
  git(root, "add", "-A");
  const local = outcome(root, LOCAL_CHECK);
  commit(root);
  assert.deepEqual(outcome(root, LOCAL_CHECK), local);
  assert.deepEqual(outcome(root, CI_CHECK), local);
  return local;
}

function repository(t, manifest, files = {}) {
  const root = temporary(t);
  write(root, { ".ai/pakemin.yaml": manifest, "package.json": "{}\n", "docs/README.md": "docs\n", ".github/workflows/ci.yml": "name: CI\n", ...files });
  for (const name of ["app", "app-web"]) for (const folder of ["src", "test"]) write(root, { [`packages/${name}/${folder}/index.js`]: `${name} ${folder}\n`.repeat(20) });
  git(root, "init", "-q");
  git(root, "symbolic-ref", "HEAD", "refs/heads/main");
  commit(root);
  git(root, "update-ref", "refs/remotes/origin/main", "main");
  git(root, "checkout", "-qb", "change");
  return root;
}

function temporary(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-monorepo-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function hasCaseSensitiveFiles(t) {
  const directory = temporary(t);
  fs.writeFileSync(path.join(directory, "a"), "");
  return !fs.existsSync(path.join(directory, "A"));
}

// The merge base is calculated here instead of running the documented command in a shell.
function run(root, args) {
  const resolved = args.map((argument) => argument.replace(/\$\(git merge-base (\S+) HEAD\)/, (_, branch) => mergeBase(root, branch)));
  return spawnSync(process.execPath, [BIN, "check", ...resolved], { cwd: root, encoding: "utf8", env: cleanEnvironment() });
}

// Empty when the branch does not exist, as in a shell.
function mergeBase(root, branch) { return spawnSync("git", ["merge-base", branch, "HEAD"], { cwd: root, encoding: "utf8", env: cleanEnvironment() }).stdout.trim(); }

function outcome(root, args) {
  const result = run(root, args);
  assert.equal(result.stderr, "");
  const violated = JSON.parse(result.stdout).evaluations.filter((evaluation) => evaluation.state === "violated").map((evaluation) => evaluation.ruleId).sort();
  return { exit: result.status, violated };
}

function marked(name) {
  const [, ...found] = GUIDE.split(`<!-- test: ${name} -->\n`);
  assert.equal(found.length, 1, `the guide has one "${name}" marker`);
  return found[0];
}

function block(name) { return marked(name).match(/^```\w+\n([\s\S]*?)\n```/)[1]; }

function results() {
  const [, , ...rows] = marked("results").split("\n\n")[0].trim().split("\n");
  const found = new Map();
  for (const row of rows) {
    const [change, exit, rules] = row.split("|").slice(1, -1).map((cell) => cell.trim());
    assert.ok(!found.has(change), `the results table lists "${change}" once`);
    found.set(change, { exit: Number(exit.replaceAll("`", "")), rules: rules === "-" ? [] : rules.replaceAll("`", "").split(", ").sort() });
  }
  return found;
}

function limits() { return marked("limits").split("\n\n")[0].trim().split("\n").map((line) => line.replace(/^- /, "")); }

function commandArguments(command) {
  assert.ok(CHECK_COMMAND.test(command) && !command.includes("\n"), `not an accepted check command: ${command}`);
  return command.match(new RegExp(`--(?:baseline|target)=${REVISION}|--working-tree`, "g"));
}

function workflow(text) {
  const found = [...text.matchAll(/^```yaml\n(# \.github\/workflows\/pakemin\.yml\n[\s\S]*?)^```$/gm)];
  assert.equal(found.length, 1, "the document has one workflow");
  return found[0][1];
}

// The check step of the workflow and its variant that reports exit 2 as a warning. These run in a shell, so every line must
// be one that is known here.
function ciSteps() {
  const known = new Set([
    'if [ "$(git rev-parse HEAD^2)" != "$PR_HEAD" ]; then',
    'echo "::error title=Pakemin::HEAD is not the merge commit of this pull request."',
    "exit 4",
    "fi",
    "pakemin check --baseline=HEAD^1 --target=HEAD",
    "code=0",
    "pakemin check --baseline=HEAD^1 --target=HEAD || code=$?",
    'if [ "$code" -eq 2 ]; then',
    'echo "::warning title=Pakemin::Human review required. See the report in this log."',
    "exit 0",
    'exit "$code"'
  ]);
  const { name, on, permissions, jobs, ...other } = parse(workflow(CI_GUIDE));
  assert.equal(name, "Pakemin");
  assert.deepEqual(on, { pull_request: { types: ["opened", "synchronize", "reopened", "edited"] } });
  assert.deepEqual(permissions, { contents: "read" });
  assert.deepEqual(other, {});
  const { check: job, ...otherJobs } = jobs;
  assert.deepEqual(otherJobs, {});
  assert.deepEqual(Object.keys(job).sort(), ["name", "runs-on", "steps", "timeout-minutes"]);
  const variants = [...CI_GUIDE.matchAll(/^```yaml\n( +- name: [\s\S]*?)^```$/gm)];
  assert.equal(variants.length, 1, "the CI guide has one step variant");

  return [job.steps.at(-1), ...parse(variants[0][1])].map(({ run: script, ...step }) => {
    // Another key, such as continue-on-error, could turn a failure into a success.
    assert.deepEqual(step, { name: "Check pull request against governance", env: { PR_HEAD: "${{ github.event.pull_request.head.sha }}" } });
    const lines = script.trimEnd().split("\n").map((line) => line.trim());
    for (const line of lines) assert.ok(known.has(line), `unknown line in a CI step: ${JSON.stringify(line)}`);
    return lines;
  });
}

// Adds the documented path and rule for a new package.
function register(manifest) {
  const edited = parse(manifest);
  edited.rules.find((rule) => rule.id === "repository.known-packages").paths.push(...parse(block("new-package-path")));
  edited.rules.push(...parse(block("new-package-rule")));
  return stringify(edited);
}

function without(manifest, ...ids) {
  const edited = parse(manifest);
  const rules = edited.rules.filter((rule) => !ids.includes(rule.id));
  assert.equal(rules.length, edited.rules.length - ids.length, `the manifest has the rules ${ids.join(", ")}`);
  return stringify({ ...edited, rules });
}

// Adds a change with tests to main in the remote repository, so a local or forked main is behind.
function mergeByColleague(t, remote) {
  const colleague = path.join(temporary(t), "colleague");
  git(path.dirname(colleague), "clone", "-q", "--branch", "main", remote, colleague);
  edit(colleague, APP, APP_TEST);
  commit(colleague);
  git(colleague, "push", "-q", "origin", "main");
}

function edit(root, ...files) { for (const file of files) fs.appendFileSync(path.join(root, file), "changed\n"); }

function move(root, from, to) { fs.renameSync(path.join(root, from), path.join(root, to)); }

function link(root, target, name) {
  fs.rmSync(path.join(root, name), { recursive: true, force: true });
  fs.symlinkSync(target, path.join(root, name), "dir");
}

function submodule(root, name) {
  // Git stages a nested repository as a submodule only when the index has no files below its path.
  git(root, "rm", "-rq", "--cached", name);
  fs.rmSync(path.join(root, name), { recursive: true });
  nestedRepository(root, name);
  write(root, { ".gitmodules": `[submodule "${name}"]\n\tpath = ${name}\n\turl = https://example.com/app.git\n` });
}

function nestedRepository(root, name) {
  write(root, { [`${name}/src/index.js`]: "new\n" });
  git(path.join(root, name), "init", "-q");
  commit(path.join(root, name));
}

function write(root, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
}

function commit(root) {
  git(root, "add", "-A");
  git(root, "commit", "-qm", "commit");
}

function git(cwd, ...args) {
  const result = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd, encoding: "utf8", env: cleanEnvironment() });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

// Variables such as GIT_DIR, set when tests run from a Git hook, would point these commands at another repository.
function cleanEnvironment() { return Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith("GIT_"))); }

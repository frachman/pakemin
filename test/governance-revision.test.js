import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../bin/pakemin.js");
const SCOPES = 'formatVersion: "0"\nscopes:\n  - id: repository\n    paths: ["**"]\n';
const requires = (when) => `${SCOPES}rules:\n  - id: repository.source-change-requires-tests\n    type: changed-path-requires-changed-path\n    scope: repository\n    when:\n      changedPaths:\n        include: ["${when}"]\n    require:\n      changedPaths:\n        include: ["test/**"]\n`;
const forbids = (id, pattern) => `  - id: ${id}\n    type: forbidden-paths\n    scope: repository\n    paths: ["${pattern}"]\n`;
const REQUIRES_TESTS = requires("src/**");
const REVIEWS_GOVERNANCE = `${SCOPES}rules:\n  - id: repository.governance-change-requires-review\n    type: changed-path-requires-review\n    scope: repository\n    paths: [".ai/pakemin.yaml", ".ai/governance/**"]\n`;
const UNKNOWN_RULE = `${SCOPES}rules:\n  - id: repository.future\n    type: future\n    scope: repository\n    paths: ["x"]\n`;
const OUTSIDE_EXCEPTION = `${SCOPES}  - id: docs\n    parent: repository\n    paths: ["docs/**"]\nrules:\n${forbids("repository.locked", "locked/**")}exceptions:\n  - id: exception.misplaced\n    rule: repository.locked\n    scope: docs\n    paths: ["locked/a.txt"]\n    reason: Outside its scope.\n    approvedBy: maintainer\n`;

test("a change cannot loosen the rule it breaks", () => {
  for (const [name, loosened] of [["retargeted", requires("lib/**")], ["removed", SCOPES]]) {
    const root = repository({ ".ai/pakemin.yaml": REQUIRES_TESTS, "src/app.js": "one\n" });
    write(root, { ".ai/pakemin.yaml": loosened, "src/app.js": "two\n" });
    commit(root);
    const report = check(root, 1, "--baseline=HEAD^", "--target=HEAD");
    assert.equal(report.outcome, "fail", name);
    assert.equal(report.evaluations[0].reasonCode, "required-changed-path-missing", name);
  }
});

test("a change cannot remove the review rule that covers the manifest", () => {
  const root = repository({ ".ai/pakemin.yaml": REVIEWS_GOVERNANCE });
  write(root, { ".ai/pakemin.yaml": SCOPES });
  commit(root);
  assert.equal(check(root, 2, "--baseline=HEAD^", "--target=HEAD").outcome, "requires-review");
});

test("a stricter rule applies from the next baseline", () => {
  const root = repository({ ".ai/pakemin.yaml": SCOPES, "locked/a.txt": "one\n" });
  write(root, { ".ai/pakemin.yaml": `${SCOPES}rules:\n${forbids("repository.locked", "locked/**")}`, "locked/a.txt": "two\n" });
  commit(root);
  assert.deepEqual(check(root, 0, "--baseline=HEAD^", "--target=HEAD").evaluations, []);
  write(root, { "locked/a.txt": "three\n" });
  commit(root);
  assert.equal(check(root, 1, "--baseline=HEAD^", "--target=HEAD").outcome, "fail");
});

test("the same two commits give the same report from any checkout", () => {
  const root = repository({ ".ai/pakemin.yaml": REQUIRES_TESTS, "src/app.js": "one\n" });
  const baseline = git(root, "rev-parse", "HEAD");
  write(root, { ".ai/pakemin.yaml": SCOPES, "src/app.js": "two\n" });
  commit(root);
  const target = git(root, "rev-parse", "HEAD");
  const args = [`--baseline=${baseline}`, `--target=${target}`];
  const expected = run(root, args).stdout;
  assert.equal(JSON.parse(expected).outcome, "fail");

  const states = {
    "baseline checked out": () => git(root, "checkout", "-q", baseline),
    "manifest edited": () => write(root, { ".ai/pakemin.yaml": UNKNOWN_RULE }),
    "manifest edit staged": () => git(root, "add", "-A"),
    "manifest deleted": () => fs.rmSync(path.join(root, ".ai"), { recursive: true })
  };
  for (const [state, enter] of Object.entries(states)) {
    enter();
    assert.equal(run(root, args).stdout, expected, state);
  }
});

test("uncommitted rules do not apply to a working-tree check", () => {
  const root = repository({ ".ai/pakemin.yaml": REQUIRES_TESTS, "src/app.js": "one\n" });
  write(root, { ".ai/pakemin.yaml": SCOPES, "src/app.js": "two\n" });
  assert.equal(check(root, 1, "--baseline=HEAD", "--working-tree").outcome, "fail");
});

test("rules can be tried with a local commit that is then removed", () => {
  const root = repository({ ".ai/pakemin.yaml": SCOPES, "src/app.js": "one\n" });
  write(root, { ".ai/pakemin.yaml": REQUIRES_TESTS, "src/app.js": "two\n" });
  git(root, "commit", "-qm", "Try governance rules", ".ai/pakemin.yaml");
  assert.equal(check(root, 1, "--baseline=HEAD", "--working-tree").outcome, "fail");
  git(root, "reset", "-q", "--soft", "HEAD^");
  assert.equal(fs.readFileSync(path.join(root, ".ai/pakemin.yaml"), "utf8"), REQUIRES_TESTS);
  assert.equal(fs.readFileSync(path.join(root, "src/app.js"), "utf8"), "two\n");
  assert.equal(git(root, "rev-list", "--count", "HEAD"), "1");
});

test("an include is read from the baseline even when the manifest is unchanged", () => {
  const manifest = `${SCOPES}includes: [governance/rules.yaml]\n`;
  const root = repository({ ".ai/pakemin.yaml": manifest, ".ai/governance/rules.yaml": `rules:\n${forbids("repository.locked", "locked/**")}`, "locked/a.txt": "one\n" });
  write(root, { ".ai/governance/rules.yaml": "rules: []\n", "locked/a.txt": "two\n" });
  commit(root);
  assert.equal(check(root, 1, "--baseline=HEAD^", "--target=HEAD").evaluations[0].source.document, ".ai/governance/rules.yaml");
});

test("the first manifest needs a maintainer decision", () => {
  const cases = {
    "no .ai in the baseline": [{ "readme.txt": "text\n" }, SCOPES, "."],
    ".ai without a manifest": [{ ".ai/README.md": "text\n" }, SCOPES, "."],
    "a new subdirectory": [{ "readme.txt": "text\n" }, SCOPES, "packages/app"]
  };
  for (const [name, [files, manifest, directory]] of Object.entries(cases)) {
    const root = repository(files);
    write(root, { [path.posix.join(directory, ".ai/pakemin.yaml")]: manifest });
    commit(root);
    const errors = configurationErrors(root, [directory, "--baseline=HEAD^", "--target=HEAD"]);
    assert.deepEqual(errors, [{
      code: "manifest-not-in-baseline",
      revision: "baseline",
      source: { document: ".ai/pakemin.yaml", field: "" },
      message: "baseline: .ai/pakemin.yaml: manifest-not-in-baseline. Only the target has a manifest. A maintainer must review and merge the first manifest before the check can evaluate changes."
    }], name);
  }
});

test("errors in the first manifest are reported too", () => {
  const root = repository({ "readme.txt": "text\n" });
  write(root, { ".ai/pakemin.yaml": UNKNOWN_RULE });
  commit(root);
  assert.deepEqual(summary(configurationErrors(root, ["--baseline=HEAD^", "--target=HEAD"])), ["baseline manifest-not-in-baseline", "target unknown-rule-type"]);
});

test("a repository without governance reports one missing manifest", () => {
  const root = repository({ "readme.txt": "text\n" });
  for (const target of ["--target=HEAD", "--working-tree"]) {
    assert.deepEqual(summary(configurationErrors(root, ["--baseline=HEAD", target])), ["baseline missing-manifest"]);
  }
});

test("a change cannot leave unusable governance behind", () => {
  const cases = {
    "invalid manifest": [(root) => write(root, { ".ai/pakemin.yaml": UNKNOWN_RULE }), ["target unknown-rule-type"]],
    "deleted manifest": [(root) => fs.rmSync(path.join(root, ".ai/pakemin.yaml")), ["target missing-manifest"]],
    "exception outside its scope": [(root) => write(root, { ".ai/pakemin.yaml": OUTSIDE_EXCEPTION }), ["target exception-outside-scope"]]
  };
  for (const [name, [change, expected]] of Object.entries(cases)) {
    const root = repository({ ".ai/pakemin.yaml": SCOPES, ".ai/README.md": "text\n" });
    change(root);
    assert.deepEqual(summary(configurationErrors(root, ["--baseline=HEAD", "--working-tree"])), expected, `${name}, uncommitted`);
    commit(root);
    assert.deepEqual(summary(configurationErrors(root, ["--baseline=HEAD^", "--target=HEAD"])), expected, `${name}, committed`);
  }
});

test("a broken baseline is located and explains the bypass", () => {
  const root = repository({ ".ai/pakemin.yaml": OUTSIDE_EXCEPTION });
  write(root, { ".ai/pakemin.yaml": SCOPES });
  commit(root);
  assert.deepEqual(configurationErrors(root, ["--baseline=HEAD^", "--target=HEAD"]), [{
    code: "exception-outside-scope",
    revision: "baseline",
    source: { document: ".ai/pakemin.yaml", field: "/exceptions/0/paths/0" },
    path: "locked/a.txt",
    message: "baseline: .ai/pakemin.yaml /exceptions/0/paths/0: exception-outside-scope (locked/a.txt). A change cannot repair the baseline's governance without a one-time maintainer bypass."
  }]);
});

test("errors in both revisions are reported, baseline first", () => {
  const root = repository({ ".ai/pakemin.yaml": UNKNOWN_RULE });
  write(root, { ".ai/pakemin.yaml": "[" });
  commit(root);
  assert.deepEqual(summary(configurationErrors(root, ["--baseline=HEAD^", "--target=HEAD"])), ["baseline unknown-rule-type", "target invalid-yaml"]);
});

test("an ambiguous changed path can be repaired by a separate change", () => {
  const scope = (id, pattern) => `  - id: ${id}\n    parent: repository\n    paths: ["${pattern}"]\n`;
  const root = repository({ ".ai/pakemin.yaml": `${SCOPES}${scope("app", "apps/**")}${scope("docs", "apps/docs/**")}` });
  write(root, { "apps/docs/index.md": "text\n" });
  commit(root);
  const errors = configurationErrors(root, ["--baseline=HEAD^", "--target=HEAD"]);
  assert.deepEqual(summary(errors), ["baseline ambiguous-scope-match", "baseline ambiguous-scope-match"]);
  assert.match(errors[0].message, /Repair the scopes in a separate change that does not touch this path\.$/);
  write(root, { ".ai/pakemin.yaml": `${SCOPES}${scope("app", "apps/**")}` });
  commit(root);
  assert.equal(check(root, 0, "--baseline=HEAD^", "--target=HEAD").outcome, "pass");
});

test("a moved baseline branch cannot hide a missing test change", () => {
  const root = repository({ ".ai/pakemin.yaml": REQUIRES_TESTS, "src/app.js": "one\n", "test/app.test.js": "one\n" });
  const fork = git(root, "rev-parse", "HEAD");
  write(root, { "test/app.test.js": "two\n" });
  commit(root);
  const main = git(root, "rev-parse", "HEAD");
  git(root, "checkout", "-q", "-b", "feature", fork);
  write(root, { "src/app.js": "two\n" });
  commit(root);
  const envelope = runtimeErrors(root, [`--baseline=${main}`, "--target=feature"]);
  assert.equal(envelope[0].code, "invalid-comparison");
  assert.equal(check(root, 1, `--baseline=${fork}`, "--target=feature").outcome, "fail");
});

test("a pull request merge commit is checked with the current rules", () => {
  const root = repository({ ".ai/pakemin.yaml": SCOPES, "locked/a.txt": "one\n" });
  const fork = git(root, "rev-parse", "HEAD");
  write(root, { ".ai/pakemin.yaml": `${SCOPES}rules:\n${forbids("repository.locked", "locked/**")}` });
  commit(root);
  const main = git(root, "rev-parse", "HEAD");
  git(root, "checkout", "-q", "-b", "feature", fork);
  write(root, { "locked/a.txt": "two\n" });
  commit(root);
  git(root, "checkout", "-q", "--detach", main);
  git(root, "merge", "-q", "--no-ff", "-m", "merge", "feature");
  const clone = path.join(temporary(), "clone");
  git(root, "branch", "merge");
  git(root, "clone", "-q", "--depth=2", "--branch=merge", `file://${root}`, clone);
  assert.equal(check(clone, 1, "--baseline=HEAD^1", "--target=HEAD").outcome, "fail");
});

test("comparison errors come before governance errors", () => {
  const root = repository({ ".ai/pakemin.yaml": UNKNOWN_RULE });
  git(root, "checkout", "-q", "--orphan", "other");
  commit(root);
  git(root, "branch", "-m", "unrelated");
  const [first] = git(root, "for-each-ref", "--format=%(objectname)", "refs/heads").split("\n").filter((oid) => oid !== git(root, "rev-parse", "HEAD"));
  assert.equal(runtimeErrors(root, [`--baseline=${first}`, "--target=HEAD"])[0].code, "invalid-comparison");
});

test("governance files used by a working-tree target must be in the Git index", () => {
  const root = repository({ ".ai/pakemin.yaml": SCOPES });
  write(root, { ".ai/pakemin.yaml": `${SCOPES}includes: [governance/rules.yaml]\n`, ".ai/governance/rules.yaml": "rules: []\n" });
  const args = ["--baseline=HEAD", "--working-tree"];
  const expected = [{
    code: "governance-file-untracked",
    revision: "target",
    source: { document: ".ai/governance/rules.yaml", field: "" },
    message: "target: .ai/governance/rules.yaml: governance-file-untracked. Stage the file with git add, using --force if Git ignores it."
  }];
  assert.deepEqual(configurationErrors(root, args), expected);
  write(root, { ".git/info/exclude": ".ai/governance/\n" });
  assert.deepEqual(configurationErrors(root, args), expected);
  git(root, "add", "--force", ".ai/governance/rules.yaml");
  check(root, 0, ...args);
  git(root, "rm", "-q", "--cached", ".ai/pakemin.yaml");
  assert.deepEqual(summary(configurationErrors(root, args)), ["target governance-file-untracked"]);
});

test("an untracked first manifest reports both problems", () => {
  const root = repository({ "readme.txt": "text\n" });
  write(root, { "app/.ai/pakemin.yaml": SCOPES });
  assert.deepEqual(summary(configurationErrors(root, ["app", "--baseline=HEAD", "--working-tree"])), ["baseline manifest-not-in-baseline", "target governance-file-untracked"]);
});

test("rules match paths from the Git root when a subdirectory is verified", () => {
  const root = repository({ "app/.ai/pakemin.yaml": `${SCOPES}rules:\n${forbids("repository.locked", "app/locked/**")}`, "app/locked/a.txt": "one\n" });
  write(root, { "app/locked/a.txt": "two\n" });
  commit(root);
  assert.equal(run(root, ["app", "--baseline=HEAD^", "--target=HEAD"]).status, 1);
});

test("failures to verify never exit 1", (t) => {
  const root = repository({ ".ai/pakemin.yaml": SCOPES });
  const oid = git(root, "rev-parse", "HEAD:.ai/pakemin.yaml");
  fs.rmSync(path.join(root, ".git/objects", oid.slice(0, 2), oid.slice(2)));
  assert.deepEqual(runtimeErrors(root, ["--baseline=HEAD", "--target=HEAD"]), [{ code: "governance-read-failed", message: "cannot read .ai/pakemin.yaml" }]);

  if (process.platform === "win32" || process.getuid() === 0) return t.diagnostic("file permission case skipped");
  const unreadable = repository({ ".ai/pakemin.yaml": SCOPES });
  fs.chmodSync(path.join(unreadable, ".ai/pakemin.yaml"), 0);
  assert.deepEqual(runtimeErrors(unreadable, ["--baseline=HEAD", "--working-tree"]), [{ code: "governance-read-failed", message: "cannot read .ai/pakemin.yaml" }]);
});

test("the v0.2.3 CI recipe still works", () => {
  const recipe = (root) => spawnSync("sh", ["-ec", `
    target="$(git rev-parse HEAD)"
    baseline="$(git rev-parse HEAD^1)"
    "$NODE" "$BIN" check --baseline="$target" --target="$target" >/dev/null
    git checkout --quiet --detach "$baseline"
    "$NODE" "$BIN" check --baseline="$baseline" --target="$target"
  `], { cwd: root, encoding: "utf8", env: { ...process.env, NODE: process.execPath, BIN } });
  for (const [files, status] of [[{ "src/app.js": "two\n", "test/app.test.js": "two\n" }, 0], [{ "src/app.js": "two\n", ".ai/pakemin.yaml": SCOPES }, 1], [{ ".ai/pakemin.yaml": "[" }, 3]]) {
    const root = repository({ ".ai/pakemin.yaml": REQUIRES_TESTS, "src/app.js": "one\n", "test/app.test.js": "one\n" });
    write(root, files);
    commit(root);
    const result = recipe(root);
    assert.equal(result.status, status, result.stderr);
  }
});

function run(root, args) {
  return spawnSync(process.execPath, [BIN, "check", ...args], { cwd: root, encoding: "utf8" });
}

function check(root, status, ...args) {
  const result = run(root, args);
  assert.equal(result.status, status, result.stderr || result.stdout);
  assert.equal(result.stderr, "");
  return JSON.parse(result.stdout);
}

function configurationErrors(root, args) { return envelope(root, args, "configuration", 3).errors; }

function runtimeErrors(root, args) { return envelope(root, args, "runtime", 4).errors; }

function envelope(root, args, errorKind, exitCode) {
  const result = run(root, args);
  assert.equal(result.status, exitCode, result.stderr || result.stdout);
  assert.equal(result.stdout, "");
  const { errors, ...rest } = JSON.parse(result.stderr);
  assert.deepEqual(rest, { errorKind, contractVersion: "1", exitCode });
  return { errors };
}

function summary(errors) { return errors.map((error) => `${error.revision} ${error.code}`); }

function temporary() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-revision-"))); }

function repository(files) {
  const root = temporary();
  git(root, "init", "-q");
  git(root, "config", "user.name", "Pakemin Test");
  git(root, "config", "user.email", "pakemin@example.com");
  write(root, files);
  commit(root);
  return root;
}

function write(root, files) {
  for (const [name, contents] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
  }
}

function commit(root) {
  git(root, "add", "-A");
  git(root, "commit", "-qm", "commit");
}

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

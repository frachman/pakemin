import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

import { classifyInputs } from "../src/verification/changes.js";
import { collectChanges, resolveComparison, resolveRepository } from "../src/verification/index.js";

// Variables such as GIT_DIR, set when tests run from a Git hook, would point Git at another repository.
for (const name of Object.keys(process.env)) if (name.toUpperCase().startsWith("GIT_")) delete process.env[name];

const IDENTITY = {
  GIT_AUTHOR_NAME: "Pakemin Test",
  GIT_AUTHOR_EMAIL: "pakemin@example.com",
  GIT_COMMITTER_NAME: "Pakemin Test",
  GIT_COMMITTER_EMAIL: "pakemin@example.com",
  GIT_AUTHOR_DATE: "2020-01-01T00:00:00Z",
  GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z"
};

function git(cwd, args, env = process.env) {
  const result = spawnSync("git", args, { cwd, env: { ...process.env, ...env }, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function write(root, name, contents) { const file = path.join(root, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, contents); }
function temporary(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }

function baseRepository() {
  const root = temporary("pakemin-collection-");
  git(root, ["init", "-q"], IDENTITY);
  write(root, "old-name.txt", Array.from({ length: 200 }, (_, index) => `line-${index}\n`).join(""));
  write(root, "modify.txt", "before\n");
  write(root, "delete.txt", "gone\n");
  write(root, "keep.txt", "keep\n");
  git(root, ["add", "-A"], IDENTITY);
  git(root, ["commit", "-qm", "base"], IDENTITY);
  const baseline = git(root, ["rev-parse", "HEAD"], IDENTITY);
  write(root, "added.txt", "new\n");
  write(root, "modify.txt", "after\n");
  fs.rmSync(path.join(root, "delete.txt"));
  git(root, ["mv", "old-name.txt", "new-name.txt"], IDENTITY);
  fs.appendFileSync(path.join(root, "new-name.txt"), "tail\n");
  git(root, ["add", "-A"], IDENTITY);
  git(root, ["commit", "-qm", "second"], IDENTITY);
  const target = git(root, ["rev-parse", "HEAD"], IDENTITY);
  return { root, baseline, target };
}

test("collects added, modified, deleted, and renamed entries as normalized data", () => {
  const { root, baseline, target } = baseRepository();
  const before = git(root, ["status", "--porcelain"], IDENTITY);
  assert.deepEqual(collectChanges(root, baseline, target), { ok: true, changes: [
    { kind: "added", path: "added.txt" },
    { kind: "deleted", path: "delete.txt" },
    { kind: "modified", path: "modify.txt" },
    { kind: "renamed", oldPath: "old-name.txt", newPath: "new-name.txt" }
  ] });
  assert.equal(git(root, ["status", "--porcelain"], IDENTITY), before);
  assert.equal(git(root, ["rev-parse", "HEAD"], IDENTITY), target);
});

test("resolves a comparison to full commit object IDs", () => {
  const { root, baseline, target } = baseRepository();
  assert.deepEqual(resolveComparison(root, baseline, target), { ok: true, comparison: { source: "git", baseline, target, reproducible: true } });
  assert.deepEqual(resolveComparison(root, baseline, "working-tree"), { ok: true, comparison: { source: "git", baseline, target: "working-tree", reproducible: false } });
});

test("returns an empty change set when baseline equals target", () => {
  const { root, target } = baseRepository();
  assert.deepEqual(collectChanges(root, target, target), { ok: true, changes: [] });
});

test("collects working-tree changes without a target revision", () => {
  const { root, baseline } = baseRepository();
  write(root, "later.txt", "uncommitted\n");
  write(root, "modify.txt", "working\n");
  assert.deepEqual(collectChanges(root, baseline, "working-tree"), { ok: true, changes: [
    { kind: "added", path: "added.txt" },
    { kind: "deleted", path: "delete.txt" },
    { kind: "modified", path: "modify.txt" },
    { kind: "renamed", oldPath: "old-name.txt", newPath: "new-name.txt" }
  ] });
});

test("reports a non-resolving revision as invalid-comparison", () => {
  const { root, target } = baseRepository();
  const result = collectChanges(root, "not-a-revision", target);
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, [{ code: "invalid-comparison", message: "baseline revision does not resolve: not-a-revision" }]);
  assert.equal(collectChanges(root, target, "not-a-revision").errors[0].code, "invalid-comparison");
});

test("reports a path outside any git work tree as change-collection-failed", () => {
  const outside = temporary("pakemin-outside-");
  const result = resolveRepository(outside);
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.map((error) => error.code), ["change-collection-failed"]);
});

test("reports a corrupt git environment as change-collection-failed", () => {
  const { root } = baseRepository();
  const previous = process.env.GIT_DIR;
  process.env.GIT_DIR = path.join(temporary("pakemin-gitdir-"), "missing");
  try {
    const result = resolveRepository(root);
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors.map((error) => error.code), ["change-collection-failed"]);
  } finally {
    if (previous === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = previous;
  }
});

test("the prescribed diff command never emits copy status", () => {
  const root = temporary("pakemin-copies-");
  git(root, ["init", "-q"], IDENTITY);
  write(root, "copy-src.txt", "source\n");
  git(root, ["add", "-A"], IDENTITY);
  git(root, ["commit", "-qm", "source"], IDENTITY);
  const baseline = git(root, ["rev-parse", "HEAD"], IDENTITY);
  write(root, "copy-dst.txt", "source\n");
  git(root, ["add", "-A"], IDENTITY);
  git(root, ["commit", "-qm", "copy"], IDENTITY);
  const target = git(root, ["rev-parse", "HEAD"], IDENTITY);
  assert.equal(git(root, ["diff", "-C", "-C", "--find-copies-harder", "--name-status", baseline, target], IDENTITY).includes("C"), true);
  const result = collectChanges(root, baseline, target);
  assert.deepEqual(result, { ok: true, changes: [{ kind: "added", path: "copy-dst.txt" }] });
  assert.deepEqual([...new Set(result.changes.map((change) => change.kind))].sort(), ["added"]);
});

test("collector output always passes Slice 3 change-set validation", () => {
  const { root, baseline, target } = baseRepository();
  const committed = collectChanges(root, baseline, target);
  assert.equal(classifyInputs({ source: "git", baseline, target, reproducible: true }, committed.changes), null);
  write(root, "later.txt", "uncommitted\n");
  const working = collectChanges(root, baseline, "working-tree");
  assert.equal(classifyInputs({ source: "git", baseline, target: "working-tree", reproducible: false }, working.changes), null);
});
function divergedRepository() {
  const { root, baseline: fork } = baseRepository();
  const branch = git(root, ["rev-parse", "HEAD"], IDENTITY);
  git(root, ["checkout", "-q", "--detach", fork], IDENTITY);
  write(root, "keep.txt", "moved on\n");
  git(root, ["commit", "-qam", "baseline branch moved on"], IDENTITY);
  return { root, fork, branch, ahead: git(root, ["rev-parse", "HEAD"], IDENTITY) };
}

test("a diverged baseline is rejected with local and CI guidance", () => {
  const { root, fork, branch, ahead } = divergedRepository();
  const { ok, errors } = resolveComparison(root, ahead, branch);
  assert.equal(ok, false);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, "invalid-comparison");
  assert.match(errors[0].message, new RegExp(`^baseline ${ahead} is not an ancestor of target ${branch}\\.`));
  assert.match(errors[0].message, new RegExp(`For a local check, use the output of: git merge-base ${ahead} ${branch}\\.`));
  assert.match(errors[0].message, /In CI, follow https:\/\/github\.com\/frachman\/pakemin\/blob\/master\/docs\/getting-started\/ci\.md instead\./);
  assert.doesNotMatch(errors[0].message, /shallow/);
  assert.equal(resolveComparison(root, fork, branch).ok, true);
});

test("a baseline newer than the target is rejected", () => {
  const { root, baseline, target } = baseRepository();
  assert.equal(resolveComparison(root, target, baseline).errors[0].code, "invalid-comparison");
});

test("a working-tree comparison requires the baseline to be an ancestor of HEAD", () => {
  const { root, fork, branch, ahead } = divergedRepository();
  assert.match(resolveComparison(root, branch, "working-tree").errors[0].message, new RegExp(`is not an ancestor of HEAD ${ahead}\\.`));
  assert.equal(resolveComparison(root, fork, "working-tree").ok, true);
});

test("a shallow clone accepts HEAD^1 of a merge and explains missing history", () => {
  const { root, fork, branch, ahead } = divergedRepository();
  git(root, ["merge", "-q", "--no-ff", "-m", "merge", branch], IDENTITY);
  git(root, ["branch", "pull"], IDENTITY);
  const clone = path.join(temporary("pakemin-shallow-"), "clone");
  git(root, ["clone", "-q", "--depth=2", "--branch=pull", `file://${root}`, clone], IDENTITY);
  assert.equal(resolveComparison(clone, "HEAD^1", "HEAD").comparison.baseline, ahead);

  // The fork point is an ancestor, but the clone does not have the commits that connect it.
  git(root, ["branch", "fork", fork], IDENTITY);
  git(root, ["branch", "tip", ahead], IDENTITY);
  const cut = path.join(temporary("pakemin-shallow-"), "clone");
  git(root, ["clone", "-q", "--depth=1", "--no-single-branch", `file://${root}`, cut], IDENTITY);
  const { errors } = resolveComparison(cut, fork, ahead);
  assert.equal(errors[0].code, "invalid-comparison");
  assert.match(errors[0].message, /This clone is shallow/);
});

test("grafts and replacement objects do not change ancestry", () => {
  const { root, branch, ahead } = divergedRepository();
  write(root, ".git/info/grafts", `${branch} ${ahead}\n`);
  assert.equal(spawnSync("git", ["merge-base", "--is-ancestor", ahead, branch], { cwd: root }).status, 0);
  assert.equal(resolveComparison(root, ahead, branch).ok, false);
  fs.rmSync(path.join(root, ".git/info/grafts"));

  git(root, ["replace", "--graft", branch, ahead], IDENTITY);
  assert.equal(spawnSync("git", ["merge-base", "--is-ancestor", ahead, branch], { cwd: root }).status, 0);
  assert.equal(resolveComparison(root, ahead, branch).ok, false);
});

test("Git rename settings do not change the change set", () => {
  const root = temporary("pakemin-renames-");
  git(root, ["init", "-q"], IDENTITY);
  for (const name of ["a", "b", "c"]) write(root, `${name}.txt`, Array.from({ length: 50 }, (_, index) => `${name}-${index}\n`).join(""));
  git(root, ["add", "-A"], IDENTITY);
  git(root, ["commit", "-qm", "base"], IDENTITY);
  for (const name of ["a", "b", "c"]) { git(root, ["mv", `${name}.txt`, `moved-${name}.txt`], IDENTITY); fs.appendFileSync(path.join(root, `moved-${name}.txt`), "tail\n"); }
  git(root, ["commit", "-qam", "rename"], IDENTITY);
  const expected = { ok: true, changes: ["a", "b", "c"].map((name) => ({ kind: "renamed", oldPath: `${name}.txt`, newPath: `moved-${name}.txt` })) };
  assert.deepEqual(collectChanges(root, "HEAD^", "HEAD"), expected);
  for (const [key, value] of [["diff.renameLimit", "1"], ["diff.renames", "false"], ["diff.renames", "copies"]]) {
    git(root, ["config", key, value], IDENTITY);
    assert.deepEqual(collectChanges(root, "HEAD^", "HEAD"), expected, `${key}=${value}`);
    git(root, ["config", "--unset", key], IDENTITY);
  }
});

const LINES = Array.from({ length: 40 }, (_, index) => `line ${index}\n`);

// Git ignores the line endings when it scores this rename, unless an attribute marks the files as binary.
function renameWithLineEndings(root) {
  write(root, "a.txt", LINES.join("").replaceAll("\n", "\r\n"));
  git(root, ["add", "-A"], IDENTITY);
  git(root, ["commit", "-qm", "base"], IDENTITY);
  fs.rmSync(path.join(root, "a.txt"));
  write(root, "b.txt", LINES.join(""));
  git(root, ["add", "-A"], IDENTITY);
  git(root, ["commit", "-qm", "rename"], IDENTITY);
}

const RENAMED = { ok: true, changes: [{ kind: "renamed", oldPath: "a.txt", newPath: "b.txt" }] };

test("local Git attributes do not change the change set for two commits", () => {
  const attributes = "* -diff\n";
  const elsewhere = path.join(temporary("pakemin-attributes-"), "attributes");
  fs.writeFileSync(elsewhere, attributes);
  const sources = {
    "no attributes": () => {},
    ".gitattributes": (root) => write(root, ".gitattributes", attributes),
    "staged .gitattributes": (root) => { write(root, ".gitattributes", attributes); git(root, ["add", ".gitattributes"], IDENTITY); fs.rmSync(path.join(root, ".gitattributes")); },
    "info/attributes": (root) => write(root, ".git/info/attributes", attributes),
    "core.attributesFile": (root) => git(root, ["config", "core.attributesFile", elsewhere], IDENTITY)
  };
  for (const [name, apply] of Object.entries(sources)) {
    const root = temporary("pakemin-attributes-");
    git(root, ["init", "-q"], IDENTITY);
    renameWithLineEndings(root);
    apply(root);
    assert.deepEqual(collectChanges(root, "HEAD^", "HEAD"), RENAMED, name);
  }
});

test("two commits can be compared in linked worktrees, partial clones, and SHA-256 repositories", () => {
  const root = temporary("pakemin-layouts-");
  git(root, ["init", "-q"], IDENTITY);
  renameWithLineEndings(root);
  const parent = temporary("pakemin-layouts-");

  git(root, ["worktree", "add", "-q", "--detach", path.join(parent, "linked")], IDENTITY);
  assert.deepEqual(collectChanges(path.join(parent, "linked"), "HEAD^", "HEAD"), RENAMED);

  git(root, ["config", "uploadpack.allowFilter", "true"], IDENTITY);
  git(parent, ["clone", "-q", "--no-checkout", "--filter=blob:none", pathToFileURL(root).href, "partial"], IDENTITY);
  assert.deepEqual(collectChanges(path.join(parent, "partial"), "HEAD^", "HEAD"), RENAMED);

  const sha256 = path.join(parent, "sha256");
  git(parent, ["init", "-q", "--object-format=sha256", sha256], IDENTITY);
  renameWithLineEndings(sha256);
  assert.deepEqual(collectChanges(sha256, "HEAD^", "HEAD"), RENAMED);
});

test("user Git configuration does not affect a comparison of two commits", () => {
  const root = temporary("pakemin-config-");
  git(root, ["init", "-q"], IDENTITY);
  renameWithLineEndings(root);
  const home = temporary("pakemin-home-");
  // Git stops when it cannot read the order file, so the comparison only works if this setting is ignored.
  const setting = path.join(home, "missing");
  write(home, ".gitconfig", `[diff]\n\torderFile = ${setting.replaceAll("\\", "/")}\n`);
  const environments = {
    "home folder": { HOME: home },
    GIT_CONFIG_GLOBAL: { GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig") },
    GIT_CONFIG_SYSTEM: { GIT_CONFIG_SYSTEM: path.join(home, ".gitconfig") },
    GIT_CONFIG_COUNT: { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "diff.orderFile", GIT_CONFIG_VALUE_0: setting }
  };
  for (const [name, environment] of Object.entries(environments)) {
    withEnvironment(environment, () => {
      assert.notEqual(spawnSync("git", ["diff", "HEAD^", "HEAD"], { cwd: root }).status, 0, `${name} is in effect`);
      assert.deepEqual(collectChanges(root, "HEAD^", "HEAD"), RENAMED, name);
    });
  }
});

test("a temporary directory that cannot be created is reported", () => {
  const { root, baseline, target } = baseRepository();
  const missing = path.join(temporary("pakemin-tmp-"), "missing");
  withEnvironment({ TMPDIR: missing, TEMP: missing, TMP: missing }, () => {
    assert.deepEqual(collectChanges(root, baseline, target), { ok: false, errors: [{
      code: "change-collection-failed",
      message: `could not write a temporary directory in ${missing} (ENOENT); check that it exists, is writable, and has free space`
    }] });
  });
});

function withEnvironment(values, action) {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  try { action(); } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}

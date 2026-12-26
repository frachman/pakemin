import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { collectChanges } from "../src/verification/index.js";

// Variables such as GIT_DIR, set when tests run from a Git hook, would point Git at another repository.
for (const name of Object.keys(process.env)) if (name.toUpperCase().startsWith("GIT_")) delete process.env[name];

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../bin/pakemin.js");
const MANIFEST = `formatVersion: "0"
scopes:
  - id: repository
    paths: ["**"]
rules:
  - id: repository.no-vendor
    type: forbidden-paths
    scope: repository
    paths: ["vendor/**"]
`;

// Each entry hides submodule changes from a plain `git diff`.
const HIDING = {
  ".gitmodules ignore = all": (root) => {
    git(root, ["config", "-f", ".gitmodules", "submodule.vendor.ignore", "all"]);
    git(root, ["add", ".gitmodules"]);
  },
  "submodule.<name>.ignore = all": (root) => git(root, ["config", "submodule.vendor.ignore", "all"]),
  "diff.ignoreSubmodules = all": (root) => git(root, ["config", "diff.ignoreSubmodules", "all"])
};

const CHANGES = {
  added: { before: () => {}, change: addSubmodule },
  modified: { before: addSubmodule, change: advanceSubmodule },
  deleted: { before: addSubmodule, change: removeSubmodule }
};

for (const [setting, hide] of Object.entries(HIDING)) {
  for (const [kind, { before, change }] of Object.entries(CHANGES)) {
    for (const mode of ["--working-tree", "--target=HEAD"]) {
      test(`submodule ${kind} at a forbidden path fails with ${mode} despite ${setting}`, (t) => {
        const root = repository(t);
        before(root);
        commit(root, "baseline");
        const baseline = git(root, ["rev-parse", "HEAD"]);
        change(root);
        hide(root);
        if (mode === "--target=HEAD") commit(root, "change");

        assertForbidden(root, mode, baseline, kind);
      });
    }
  }
}

test("edits to tracked files inside a submodule count with --working-tree despite ignore settings", (t) => {
  for (const hide of [() => {}, ...Object.values(HIDING)]) {
    const root = repository(t);
    addSubmodule(root);
    hide(root);
    commit(root, "baseline");
    fs.writeFileSync(path.join(root, "vendor/lib.txt"), "edited\n");

    assertForbidden(root, "--working-tree", "HEAD", "modified");
  }
});

test("untracked files inside a submodule are not collected, whatever the ignore setting", (t) => {
  for (const ignore of [undefined, "none", "all"]) {
    const root = repository(t);
    addSubmodule(root);
    if (ignore) git(root, ["config", "submodule.vendor.ignore", ignore]);
    commit(root, "baseline");
    fs.writeFileSync(path.join(root, "vendor/untracked.txt"), "new\n");

    assert.deepEqual(collectChanges(root, "HEAD", "working-tree"), { ok: true, changes: [] });
  }
});

function assertForbidden(root, mode, baseline, kind) {
  const result = spawnSync(process.execPath, [bin, "check", root, `--baseline=${baseline}`, mode], { encoding: "utf8" });
  assert.equal(result.status, 1, `${mode}: ${result.stdout}${result.stderr}`);
  const report = JSON.parse(result.stdout);
  assert.equal(report.outcome, "fail");
  assert.deepEqual(report.evaluations[0].affectedPaths, [{ path: "vendor", role: "path", changeKind: kind }]);
}

function repository(t) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-submodule-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const library = path.join(work, "library");
  const root = path.join(work, "project");
  init(library);
  fs.writeFileSync(path.join(library, "lib.txt"), "one\n");
  commit(library, "library");
  init(root);
  fs.mkdirSync(path.join(root, ".ai"));
  fs.writeFileSync(path.join(root, ".ai/pakemin.yaml"), MANIFEST);
  commit(root, "manifest");
  return root;
}

function init(directory) {
  fs.mkdirSync(directory);
  git(directory, ["init", "-q"]);
}

function addSubmodule(root) {
  git(root, ["-c", "protocol.file.allow=always", "submodule", "--quiet", "add", path.join(root, "../library"), "vendor"]);
}

// Keeps the .gitmodules entry: Git applies its ignore setting only while the entry exists.
function removeSubmodule(root) {
  git(root, ["rm", "-q", "--cached", "vendor"]);
  fs.rmSync(path.join(root, "vendor"), { recursive: true });
}

function advanceSubmodule(root) {
  const vendor = path.join(root, "vendor");
  fs.writeFileSync(path.join(vendor, "lib.txt"), "two\n");
  commit(vendor, "library change");
}

// Stages with an explicit override so ignore settings cannot hide the submodule from the test setup.
function commit(root, message) {
  git(root, ["-c", "diff.ignoreSubmodules=none", "add", "-A"]);
  if (fs.existsSync(path.join(root, "vendor/.git")) && git(root, ["ls-files", "vendor"])) {
    const oid = git(path.join(root, "vendor"), ["rev-parse", "HEAD"]);
    git(root, ["update-index", "--cacheinfo", `160000,${oid},vendor`]);
  }
  git(root, ["commit", "-q", "--allow-empty", "-m", message]);
}

function git(cwd, args) {
  const identity = ["-c", "user.name=Pakemin Test", "-c", "user.email=pakemin@example.com"];
  const result = spawnSync("git", [...identity, ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

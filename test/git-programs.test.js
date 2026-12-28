import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Variables such as GIT_DIR, set when tests run from a Git hook, would point Git at another repository.
for (const name of Object.keys(process.env)) if (name.toUpperCase().startsWith("GIT_")) delete process.env[name];

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../bin/pakemin.js");
const MANIFEST = 'formatVersion: "0"\nscopes:\n  - id: repository\n    paths: ["**"]\n';
const WORKING_TREE = ["check", ".", "--baseline=HEAD", "--working-tree"];
const TWO_COMMITS = ["check", ".", "--baseline=HEAD", "--target=HEAD"];

// The programs in these tests only create a file with their own name, so a test can see which of them ran.
test("a folder that looks like a bare repository is not used as the repository", (t) => {
  const { root, folder, ran } = disguised(t);
  // Shows that the example works: Git itself does use the folder and runs its programs.
  touch(folder);
  git(folder, "-c", "safe.bareRepository=all", "diff", "--name-status", "HEAD", "--");
  assert.deepEqual(ran().filter(isKnownEverywhere), ["filter", "hook", "monitor"]);

  touch(folder);
  const inside = pakemin(folder, ...WORKING_TREE);
  assert.equal(inside.status, 0, inside.stderr);
  // The paths start at the repository around the folder. Git changed sub/index in the command above.
  assert.deepEqual(JSON.parse(inside.stdout).changes.map((change) => change.path), ["sub/a.txt", "sub/index"]);
  for (const [cwd, args] of [[folder, TWO_COMMITS], [path.join(folder, "refs/tags"), WORKING_TREE], [folder, ["validate"]], [root, ["validate", "sub"]], [root, ["check", "sub", ...WORKING_TREE.slice(2)]]]) pakemin(cwd, ...args);
  assert.deepEqual(ran(), []);
});

test("a folder that looks like a bare repository is rejected without a repository around it", (t) => {
  const { root, folder, ran } = disguised(t);
  fs.rmSync(path.join(root, ".git"), { recursive: true });
  for (const args of [WORKING_TREE, TWO_COMMITS]) {
    const result = pakemin(folder, ...args);
    assert.equal(result.status, 4);
    assert.match(result.stderr, /not a git work tree/);
  }
  assert.equal(pakemin(folder, "validate").status, 0);
  assert.deepEqual(ran(), []);
});

test("file system monitors and hooks of a repository do not run, and filters do", (t) => {
  const root = path.join(temporary(t), "repo");
  const ran = programs(t, root);
  fs.appendFileSync(path.join(root, "a.txt"), "changed\n");
  assert.equal(pakemin(root, "validate").status, 0);
  assert.equal(pakemin(root, ...TWO_COMMITS).status, 0);
  assert.deepEqual(ran(), []);
  touch(root);
  assert.equal(pakemin(root, ...WORKING_TREE).status, 0);
  assert.deepEqual(ran(), ["filter"]);
  touch(root);
  git(root, "diff", "--name-status", "HEAD");
  assert.deepEqual(ran().filter(isKnownEverywhere), ["filter", "hook", "monitor"], "without Pakemin, Git runs all of them");
});

test("the file system monitor of a submodule does not run", (t) => {
  const parent = temporary(t);
  const library = path.join(parent, "library");
  const ran = programs(t, library);
  const root = repository(path.join(parent, "repo"));
  git(root, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", library, "vendor");
  commit(root);
  git(path.join(root, "vendor"), "config", "core.fsmonitor", git(library, "config", "core.fsmonitor"));
  fs.appendFileSync(path.join(root, "vendor/a.txt"), "changed\n");
  ran();
  const result = pakemin(root, ...WORKING_TREE);
  assert.deepEqual(JSON.parse(result.stdout).changes, [{ kind: "modified", path: "vendor" }]);
  assert.deepEqual(ran(), []);
});

test("every kind of work tree is still found", (t) => {
  const parent = temporary(t);
  const root = repository(path.join(parent, "repo"));
  const at = (name) => path.join(parent, name);
  git(root, "worktree", "add", "-q", at("worktree"));
  git(root, "clone", "-q", "--separate-git-dir", at("separate.git"), root, at("separate"));
  const outer = repository(at("outer"));
  git(outer, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", root, "vendor");
  fs.symlinkSync(root, at("link"), "dir");
  git(root, "clone", "-q", "--bare", root, at("bare.git"));
  fs.cpSync(root, at("plain"), { recursive: true, filter: (file) => path.basename(file) !== ".git" });

  for (const folder of ["repo", "worktree", "separate", "outer/vendor", "link"]) {
    for (const cwd of [at(folder), path.join(at(folder), ".ai")]) {
      const result = pakemin(cwd, "check", at(folder), "--baseline=HEAD", "--working-tree");
      assert.equal(result.status, 0, `${folder}: ${result.stderr}`);
    }
  }
  const environment = { GIT_DIR: at("bare.git"), GIT_WORK_TREE: at("plain") };
  git(at("plain"), "--git-dir", at("bare.git"), "--work-tree", at("plain"), "reset", "-q");
  const result = spawnSync(process.execPath, [BIN, ...WORKING_TREE], { cwd: at("plain"), encoding: "utf8", env: { ...process.env, ...environment } });
  assert.equal(result.status, 0, result.stderr);
});

// A repository with a committed folder that contains the files of a bare repository and its own configuration.
function disguised(t) {
  const root = path.join(temporary(t), "repo");
  const folder = path.join(root, "sub");
  const ran = programs(t, folder);
  for (const name of fs.readdirSync(path.join(folder, ".git"))) fs.renameSync(path.join(folder, ".git", name), path.join(folder, name));
  fs.rmdirSync(path.join(folder, ".git"));
  git(folder, "config", "--file", "config", "core.worktree", ".");
  fs.writeFileSync(path.join(folder, "refs/tags/keep"), "");
  git(root, "init", "-q");
  git(root, "add", "-Af");
  git(root, "commit", "-qm", "outer");
  fs.appendFileSync(path.join(folder, "a.txt"), "changed\n");
  ran();
  return { root, folder, ran };
}

// The hook from the configuration only runs in Git 2.54 and later, so the examples that show Git running programs leave it out.
function isKnownEverywhere(name) { return name !== "configured"; }

// Gives a file a new time without a new content. Git then updates its index and runs the hook for that.
function touch(root) {
  const time = new Date(Date.now() - Math.floor(Math.random() * 1e9));
  fs.utimesSync(path.join(root, ".gitattributes"), time, time);
}

// Creates a repository whose configuration names a program for each kind. Returns the names of the programs that ran since the last call.
function programs(t, root) {
  const markers = temporary(t);
  const mark = (name) => `touch "${path.join(markers, name).split(path.sep).join("/")}"`;
  repository(root);
  git(root, "config", "core.fsmonitor", `${mark("monitor")}; false`);
  git(root, "config", "filter.example.clean", `${mark("filter")}; cat`);
  // Git 2.54 and later also runs hooks that the configuration names. Older versions ignore these settings.
  git(root, "config", "hook.example.event", "post-index-change");
  git(root, "config", "hook.example.command", mark("configured"));
  const hook = path.join(root, ".git/hooks/post-index-change");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\n${mark("hook")}\n`, { mode: 0o755 });
  return () => {
    const names = fs.readdirSync(markers).sort();
    for (const name of names) fs.rmSync(path.join(markers, name));
    return names;
  };
}

function repository(root) {
  fs.mkdirSync(root, { recursive: true });
  assert.equal(pakemin(root, "init").status, 0);
  for (const [name, text] of Object.entries({ ".ai/pakemin.yaml": MANIFEST, "a.txt": "text\n", ".gitattributes": "*.txt filter=example\n" })) fs.writeFileSync(path.join(root, name), text);
  git(root, "init", "-q");
  commit(root);
  return root;
}

function commit(root) {
  git(root, "add", "-A");
  git(root, "commit", "-qm", "commit");
}

function temporary(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-programs-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function pakemin(cwd, ...args) { return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: "utf8" }); }

function git(cwd, ...args) {
  const result = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

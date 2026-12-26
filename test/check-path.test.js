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
const LOOSE = 'formatVersion: "0"\nscopes:\n  - id: repository\n    paths: ["**"]\n';
const STRICT = `${LOOSE}rules:\n  - id: repository.locked\n    type: forbidden-paths\n    scope: repository\n    paths: ["locked/**"]\n`;

// Each change breaks the rule in app/ and replaces what app/ is.
const REPLACEMENTS = {
  "a symlink to another folder": { change: (root) => link(root, "loose", "app"), verify: "app", message: /goes through a symlink inside the repository: app\./ },
  "a symlinked parent folder": { change: (root) => { remove(root, "packages"); link(root, "other", "packages"); }, verify: "packages/app", message: /goes through a symlink inside the repository: packages\./ },
  "a submodule": { change: (root) => addSubmodule(root, "app"), verify: "app", message: /is inside another Git repository: app\./ },
  "a submodule around the folder": { change: (root) => { git(root, "rm", "-rqf", "packages"); addSubmodule(root, "packages"); }, verify: "packages/app", message: /is inside another Git repository: packages\./ }
};

for (const [name, { change, verify, message }] of Object.entries(REPLACEMENTS)) {
  test(`a change cannot replace the verified folder with ${name}`, (t) => {
    const root = repository(t);
    const baseline = git(root, "rev-parse", "HEAD");
    git(root, "checkout", "-qb", "change");
    change(root);
    write(root, "locked/file.txt", "changed\n");
    git(root, "add", "-A");

    const working = errors(run(root, verify, "--baseline=HEAD", "--working-tree"));
    assert.match(working[0].message, message);

    git(root, "commit", "-qm", "change");
    const target = git(root, "rev-parse", "HEAD");
    const results = [];
    for (const checkout of ["change", "main"]) {
      const place = path.join(temporary(t), "clone");
      git(root, "clone", "-q", "--recurse-submodules", "--branch", checkout, root, place);
      git(place, "fetch", "-q", "origin", "change", "main");
      for (const [cwd, written] of [[place, verify], [place, path.join(place, verify)], [os.tmpdir(), path.join(place, verify)]]) {
        results.push(errors(run(cwd, written, `--baseline=${baseline}`, `--target=${target}`)));
      }
      if (checkout === "change") results.push(errors(run(place, verify, "--baseline=HEAD^1", "--target=HEAD")));
    }
    for (const result of results) assert.deepEqual(result, results[0]);
    assert.equal(results[0][0].code, "invalid-comparison");
    assert.match(results[0][0].message, message);
  });
}

test("a verified folder gives the same result whether or not the checkout contains it", (t) => {
  const root = repository(t);
  const baseline = git(root, "rev-parse", "HEAD");
  git(root, "checkout", "-qb", "change");
  git(root, "rm", "-rq", "app");
  git(root, "commit", "-qm", "remove");
  const args = ["app", `--baseline=${baseline}`, "--target=change"];
  const removed = run(root, ...args);
  git(root, "checkout", "-q", "main");
  const present = run(root, ...args);
  assert.equal(removed.status, 3, removed.stderr);
  assert.deepEqual([present.status, present.stderr], [removed.status, removed.stderr]);
});

test("a local symlink does not affect a comparison of two commits", (t) => {
  const root = repository(t);
  write(root, "locked/file.txt", "changed\n");
  git(root, "commit", "-qam", "change");
  const args = ["app", "--baseline=HEAD^", "--target=HEAD"];
  const expected = run(root, ...args);
  assert.equal(expected.status, 1, expected.stderr);
  link(root, "loose", "app");
  assert.equal(run(root, ...args).stdout, expected.stdout);
  assert.match(errors(run(root, "app", "--baseline=HEAD", "--working-tree"))[0].message, /symlink inside the repository/);
});

test("symlinks above the repository root work", (t) => {
  const root = repository(t);
  write(root, "locked/file.txt", "changed\n");
  git(root, "commit", "-qam", "change");
  const parent = temporary(t);
  const above = path.join(parent, "above");
  fs.symlinkSync(path.dirname(root), above, "junction");
  const through = path.join(above, path.basename(root));
  const folder = path.join(parent, "folder");
  fs.symlinkSync(path.join(root, "app"), folder, "junction");

  const places = [[root, "app"], [through, "app"], [through, path.join(through, "app")], [root, path.join(through, "app")], [parent, path.join(through, "app")], [parent, "folder"], [path.join(through, "app"), "."]];
  for (const [cwd, written] of places) {
    for (const target of ["--target=HEAD", "--working-tree"]) {
      const result = run(cwd, written, "--baseline=HEAD^", target);
      assert.equal(result.status, 1, `${cwd} ${written} ${target}: ${result.stderr}`);
    }
  }
});

// The link is outside the repository, but what it points to can be replaced by a change.
for (const [name, target] of [["another folder", "loose"], ["a folder through another symlink", "hop"], ["the repository root", "."]]) {
  test(`a symlink outside the repository cannot be redirected to ${name}`, (t) => {
    const root = repository(t);
    write(root, ".ai/pakemin.yaml", LOOSE);
    fs.symlinkSync("loose", path.join(root, "hop"), "dir");
    git(root, "add", "-A");
    git(root, "commit", "-qm", "loose root");
    const baseline = git(root, "rev-parse", "HEAD");
    git(root, "checkout", "-qb", "change");
    link(root, target, "app");
    write(root, "locked/file.txt", "changed\n");
    git(root, "add", "-A");
    git(root, "commit", "-qm", "change");

    const outside = temporary(t);
    const links = {
      absolute: path.join(root, "app"),
      relative: path.relative(fs.realpathSync(outside), path.join(fs.realpathSync(root), "app")),
      chained: "relative",
      "chained-absolute": path.join(outside, "chained")
    };
    for (const [file, destination] of Object.entries(links)) fs.symlinkSync(destination, path.join(outside, file), "dir");

    for (const checkout of ["change", "main"]) {
      git(root, "checkout", "-q", checkout);
      for (const file of Object.keys(links)) {
        for (const cwd of [root, outside, os.tmpdir()]) {
          const result = run(cwd, path.join(outside, file), `--baseline=${baseline}`, "--target=change");
          assert.match(errors(result)[0].message, /symlink inside the repository: app\./, `${checkout} ${file} ${cwd}`);
        }
      }
    }

    // The same change before it is committed, and the unchanged folder.
    git(root, "checkout", "-q", "change");
    git(root, "reset", "-q", "--soft", baseline);
    for (const file of Object.keys(links)) {
      for (const cwd of [root, outside]) assert.match(errors(run(cwd, path.join(outside, file), "--baseline=HEAD", "--working-tree"))[0].message, /symlink inside the repository: app\./, file);
    }
    git(root, "reset", "-q", "--hard", "main");
    write(root, "locked/file.txt", "changed\n");
    for (const file of Object.keys(links)) assert.equal(run(outside, file, "--baseline=HEAD", "--working-tree").status, 1, file);
  });
}

test("a symlink back to the repository root is still a symlink inside the repository", (t) => {
  const root = repository(t);
  link(root, ".", "loop");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "loop");
  for (const cwd of [root, os.tmpdir()]) {
    assert.match(errors(run(cwd, path.join(root, "loop/app"), "--baseline=HEAD", "--target=HEAD"))[0].message, /symlink inside the repository: loop\./);
  }
});

test("a nested repository is verified from inside it, not from the repository around it", (t) => {
  const root = repository(t);
  addSubmodule(root, "vendor");
  git(root, "commit", "-qm", "submodule");
  const nested = path.join(root, "untracked");
  git(root, "clone", "-q", path.join(root, "vendor"), nested);

  for (const folder of ["vendor", "untracked"]) {
    assert.equal(run(path.join(root, folder), ".", "--baseline=HEAD", "--target=HEAD").status, 0, folder);
    assert.match(errors(run(root, folder, "--baseline=HEAD", "--working-tree"))[0].message, /inside another Git repository/, folder);
    assert.equal(errors(run(root, folder, "--baseline=HEAD", "--target=HEAD"))[0].code, "invalid-comparison", folder);
  }
  // An unrelated repository around another one, such as dotfiles in a home folder, does not own it.
  assert.equal(run(os.tmpdir(), nested, "--baseline=HEAD", "--target=HEAD").status, 0);
});

function repository(t) {
  const root = path.join(temporary(t), "repo");
  fs.mkdirSync(root);
  git(root, "init", "-q", "-b", "main");
  for (const folder of ["app", "packages/app"]) write(root, `${folder}/.ai/pakemin.yaml`, STRICT);
  for (const folder of ["loose", "other/app"]) write(root, `${folder}/.ai/pakemin.yaml`, LOOSE);
  write(root, "locked/file.txt", "original\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "base");
  return root;
}

function addSubmodule(root, name) {
  const library = path.join(path.dirname(root), "library");
  fs.mkdirSync(library);
  git(library, "init", "-q", "-b", "main");
  for (const folder of ["", "app/"]) write(library, `${folder}.ai/pakemin.yaml`, LOOSE);
  git(library, "add", "-A");
  git(library, "commit", "-qm", "one");
  git(library, "commit", "-qm", "two", "--allow-empty");
  if (fs.existsSync(path.join(root, name))) git(root, "rm", "-rqf", name);
  git(root, "submodule", "--quiet", "add", library, name);
}

function link(root, target, name) {
  remove(root, name);
  fs.symlinkSync(target, path.join(root, name), "dir");
}

function remove(root, name) { fs.rmSync(path.join(root, name), { recursive: true, force: true }); }

function write(root, name, text) {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function errors(result) {
  assert.equal(result.status, 4, result.stdout + result.stderr);
  return JSON.parse(result.stderr).errors;
}

function run(cwd, ...args) { return spawnSync(process.execPath, [BIN, "check", ...args], { cwd, encoding: "utf8" }); }

function git(cwd, ...args) {
  const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "protocol.file.allow=always"];
  const result = spawnSync("git", [...identity, ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

function temporary(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-path-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

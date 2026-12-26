import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { commitTree, diskTree, loadGovernanceFrom } from "../src/governance/index.js";

// Variables such as GIT_DIR, set when tests run from a Git hook, would point Git at another repository.
for (const name of Object.keys(process.env)) if (name.toUpperCase().startsWith("GIT_")) delete process.env[name];

const ROOT = 'formatVersion: "0"\nscopes:\n  - id: repository\n    paths: ["**"]\n';
const RULE = (id) => `rules:\n  - id: ${id}\n    type: forbidden-paths\n    scope: repository\n    paths: ["locked/**"]\n`;

test("reads committed bytes, not the checkout, the index, or Git filters", () => {
  const root = repository({ ".ai/pakemin.yaml": `${ROOT}${RULE("committed")}` });
  write(root, ".ai/pakemin.yaml", `${ROOT}${RULE("staged")}`);
  git(root, ["add", "-A"]);
  write(root, ".ai/pakemin.yaml", `${ROOT}${RULE("edited")}`);
  assert.deepEqual(ruleIds(commitTree(root, "HEAD")), ["committed"]);

  git(root, ["config", "filter.swap.smudge", "sed s/committed/smudged/"]);
  write(root, ".gitattributes", "*.yaml filter=swap\n");
  git(root, ["checkout", "-q", "HEAD", "--", ".ai/pakemin.yaml"]);
  assert.match(fs.readFileSync(path.join(root, ".ai/pakemin.yaml"), "utf8"), /smudged/);
  assert.deepEqual(ruleIds(commitTree(root, "HEAD")), ["committed"]);
});

test("ignores replacement objects", () => {
  const root = repository({ ".ai/pakemin.yaml": `${ROOT}${RULE("original")}` });
  const original = git(root, ["rev-parse", "HEAD"]);
  write(root, ".ai/pakemin.yaml", `${ROOT}${RULE("replacement")}`);
  commit(root);
  git(root, ["replace", original, "HEAD"]);
  assert.match(git(root, ["show", `${original}:.ai/pakemin.yaml`]), /replacement/);
  assert.deepEqual(ruleIds(commitTree(root, original)), ["original"]);
});

test("a commit without .ai, or without the verified root, has no manifest", () => {
  const root = repository({ "readme.txt": "text\n", app: "a file\n" });
  assert.deepEqual(codes(commitTree(root, "HEAD")), ["missing-manifest"]);
  assert.deepEqual(codes(commitTree(root, "HEAD", "packages/new")), ["missing-manifest"]);
  assert.deepEqual(codes(commitTree(root, "HEAD", "app")), ["missing-manifest"]);
});

test("loads governance for a subdirectory and keeps it contained there", () => {
  const root = repository({ "app/.ai/pakemin.yaml": `${ROOT}${RULE("app")}`, "shared/pakemin.yaml": ROOT, "other/.ai/keep": "" });
  assert.deepEqual(ruleIds(commitTree(root, "HEAD", "app")), ["app"]);
  fs.symlinkSync("../../shared/pakemin.yaml", path.join(root, "other/.ai/pakemin.yaml"));
  fs.mkdirSync(path.join(root, "third"));
  fs.symlinkSync("../app/.ai", path.join(root, "third/.ai"));
  commit(root);
  assert.deepEqual(codes(commitTree(root, "HEAD", "other")), ["manifest-outside-ai"]);
  assert.deepEqual(codes(commitTree(root, "HEAD", "third")), ["invalid-governance-root"]);
});

test("rejects a submodule as the governance directory", () => {
  const root = repository({ "readme.txt": "text\n" });
  git(root, ["update-index", "--add", "--cacheinfo", `160000,${git(root, ["rev-parse", "HEAD"])},.ai`]);
  git(root, ["commit", "-qm", "submodule"]);
  assert.deepEqual(codes(commitTree(root, "HEAD")), ["invalid-governance-root"]);
});

test("path names are case-sensitive in a commit", () => {
  const root = repository({ ".ai/pakemin.yaml": 'formatVersion: "0"\nincludes: [Rules.yaml]\n', ".ai/rules.yaml": "rules: []\n" });
  assert.deepEqual(codes(commitTree(root, "HEAD")), ["missing-include"]);
});

const LINKS = {
  "a manifest symlink inside .ai": { links: { ".ai/pakemin.yaml": "governance/main.yaml" }, used: [".ai/governance/main.yaml", ".ai/pakemin.yaml"] },
  "a chain of symlinks": { links: { ".ai/pakemin.yaml": "link.yaml", ".ai/link.yaml": "./governance/../governance/main.yaml" }, used: [".ai/governance/main.yaml", ".ai/link.yaml", ".ai/pakemin.yaml"] },
  "a symlinked directory inside .ai": { links: { ".ai/pakemin.yaml": "alias/main.yaml", ".ai/alias": "governance" }, used: [".ai/alias", ".ai/governance/main.yaml", ".ai/pakemin.yaml"] },
  "a manifest symlink that leaves .ai": { links: { ".ai/pakemin.yaml": "../outside.yaml" }, codes: ["manifest-outside-ai"] },
  "a manifest symlink that leaves the repository": { links: { ".ai/pakemin.yaml": "../../elsewhere.yaml" }, codes: ["manifest-outside-ai"] },
  "an absolute manifest symlink": { links: { ".ai/pakemin.yaml": (root) => path.join(root, ".ai/governance/main.yaml") }, codes: ["manifest-outside-ai"] },
  "a broken manifest symlink": { links: { ".ai/pakemin.yaml": "nowhere.yaml" }, codes: ["missing-manifest"] },
  "a manifest symlink to a directory": { links: { ".ai/pakemin.yaml": "governance" }, codes: ["manifest-not-file"] },
  "a manifest symlink cycle": { links: { ".ai/pakemin.yaml": "loop.yaml", ".ai/loop.yaml": "pakemin.yaml" }, codes: ["manifest-not-file"] }
};

for (const [name, { links, used, codes: expected }] of Object.entries(LINKS)) test(`disk and commit agree on ${name}`, () => {
  const root = repository({ ".ai/governance/main.yaml": ROOT, "outside.yaml": ROOT });
  for (const [link, target] of Object.entries(links)) fs.symlinkSync(typeof target === "function" ? target(root) : target, path.join(root, link));
  commit(root);
  for (const tree of [diskTree(root), commitTree(root, "HEAD")]) {
    const result = loadGovernanceFrom(tree);
    assert.deepEqual(result.ok ? [] : result.errors.map((error) => error.code), expected ?? []);
    if (used) assert.deepEqual([...tree.used].sort(), used);
  }
});

test("a symlinked .ai directory keeps canonical source documents", () => {
  const root = repository({ "config/ai/pakemin.yaml": `${ROOT}${RULE("linked")}` });
  fs.symlinkSync("config/ai", path.join(root, ".ai"));
  commit(root);
  for (const tree of [diskTree(root), commitTree(root, "HEAD")]) {
    const { governance } = loadGovernanceFrom(tree);
    assert.equal(governance.rules[0].source.document, "config/ai/pakemin.yaml");
    assert.deepEqual([...tree.used].sort(), [".ai", "config/ai/pakemin.yaml"]);
  }
});

test("an unreadable source is a read failure, not a governance error", () => {
  const root = repository({ ".ai/pakemin.yaml": ROOT });
  const oid = git(root, ["rev-parse", "HEAD:.ai/pakemin.yaml"]);
  fs.rmSync(path.join(root, ".git/objects", oid.slice(0, 2), oid.slice(2)));
  assert.throws(() => loadGovernanceFrom(commitTree(root, "HEAD")), { code: "governance-read-failed", message: "cannot read .ai/pakemin.yaml" });
});

function ruleIds(tree) {
  const result = loadGovernanceFrom(tree);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  return result.governance.rules.map((rule) => rule.definition.id);
}

function codes(tree) {
  const result = loadGovernanceFrom(tree);
  assert.equal(result.ok, false);
  return result.errors.map((error) => error.code);
}

function repository(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-commit-source-")));
  git(root, ["init", "-q"]);
  git(root, ["config", "user.name", "Pakemin Test"]);
  git(root, ["config", "user.email", "pakemin@example.com"]);
  for (const [name, contents] of Object.entries(files)) write(root, name, contents);
  commit(root);
  return root;
}

function write(root, name, contents) {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function commit(root) {
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "commit"]);
}

function git(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

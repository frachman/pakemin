import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Variables such as GIT_DIR, set when tests run from a Git hook, would point Git at another repository.
for (const name of Object.keys(process.env)) if (name.toUpperCase().startsWith("GIT_")) delete process.env[name];

const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../bin/pakemin.js");
const WARNING = /^warning: \.ai\/context\/project\.md still contains only the starter template; describe your project/m;

test("validate warns about an unedited project.md without changing the exit code", (t) => {
  const root = initProject(t);
  const result = run(["validate", root]);

  assert.equal(result.status, 0);
  assert.match(result.stdout, WARNING);
  assert.match(result.stdout, /Pakemin validation passed/);
  assert.equal(result.stdout.match(/^warning:/gm).length, 1);
});

test("validate warns after init with a preset", (t) => {
  const root = initProject(t, ["--preset=node"]);
  const result = run(["validate", root]);

  assert.equal(result.status, 0);
  assert.match(result.stdout, WARNING);
});

test("validate --adapters keeps the warning and exit code", (t) => {
  const root = initProject(t);
  const failing = run(["validate", root, "--adapters"]);
  assert.equal(failing.status, 1);
  assert.match(failing.stdout, WARNING);
  assert.match(failing.stdout, /failed with 1 error\(s\)/);

  assert.equal(run(["adapters", "generate", root]).status, 0);
  const passing = run(["validate", root, "--adapters"]);
  assert.equal(passing.status, 0);
  assert.match(passing.stdout, WARNING);
});

test("validate --links-only does not report the starter template", (t) => {
  const root = initProject(t);
  const result = run(["validate", root, "--links-only"]);

  assert.equal(result.status, 0);
  assert.doesNotMatch(result.stdout, /warning:/);
});

test("metadata, line endings, and spacing alone do not clear the warning", (t) => {
  const root = initProject(t);
  edit(root, (text) => `\uFEFF${text
    .replace("Status:", "Status: Active")
    .replace("Owner:", "Owner: Platform team")
    .replace("Updated:", "Updated: 2026-01-01")
    .replaceAll("\n", "  \r\n")}\r\n`);
  const result = run(["validate", root]);

  assert.equal(result.status, 0);
  assert.match(result.stdout, WARNING);
});

test("a project.md with real content is not reported", (t) => {
  const edits = [
    (text) => text.replace("Describe what this project does and who it serves.", "Billing API for small shops."),
    (text) => `${text}\nBilling API for small shops.\n`,
    () => "# Billing API\n\nInvoices for small shops.\n"
  ];

  for (const change of edits) {
    const root = initProject(t);
    edit(root, change);
    const result = run(["validate", root]);
    assert.equal(result.status, 0);
    assert.doesNotMatch(result.stdout, /warning:/);
  }
});

test("a missing project.md stays an error without a starter warning", (t) => {
  const root = initProject(t);
  fs.rmSync(path.join(root, ".ai/context/project.md"));
  const result = run(["validate", root]);

  assert.equal(result.status, 1);
  assert.match(result.stdout, /error: \.ai\/context\/project\.md is missing/);
  assert.doesNotMatch(result.stdout, /warning:/);
});

function initProject(t, args = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-starter-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(run(["init", root, ...args]).status, 0);
  return root;
}

function edit(root, change) {
  const file = path.join(root, ".ai/context/project.md");
  fs.writeFileSync(file, change(fs.readFileSync(file, "utf8")));
}

function run(args) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
}

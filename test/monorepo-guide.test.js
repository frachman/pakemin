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
const GUIDE = fs.readFileSync(path.join(ROOT, "docs/getting-started/monorepo.md"), "utf8").replaceAll("\r\n", "\n");
const CI_GUIDE = fs.readFileSync(path.join(ROOT, "docs/getting-started/ci.md"), "utf8");

const MANIFEST = block("manifest");
const LOCAL_CHECK = commandArguments(block("check"));
const CI_CHECK = commandArguments(CI_GUIDE.match(/pakemin check --baseline=HEAD\^1 .*/)[0]);
const REGISTERED = register(MANIFEST);
const RESULTS = results();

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
  "`packages/app` replaced by a symlink": { change: (root) => { write(root, { "docs/app/src/index.js": "new\n" }); link(root, "../docs/app", "packages/app"); } },
  "`packages/app` replaced by a submodule": { change: (root) => submodule(root, "packages/app") },
  "`packages/app/src` replaced by a symlink, with changed tests": { change: (root) => { write(root, { "docs/src/index.js": "new\n" }); link(root, "../../docs/src", "packages/app/src"); edit(root, APP_TEST); } },
  "`packages/app/test` replaced by a symlink, with changed source": { change: (root) => { edit(root, APP); link(root, "../../docs", "packages/app/test"); } },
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
  assert.deepEqual(check(t, REGISTERED, (root) => link(root, "app", "packages/api")), { exit: 1, violated: ["repository.packages-are-folders"] });
});

test("the reasons given for each rule hold", (t) => {
  const passes = { exit: 0, violated: [] };
  const tools = (root) => link(root, "docs", "tools");
  assert.deepEqual(check(t, MANIFEST.replace('- "package.json"', '- "*"'), tools), passes, "`*` allows a symlink at the root");
  assert.deepEqual(check(t, MANIFEST, (root) => write(root, { "packages/README.md": "new\n" })).violated, ["repository.known-packages", "repository.packages-are-folders"]);
  assert.deepEqual(check(t, MANIFEST.replaceAll("packages/app/", "packages/*/"), (root) => edit(root, APP, WEB_TEST)), passes, "one rule for all packages accepts tests from any package");
  assert.deepEqual(check(t, without(REGISTERED, "api.source-change-requires-tests"), (root) => write(root, API)), passes, "a path without a rule does not require tests");
});

test("the documented command shows whether a committed manifest is valid", (t) => {
  const args = commandArguments(block("validate"));
  for (const [manifest, exit] of [[MANIFEST, 0], [MANIFEST.replace('formatVersion: "0"', 'formatVersion: "9"'), 3], ["", 3], [MANIFEST.replace("type: allowed-paths", "type: allowed"), 3]]) {
    const root = repository(t, manifest);
    assert.equal(spawnSync(process.execPath, [BIN, ...args], { cwd: root }).status, exit, manifest.slice(0, 40));
  }
});

// These changes pass. The guide lists them as limits, so a change in behavior must also change the guide.
test("documented limits of the monorepo manifest", (t) => {
  const passes = { exit: 0, violated: [] };
  const removed = (root) => { edit(root, APP); fs.rmSync(path.join(root, APP_TEST)); };
  assert.deepEqual(check(t, MANIFEST, removed), passes, "a deleted test counts as a changed test");
  const moved = (root) => { edit(root, APP); move(root, APP_TEST, "packages/app-web/test/moved.js"); };
  assert.deepEqual(check(t, MANIFEST, moved), passes, "a moved test counts as a changed test");

  const linked = (root) => { edit(root, APP); link(root, "../../../docs", "packages/app/test/unit"); };
  assert.deepEqual(check(t, MANIFEST, linked), passes, "a symlink inside the test folder counts as a changed test");
  assert.deepEqual(check(t, MANIFEST, (root) => write(root, { "packages/app/lib/index.js": "new\n" })), passes, "code outside src does not need a test");

  const strict = { "packages/app/.ai/pakemin.yaml": `${NO_RULES}rules:\n  - id: app.locked\n    type: forbidden-paths\n    scope: repository\n    paths: ["packages/app/**"]\n` };
  assert.deepEqual(check(t, MANIFEST, (root) => edit(root, APP, APP_TEST), strict), passes, "a manifest inside a package is not read");

  const unprefixed = MANIFEST.replace('include: ["packages/app/src/**"]', 'include: ["src/**"]');
  assert.notEqual(unprefixed, MANIFEST);
  assert.deepEqual(check(t, unprefixed, (root) => edit(root, APP)), passes, "patterns start at the Git root");
});

// Runs the local command before the commit and the CI command after it. Both must agree.
function check(t, manifest, change, files = {}) {
  const root = repository(t, manifest, files);
  change(root);
  git(root, "add", "-A");
  const local = outcome(root, LOCAL_CHECK);
  commit(root);
  assert.deepEqual(outcome(root, CI_CHECK), local);
  return local;
}

function repository(t, manifest, files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-monorepo-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, { ".ai/pakemin.yaml": manifest, "package.json": "{}\n", "docs/README.md": "docs\n", ...files });
  for (const name of ["app", "app-web"]) for (const folder of ["src", "test"]) write(root, { [`packages/${name}/${folder}/index.js`]: `${name} ${folder}\n`.repeat(20) });
  git(root, "init", "-q");
  commit(root);
  return root;
}

function outcome(root, args) {
  const result = spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
  assert.equal(result.stderr, "");
  const violated = JSON.parse(result.stdout).evaluations.filter((evaluation) => evaluation.state === "violated").map((evaluation) => evaluation.ruleId).sort();
  return { exit: result.status, violated };
}

function block(name) {
  const [, ...found] = GUIDE.split(`<!-- test: ${name} -->\n`);
  assert.equal(found.length, 1, `the guide has one "${name}" marker`);
  return found[0].match(/^```\w+\n([\s\S]*?)\n```/)[1];
}

function results() {
  const [, ...found] = GUIDE.split("<!-- test: results -->\n");
  assert.equal(found.length, 1, 'the guide has one "results" marker');
  const [, , ...rows] = found[0].split("\n\n")[0].trim().split("\n");
  return new Map(rows.map((row) => {
    const [change, exit, rules] = row.split("|").slice(1, -1).map((cell) => cell.trim());
    return [change, { exit: Number(exit.replaceAll("`", "")), rules: rules === "-" ? [] : rules.replaceAll("`", "").split(", ").sort() }];
  }));
}

function commandArguments(command) {
  const [name, ...args] = command.trim().split(/\s+/);
  assert.equal(name, "pakemin");
  return args;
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

function edit(root, ...files) { for (const file of files) fs.appendFileSync(path.join(root, file), "changed\n"); }

function move(root, from, to) { fs.renameSync(path.join(root, from), path.join(root, to)); }

function link(root, target, name) {
  fs.rmSync(path.join(root, name), { recursive: true, force: true });
  fs.symlinkSync(target, path.join(root, name), "dir");
}

// Git stages a nested repository as a submodule only when the index has no files below its path.
function submodule(root, name) {
  git(root, "rm", "-rq", "--cached", name);
  fs.rmSync(path.join(root, name), { recursive: true });
  write(root, { [`${name}/src/index.js`]: "new\n", ".gitmodules": `[submodule "${name}"]\n\tpath = ${name}\n\turl = https://example.com/app.git\n` });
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
  const result = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
}

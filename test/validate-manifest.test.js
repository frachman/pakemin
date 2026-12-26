import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Variables such as GIT_DIR, set when tests run from a Git hook, would point Git at another repository.
for (const name of Object.keys(process.env)) if (name.toUpperCase().startsWith("GIT_")) delete process.env[name];

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BIN = path.join(ROOT, "bin/pakemin.js");
const MANIFEST = ".ai/pakemin.yaml";
const CHECKED = "Checked .ai/pakemin.yaml";
const NOT_FOUND = "No .ai/pakemin.yaml found; rules for `pakemin check` were not checked";

const BASE = 'formatVersion: "0"\nscopes:\n  - id: repository\n    paths: ["**"]\n';
const DOCS_SCOPE = '  - id: docs\n    parent: repository\n    paths: ["docs/**"]\n';
const RULES = (...patterns) => `rules:\n  - id: repository.locked\n    type: forbidden-paths\n    scope: repository\n    paths: ${JSON.stringify(patterns)}\n`;
const REQUIRES = (when, required) => `rules:\n  - id: repository.tests\n    type: changed-path-requires-changed-path\n    scope: repository\n    when: { changedPaths: { include: ["${when}"] } }\n    require: { changedPaths: { include: ["${required}"] } }\n`;
const OUTSIDE_EXCEPTION = `${BASE}${DOCS_SCOPE}${RULES("locked/**")}exceptions:\n  - id: exception.misplaced\n    rule: repository.locked\n    scope: docs\n    paths: ["locked/a.txt"]\n    reason: Test.\n    approvedBy: maintainer\n`;
const INCLUDES = (...names) => `${BASE}includes: ${JSON.stringify(names)}\n`;

const VALID = {
  "a manifest without rules": { [MANIFEST]: BASE },
  "a manifest with an include": { [MANIFEST]: INCLUDES("rules.yaml"), ".ai/rules.yaml": RULES("locked/**") },
  "a manifest behind a symlink inside .ai": { ".ai/main.yaml": BASE, [MANIFEST]: { link: "main.yaml" } }
};

// Each case lists the codes that `check` also reports.
const INVALID = {
  "an empty manifest": [{ [MANIFEST]: "" }, ["multiple-yaml-documents"]],
  "invalid YAML": [{ [MANIFEST]: "a: [" }, ["invalid-yaml"]],
  "an unknown format version": [{ [MANIFEST]: BASE.replace('"0"', '"9"') }, ["unsupported-format-version"]],
  "an unknown field": [{ [MANIFEST]: `${BASE}extra: 1\n` }, ["unknown-top-level-key"]],
  "an unknown rule type": [{ [MANIFEST]: `${BASE}${RULES("a").replace("forbidden-paths", "future")}` }, ["unknown-rule-type"]],
  "an exception outside its scope": [{ [MANIFEST]: OUTSIDE_EXCEPTION }, ["exception-outside-scope"]],
  "a missing include": [{ [MANIFEST]: INCLUDES("rules.yaml") }, ["missing-include"]],
  "a duplicate include": [{ [MANIFEST]: INCLUDES("rules.yaml", "rules.yaml"), ".ai/rules.yaml": "rules: []\n" }, ["duplicate-include"]],
  "an include path that leaves .ai": [{ [MANIFEST]: INCLUDES("../rules.yaml"), "rules.yaml": "rules: []\n" }, ["invalid-include-path"]],
  "an include symlink that leaves .ai": [{ [MANIFEST]: INCLUDES("rules.yaml"), "rules.yaml": "rules: []\n", ".ai/rules.yaml": { link: "../rules.yaml" } }, ["include-outside-ai"]],
  "an invalid include": [{ [MANIFEST]: INCLUDES("rules.yaml"), ".ai/rules.yaml": "rules: 5\n" }, ["invalid-rule-shape"]],
  "a broken manifest symlink": [{ [MANIFEST]: { link: "nowhere.yaml" } }, ["missing-manifest"]],
  "a manifest symlink that leaves .ai": [{ "main.yaml": BASE, [MANIFEST]: { link: "../main.yaml" } }, ["manifest-outside-ai"]],
  "a folder named pakemin.yaml": [{ [`${MANIFEST}/file`]: "text\n" }, ["manifest-not-file"]]
};

test("validate passes without a manifest and says that rules were not checked", (t) => {
  const root = project(t);
  assert.deepEqual(validate(root), { status: 0, note: NOT_FOUND, errors: [], warnings: [] });
});

test("validate shows that a misnamed manifest was not checked", (t) => {
  const root = project(t, { ".ai/pakemin.yml": "a: [" });
  assert.deepEqual(validate(root), { status: 0, note: NOT_FOUND, errors: [], warnings: [] });
  assert.equal(check(root).status, 3);
});

for (const [name, files] of Object.entries(VALID)) {
  test(`validate and check accept ${name}`, (t) => {
    const root = project(t, files);
    assert.deepEqual(validate(root), { status: 0, note: CHECKED, errors: [], warnings: [] });
    assert.equal(check(root).status, 0);
  });
}

for (const [name, [files, codes]] of Object.entries(INVALID)) {
  test(`validate and check reject ${name}`, (t) => {
    const root = project(t, files);
    const result = validate(root);
    assert.equal(result.status, 1);
    assert.equal(result.note, CHECKED);
    assert.deepEqual(result.errors.map((error) => error.match(/: ([a-z-]+)(?: \(.*\))?$/)[1]), codes);

    const checked = check(root);
    assert.equal(checked.status, 3);
    assert.deepEqual([...new Set(JSON.parse(checked.stderr).errors.map(({ code }) => code))], codes);
  });
}

test("validate shows where an error is", (t) => {
  assert.deepEqual(validate(project(t, { [MANIFEST]: OUTSIDE_EXCEPTION })).errors, [".ai/pakemin.yaml /exceptions/0/paths/0: exception-outside-scope (locked/a.txt)"]);
  assert.deepEqual(validate(project(t, INVALID["an invalid include"][0])).errors, [".ai/rules.yaml /rules: invalid-rule-shape"]);
});

// Names and text from the project must not add lines to a CI log or change the direction of the text.
const UNSAFE = { "\n": "\\n", "\r": "\\r", "\u001b": "\\u001b", "\u007f": "\\u007f", "\u0085": "\\u0085", "\u009b": "\\u009b", "\u061c": "\\u061c", "\u200e": "\\u200e", "\u200f": "\\u200f", "\u2028": "\\u2028", "\u2029": "\\u2029", "\u202a": "\\u202a", "\u202e": "\\u202e", "\u2066": "\\u2066", "\u2069": "\\u2069" };

test("validate escapes every unsafe character in its messages", { skip: process.platform === "win32" }, (t) => {
  for (const [character, escaped] of Object.entries(UNSAFE)) {
    const root = project(t, { [MANIFEST]: `${BASE}${JSON.stringify(`a${character}::error::b`)}: 1\n` });
    assert.deepEqual(validate(root).errors, [`.ai/pakemin.yaml /a${escaped}::error::b: unknown-top-level-key`], escaped);
  }
  const name = Object.keys(UNSAFE).join("");
  const printed = Object.values(UNSAFE).join("");
  const root = project(t, {
    [`${name}/${MANIFEST}`]: BASE,
    [MANIFEST]: BASE,
    [`docs/adr/a${name}::error::b.md`]: "text\n",
    "README.md": `[a](<b${name}::error::c>)\n`
  });
  const { errors, warnings } = validate(root);
  assert.deepEqual(warnings, [`${printed}/.ai/pakemin.yaml is not read by \`pakemin check\` from this folder; \`pakemin check ${printed}\` reads it`]);
  assert.equal(errors.length, 2);
  for (const error of errors) assert.ok(error.includes(`${printed}::error::`), error);
  const missing = pakemin(root, "validate", `no${name}`);
  assert.equal(missing.stderr, `Error: target path does not exist: ${path.join(root, `no${printed}`)}\n`);
});

test("validate stops at a symlink to a device", { skip: process.platform === "win32" }, (t) => {
  const root = project(t);
  fs.rmSync(path.join(root, ".ai/README.md"));
  fs.symlinkSync("/dev/zero", path.join(root, ".ai/README.md"));
  const { status, stderr } = spawnSync(process.execPath, [BIN, "validate"], { cwd: root, encoding: "utf8", timeout: 20_000 });
  assert.equal(status, 1);
  assert.match(stderr, /^Error: cannot read .*README\.md: not a regular file\n$/);
});

test("validate and check reject rules that come from a submodule", (t) => {
  const library = project(t, { "rules.yaml": "rules: []\n" });
  const shared = project(t, { [MANIFEST]: INCLUDES("shared/rules.yaml") });
  addSubmodule(shared, library, ".ai/shared");
  const governance = temporary(t);
  git(governance, "init", "-q");
  fs.cpSync(path.join(library, ".ai"), governance, { recursive: true });
  write(governance, { "pakemin.yaml": BASE });
  commit(governance);
  const whole = project(t);
  git(whole, "rm", "-rq", ".ai");
  fs.rmSync(path.join(whole, ".ai"), { recursive: true, force: true });
  addSubmodule(whole, governance, ".ai");

  for (const [root, message, code] of [[shared, ".ai/pakemin.yaml /includes/0: missing-include", "missing-include"], [whole, ".ai/pakemin.yaml: invalid-governance-root", "invalid-governance-root"]]) {
    const result = validate(root);
    assert.deepEqual([result.status, result.errors], [1, [message]]);
    const checked = pakemin(root, "check", "--baseline=HEAD", "--target=HEAD");
    assert.equal(checked.status, 3);
    assert.equal(JSON.parse(checked.stderr).errors[0].code, code);
  }
});

test("validate reports other errors together with manifest errors", (t) => {
  const root = project(t, { [MANIFEST]: "a: [", "README.md": "[Missing](missing.md)\n" });
  assert.deepEqual(validate(root).errors, [".ai/pakemin.yaml: invalid-yaml", "README.md links to missing target missing.md"]);
});

test("validate rejects a manifest in a .ai folder outside the project, but not the folder alone", (t) => {
  const root = project(t, { "README.md": "text\n" });
  const outside = path.join(temporary(t), "ai");
  fs.cpSync(path.join(root, ".ai"), outside, { recursive: true });
  fs.rmSync(path.join(root, ".ai"), { recursive: true });
  fs.symlinkSync(outside, path.join(root, ".ai"), "dir");
  assert.equal(validate(root).status, 0);
  fs.writeFileSync(path.join(outside, "pakemin.yaml"), BASE);
  assert.deepEqual(validate(root), { status: 1, note: CHECKED, errors: [".ai/pakemin.yaml: invalid-governance-root"], warnings: [] });
});

test("validate rejects a manifest that it cannot read", { skip: process.platform === "win32" || process.getuid() === 0 }, (t) => {
  const root = project(t, { [MANIFEST]: BASE });
  fs.chmodSync(path.join(root, MANIFEST), 0);
  assert.deepEqual(validate(root), { status: 1, note: CHECKED, errors: [".ai/pakemin.yaml: governance-read-failed (cannot read .ai/pakemin.yaml)"], warnings: [] });
});

test("validate --links-only does not check or mention the manifest", (t) => {
  const root = project(t, { [MANIFEST]: "a: [" });
  assert.deepEqual(validate(root, "--links-only"), { status: 0, note: undefined, errors: [], warnings: [] });
});

test("validate checks files that are not staged, and check requires staging", (t) => {
  const root = project(t, { "README.md": "text\n" });
  write(root, { [MANIFEST]: BASE });
  assert.equal(validate(root).status, 0);
  const checked = check(root);
  assert.equal(checked.status, 3);
  assert.match(checked.stderr, /manifest-not-in-baseline/);
  assert.match(checked.stderr, /governance-file-untracked/);
});

test("validate checks the manifest outside a Git repository", (t) => {
  const root = temporary(t);
  assert.equal(pakemin(root, "init").status, 0);
  describeProject(root);
  write(root, { [MANIFEST]: BASE, [`app/${MANIFEST}`]: `${BASE}${RULES("src/**")}`, "app/src/index.js": "text\n" });
  assert.deepEqual(validate(root), { status: 0, note: CHECKED, errors: [], warnings: [] });
  write(root, { [MANIFEST]: "a: [" });
  assert.equal(validate(root).status, 1);
});

const NESTED = "packages/app/.ai/pakemin.yaml is not read by `pakemin check` from this folder; `pakemin check packages/app` reads it";
const MISPLACED = (pattern) => `packages/app/.ai/pakemin.yaml: "${pattern}" matches no file, but "packages/app/${pattern}" does; patterns start at the Git root`;
const INVALID_NESTED = (where, code) => `packages/app/${where}: ${code}; \`pakemin check packages/app\` will stop with this error`;
const APP = { "packages/app/src/index.js": "text\n", "packages/app/test/index.js": "text\n" };
const packageOnly = (rules, files = {}) => ({ ...APP, [`packages/app/${MANIFEST}`]: `${BASE}${rules}`, ...files });
const nested = (rules, files = {}) => ({ [MANIFEST]: BASE, ...packageOnly(rules, files) });

const WARNINGS = {
  "a manifest inside a package": [nested(""), [NESTED]],
  "an invalid manifest inside a package": [nested("extra: 1\n"), [NESTED, INVALID_NESTED(".ai/pakemin.yaml /extra", "unknown-top-level-key")]],
  "an invalid include inside a package": [nested('includes: ["rules.yaml"]\n', { "packages/app/.ai/rules.yaml": "rules: 5\n" }), [NESTED, INVALID_NESTED(".ai/rules.yaml /rules", "invalid-rule-shape")]],
  "a broken manifest symlink inside a package": [{ [MANIFEST]: BASE, ...APP, [`packages/app/${MANIFEST}`]: { link: "nowhere.yaml" } }, [NESTED, INVALID_NESTED(".ai/pakemin.yaml", "missing-manifest")]],
  "an exception outside its scope inside a package": [{ [MANIFEST]: BASE, ...APP, [`packages/app/${MANIFEST}`]: OUTSIDE_EXCEPTION }, [NESTED, INVALID_NESTED(".ai/pakemin.yaml /exceptions/0/paths/0", "exception-outside-scope (locked/a.txt)")]],
  "a package manifest that cannot be processed": [{ [MANIFEST]: BASE, ...APP, "packages/app/.ai/a\\b.yaml": BASE, [`packages/app/${MANIFEST}`]: { link: "a\\b.yaml" } }, [NESTED, INVALID_NESTED(".ai/pakemin.yaml", "internal-error (invalid governance resolver input)")]],
  "a package manifest with patterns from the package folder": [nested(REQUIRES("src/**", "test/**")), [NESTED, MISPLACED("src/**"), MISPLACED("test/**")]],
  "the same wrong pattern in two places": [nested(RULES("src/**", "src/**")), [NESTED, MISPLACED("src/**")]],
  "a wrong pattern in a scope": [nested('  - { id: code, parent: repository, paths: ["src/**"] }\n'), [NESTED, MISPLACED("src/**")]],
  "a wrong pattern in an include of a package": [nested('includes: ["rules.yaml"]\n', { "packages/app/.ai/rules.yaml": RULES("src/**") }), [NESTED, MISPLACED("src/**").replace("pakemin.yaml", "rules.yaml")]],
  "a package manifest with patterns from the Git root": [nested(REQUIRES("packages/app/src/**", "packages/app/test/**")), [NESTED]],
  "a pattern that also matches from the Git root": [nested(RULES("src/**"), { "src/index.js": "text\n" }), [NESTED]],
  "a pattern for a folder that does not exist": [nested(RULES("dist/**")), [NESTED]],
  "a correct package manifest, without a manifest at the root": [packageOnly(RULES("packages/app/src/**")), []],
  "a wrong pattern in a package, without a manifest at the root": [packageOnly(RULES("src/**")), [MISPLACED("src/**")]],
  "an invalid package manifest, without a manifest at the root": [packageOnly("extra: 1\n"), [INVALID_NESTED(".ai/pakemin.yaml /extra", "unknown-top-level-key")]],
  "a wrong pattern with two wildcards of each kind": [nested(RULES("**/src/**", "s*c/*nd*.js")), [NESTED, MISPLACED("s*c/*nd*.js")]],
  "a wrong pattern in the manifest at the root": [{ ...APP, [MANIFEST]: `${BASE}${RULES("src/**")}` }, []],
  "an ignored package manifest": [nested(RULES("src/**"), { ".gitignore": "packages/app/.ai/\n" }), []]
};

for (const [name, [files, warnings]] of Object.entries(WARNINGS)) {
  test(`validate prints ${warnings.length || "no"} warning(s) for ${name}`, (t) => {
    const root = project(t, files);
    assert.deepEqual(validate(root), { status: 0, note: files[MANIFEST] ? CHECKED : NOT_FOUND, errors: [], warnings });
  });
}

// Each of these patterns takes far longer than the limit if it is compared with the files or exception paths below.
test("validate does not get stuck on slow patterns in a package", (t) => {
  const name = "a".repeat(200);
  const deep = "a/".repeat(30);
  const slow = { "in a file name": `${"*a".repeat(9)}*b`, "in folders": `${"**/a/".repeat(9)}**/b` };
  for (const [where, pattern] of Object.entries(slow)) {
    const exception = (file) => `exceptions:\n  - id: exception.slow\n    rule: repository.locked\n    scope: repository\n    paths: ["${file}"]\n    reason: Test.\n    approvedBy: maintainer\n`;
    const files = { [`packages/app/${name}`]: "text\n", [`packages/app/${deep}x`]: "text\n" };
    const scope = `  - { id: slow, parent: repository, paths: ["${pattern}"] }\n`;
    const root = project(t, nested(`${scope}${RULES(pattern, "src/**")}${exception(where === "in folders" ? `${deep}x` : name)}`, files));
    const { status, stdout } = spawnSync(process.execPath, [BIN, "validate"], { cwd: root, encoding: "utf8", timeout: 20_000 });
    assert.equal(status, 0, where);
    assert.ok(stdout.includes(NESTED) && !stdout.includes("matches no file"), stdout);
  }
});

test("validate does not warn about manifests in submodules or deleted manifests", (t) => {
  const root = project(t, nested(""));
  fs.rmSync(path.join(root, "packages/app/.ai"), { recursive: true });
  write(root, { [`vendor/${MANIFEST}`]: BASE });
  const vendor = path.join(root, "vendor");
  git(vendor, "init", "-q");
  commit(vendor);
  git(root, "add", "vendor");
  assert.match(git(root, "ls-files", "--stage", "vendor"), /^160000 /);
  assert.deepEqual(validate(root).warnings, []);
});

test("validate checks the manifest of a package when it gets the path of the package", (t) => {
  const root = project(t, { [MANIFEST]: BASE, ...APP });
  assert.equal(pakemin(root, "init", "packages/app").status, 0);
  describeProject(path.join(root, "packages/app"));
  write(root, { [`packages/app/${MANIFEST}`]: `${BASE}${RULES("src/**")}` });
  const inPackage = () => validate(root, "packages/app");
  assert.deepEqual(inPackage(), { status: 0, note: CHECKED, errors: [], warnings: [MISPLACED("src/**").replace("packages/app/.ai", ".ai")] });
  write(root, { [`packages/app/${MANIFEST}`]: "a: [" });
  assert.deepEqual(inPackage(), { status: 1, note: CHECKED, errors: [".ai/pakemin.yaml: invalid-yaml"], warnings: [] });
});

// Manifests that people copy from the documents must not cause warnings, here or in a repository like the one they describe.
for (const [name, marker] of [["README.md"], ["docs/getting-started/tutorial.md"], ["docs/getting-started/monorepo.md"], ["docs/getting-started/ci.md", 'type: changed-path-requires-review']]) {
  test(`validate accepts the manifest in ${name} without warnings`, (t) => {
    const examples = [...fs.readFileSync(path.join(ROOT, name), "utf8").replaceAll("\r\n", "\n").matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((match) => match[1]);
    const found = examples.filter((text) => text.includes(marker ?? "formatVersion:"));
    assert.equal(found.length, 1, "the document has one manifest");
    const manifest = marker ? `${BASE}${found[0]}` : found[0];

    const listed = spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" });
    const files = listed.status === 0 ? listed.stdout.split("\0").filter((file) => file && file !== "README.md" && !file.endsWith(".md")) : [];
    const pakeminFiles = Object.fromEntries(files.map((file) => [file, "text\n"]));
    for (const surroundings of [APP, pakeminFiles]) {
      const root = project(t, { ...surroundings, [MANIFEST]: manifest });
      assert.deepEqual(validate(root), { status: 0, note: CHECKED, errors: [], warnings: [] });
    }
  });
}

function project(t, files = {}) {
  const root = temporary(t);
  git(root, "init", "-q");
  assert.equal(pakemin(root, "init").status, 0);
  describeProject(root);
  write(root, files);
  commit(root);
  return root;
}

// Without this, validate warns that the starter template is unchanged.
function describeProject(root) { fs.appendFileSync(path.join(root, ".ai/context/project.md"), "\nA test project.\n"); }

function validate(root, ...args) {
  const { status, stdout, stderr } = pakemin(root, "validate", ...args);
  assert.equal(stderr, "");
  const lines = stdout.trimEnd().split("\n");
  const starting = (prefix) => lines.filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length));
  const errors = starting("error: ");
  const warnings = starting("warning: ");
  assert.match(lines.at(-1), status === 0 ? /^Pakemin validation passed/ : /^Pakemin validation failed/);
  const notes = lines.slice(0, -1).filter((line) => !/^(error|warning): /.test(line));
  assert.ok(notes.length <= 1, stdout);
  return { status, note: notes[0], errors, warnings };
}

function check(root) { return pakemin(root, "check", "--baseline=HEAD", "--working-tree"); }

function pakemin(cwd, ...args) { return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: "utf8" }); }

function temporary(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-validate-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function write(root, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (typeof content === "string") fs.writeFileSync(file, content);
    else fs.symlinkSync(content.link, file);
  }
}

function addSubmodule(root, source, name) {
  git(root, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", source, name);
  commit(root);
}

function commit(root) {
  git(root, "add", "-A");
  git(root, "commit", "-qm", "commit");
}

function git(cwd, ...args) {
  const result = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

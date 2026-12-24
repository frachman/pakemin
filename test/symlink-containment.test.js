import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../src/cli.js";

function sandbox() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-symlink-")));
  const root = path.join(base, "target");
  const outside = path.join(base, "outside");
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  return { base, root, outside };
}

function memoryIo(cwd) {
  const stream = () => ({ text: "", write(value) { this.text += value; } });
  return { cwd, stdout: stream(), stderr: stream() };
}

async function run(args, cwd) {
  const io = memoryIo(cwd);
  const exitCode = await runCli(args, io);
  return { exitCode, io };
}

function listAll(dir) {
  return fs.readdirSync(dir, { recursive: true });
}

function initProject(root) {
  return run(["init", root], root);
}

const flagSets = [[], ["--force"], ["--dry-run"], ["--force", "--dry-run"]];

for (const flags of flagSets) {
  const label = flags.join(" ") || "no flags";

  test(`init refuses a .ai symlink that leaves the root (${label})`, async () => {
    const { root, outside } = sandbox();
    fs.symlinkSync(outside, path.join(root, ".ai"));

    const { exitCode, io } = await run(["init", root, ...flags], root);

    assert.notEqual(exitCode, 0);
    assert.match(io.stderr.text, /outside the target root/);
    assert.match(io.stderr.text, /\.ai is a symlink/);
    assert.deepEqual(listAll(outside), []);
  });

  test(`init refuses a dangling .ai symlink (${label})`, async () => {
    const { root, base, outside } = sandbox();
    fs.symlinkSync(path.join(base, "missing"), path.join(root, ".ai"));

    const { exitCode, io } = await run(["init", root, ...flags], root);

    assert.notEqual(exitCode, 0);
    assert.match(io.stderr.text, /\.ai is a dangling/);
    assert.equal(fs.existsSync(path.join(base, "missing")), false);
    assert.deepEqual(listAll(outside), []);
  });

  test(`init refuses an escaping subdirectory symlink without partial output (${label})`, async () => {
    const { root, outside } = sandbox();
    fs.mkdirSync(path.join(root, ".ai"));
    fs.symlinkSync(outside, path.join(root, ".ai/context"));

    const { exitCode, io } = await run(["init", root, ...flags], root);

    assert.notEqual(exitCode, 0);
    assert.match(io.stderr.text, /\.ai\/context is a symlink/);
    assert.deepEqual(listAll(outside), []);
    assert.equal(fs.existsSync(path.join(root, ".ai/README.md")), false);
  });

  test(`init refuses an escaping destination file symlink (${label})`, async () => {
    const { root, outside } = sandbox();
    fs.mkdirSync(path.join(root, ".ai"));
    const victim = path.join(outside, "victim.md");
    fs.writeFileSync(victim, "keep\n");
    fs.symlinkSync(victim, path.join(root, ".ai/README.md"));

    const { exitCode, io } = await run(["init", root, ...flags], root);

    assert.notEqual(exitCode, 0);
    assert.match(io.stderr.text, /\.ai\/README\.md is a symlink/);
    assert.equal(fs.readFileSync(victim, "utf8"), "keep\n");
    assert.equal(fs.existsSync(path.join(root, ".ai/context")), false);
  });

  test(`init refuses a dangling destination file symlink (${label})`, async () => {
    const { root, outside } = sandbox();
    fs.mkdirSync(path.join(root, ".ai"));
    const missing = path.join(outside, "created-by-bug.md");
    fs.symlinkSync(missing, path.join(root, ".ai/README.md"));

    const { exitCode, io } = await run(["init", root, ...flags], root);

    assert.notEqual(exitCode, 0);
    assert.match(io.stderr.text, /\.ai\/README\.md is a dangling/);
    assert.equal(fs.existsSync(missing), false);
  });

  test(`adapters generate refuses escaping adapter directories (${label})`, async () => {
    for (const dir of [".cursor", ".github"]) {
      const { root, outside } = sandbox();
      assert.equal((await initProject(root)).exitCode, 0);
      fs.symlinkSync(outside, path.join(root, dir));

      const { exitCode, io } = await run(
        ["adapters", "generate", root, "--only=agents,claude,cursor,copilot", ...flags],
        root
      );

      assert.notEqual(exitCode, 0, dir);
      assert.match(io.stderr.text, new RegExp(`${dir.replace(".", "\\.")} is a symlink`));
      assert.deepEqual(listAll(outside), [], dir);
    }
  });
}

test("a rejected init leaves nothing written inside the root either", async () => {
  const { root, outside } = sandbox();
  fs.mkdirSync(path.join(root, ".ai"));
  fs.symlinkSync(outside, path.join(root, ".ai/templates"));

  const { exitCode } = await run(["init", root], root);

  assert.notEqual(exitCode, 0);
  assert.deepEqual(listAll(root).sort(), [".ai", ".ai/templates"]);
});

test("a target root reached through a symlink still works", async () => {
  const { base, root } = sandbox();
  const link = path.join(base, "link-to-target");
  fs.symlinkSync(root, link);

  const init = await run(["init", link], base);
  assert.equal(init.exitCode, 0);
  const gen = await run(["adapters", "generate", link], base);
  assert.equal(gen.exitCode, 0);
  assert.equal(fs.existsSync(path.join(root, ".ai/README.md")), true);
  assert.equal(fs.existsSync(path.join(root, "AGENTS.md")), true);
});

test("symlinks that stay inside the root keep working", async () => {
  const { root } = sandbox();
  fs.mkdirSync(path.join(root, "real-ai"));
  fs.symlinkSync("real-ai", path.join(root, ".ai"));

  const { exitCode } = await run(["init", root], root);

  assert.equal(exitCode, 0);
  assert.equal(fs.existsSync(path.join(root, "real-ai/README.md")), true);
});

test("each offending symlink is reported once", async () => {
  const { root, outside } = sandbox();
  fs.symlinkSync(outside, path.join(root, ".ai"));

  const { exitCode, io } = await run(["init", root], root);

  assert.notEqual(exitCode, 0);
  assert.equal(io.stderr.text.match(/\.ai is a symlink/g).length, 1);
  assert.equal(io.stderr.text.trim().split("\n").length, 2);
});

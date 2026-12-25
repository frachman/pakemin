import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { git, limitMessage } from "../git.js";
import { runtimeError } from "./changes.js";

const CI_GUIDE = "https://github.com/frachman/pakemin/blob/master/docs/getting-started/ci.md";
const KIND_BY_STATUS = { A: "added", M: "modified", D: "deleted" };

// `repository` is the Git root found by resolveRepository.
export function resolveComparison(repository, baseline, target) {
  const baselineCommit = resolveRevision(repository, baseline);
  if (!baselineCommit.ok) return { ok: false, errors: [runtimeError("invalid-comparison", `baseline revision does not resolve: ${baseline}`)] };

  const workingTree = target === "working-tree";
  const targetCommit = resolveRevision(repository, workingTree ? "HEAD" : target);
  if (!targetCommit.ok) return { ok: false, errors: [runtimeError("invalid-comparison", `target revision does not resolve: ${workingTree ? "HEAD" : target}`)] };

  const ancestryError = checkAncestry(repository, baselineCommit.oid, targetCommit.oid, workingTree);
  if (ancestryError) return { ok: false, errors: [ancestryError] };

  return { ok: true, comparison: { source: "git", baseline: baselineCommit.oid, target: workingTree ? "working-tree" : targetCommit.oid, reproducible: !workingTree } };
}

export function collectChanges(repository, baseline, target) {
  const resolved = resolveComparison(repository, baseline, target);
  if (!resolved.ok) return resolved;

  // Explicit options keep the change set independent of Git config. The rename limit would otherwise come from diff.renameLimit,
  // and .gitmodules or Git config could hide submodule changes. "untracked" skips untracked files inside submodules, as for the
  // rest of the working tree.
  const workingTree = target === "working-tree";
  const args = ["diff", "--find-renames", "-l1000", "--ignore-submodules=untracked", "--name-status", "-z", resolved.comparison.baseline];
  if (!workingTree) args.push(resolved.comparison.target);

  const diff = workingTree ? git(repository, args) : diffCommits(repository, args);
  if (diff.limitExceeded) return { ok: false, errors: [runtimeError("change-collection-failed", limitMessage("git diff"))] };
  if (!diff.ok) return { ok: false, errors: [runtimeError("change-collection-failed", diff.message ?? `git diff failed for ${baseline}..${target}`)] };

  return parseNameStatus(diff.stdout);
}

// Compares two commits in an empty Git directory that shares only the objects. Attributes, the index, and configuration can
// change the result, and in the real repository they come from the checkout or the local user.
function diffCommits(repository, args) {
  const objects = git(repository, ["rev-parse", "--git-path", "objects"]);
  if (!objects.ok) return objects;

  let directory;
  try {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "pakemin-diff-"));
    fs.mkdirSync(path.join(directory, "refs"));
    fs.writeFileSync(path.join(directory, "HEAD"), "ref: refs/heads/none\n");
    const sha256 = args.at(-1).length === 64;
    fs.writeFileSync(path.join(directory, "config"), `[core]\n\trepositoryformatversion = ${sha256 ? 1 : 0}\n\tbare = true\n${sha256 ? "[extensions]\n\tobjectformat = sha256\n" : ""}`);
    fs.writeFileSync(path.join(directory, "empty"), "");
    const env = {
      // Git before 2.32 ignores GIT_CONFIG_GLOBAL and looks for the user's configuration in these folders.
      HOME: directory,
      XDG_CONFIG_HOME: directory,
      GIT_CONFIG_GLOBAL: path.join(directory, "empty"),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_COUNT: undefined,
      GIT_CONFIG_PARAMETERS: undefined,
      GIT_DIR: directory,
      GIT_OBJECT_DIRECTORY: path.resolve(repository, objects.stdout.replace(/\r?\n$/, "")),
      GIT_ATTR_NOSYSTEM: "1",
      GIT_ATTR_SOURCE: undefined,
      GIT_COMMON_DIR: undefined,
      GIT_INDEX_FILE: undefined,
      GIT_WORK_TREE: undefined
    };
    const isolated = () => git(directory, ["-c", `core.attributesFile=${path.join(directory, "attributes")}`, ...args], { env });
    const diff = isolated();
    if (diff.ok || diff.limitExceeded) return diff;
    // A partial clone downloads missing files on demand, but only from the real repository.
    git(repository, args);
    return isolated();
  } catch (error) {
    // The code only: the system message contains a random directory name.
    return { ok: false, message: `could not write a temporary directory in ${os.tmpdir()} (${error.code ?? error.message}); check that it exists, is writable, and has free space` };
  } finally {
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
  }
}

function resolveRevision(repository, revision) {
  const result = git(repository, ["rev-parse", "--verify", `${revision}^{commit}`]);
  if (!result.ok) return { ok: false };
  return { ok: true, oid: result.stdout.trim() };
}

function checkAncestry(repository, baseline, target, workingTree) {
  const result = git(repository, ["merge-base", "--is-ancestor", baseline, target]);
  if (result.ok) return null;
  if (result.status !== 1) return runtimeError("change-collection-failed", `git could not compare the history of ${baseline} and ${target}`);

  const shallow = git(repository, ["rev-parse", "--is-shallow-repository"]).stdout.trim() === "true";
  return runtimeError("invalid-comparison", [
    `baseline ${baseline} is not an ancestor of ${workingTree ? `HEAD ${target}` : `target ${target}`}.`,
    shallow ? "This clone is shallow, so missing history can also cause this error; fetch more history and try again." : null,
    `For a local check, use the output of: git merge-base ${baseline} ${target}.`,
    `In CI, follow ${CI_GUIDE} instead.`
  ].filter(Boolean).join(" "));
}

function parseNameStatus(output) {
  const tokens = output.split("\0");
  const changes = [];
  let index = 0;
  while (index < tokens.length) {
    const status = tokens[index];
    index += 1;
    if (status === "") continue;
    const marker = status[0];
    if (marker === "R") {
      const oldPath = tokens[index];
      const newPath = tokens[index + 1];
      index += 2;
      changes.push({ kind: "renamed", oldPath, newPath });
      continue;
    }
    const file = tokens[index];
    index += 1;
    if (!Object.hasOwn(KIND_BY_STATUS, marker)) return { ok: false, errors: [runtimeError("unsupported-change-kind", `unsupported git change status ${JSON.stringify(marker)} for path ${JSON.stringify(file)}`)] };
    changes.push({ kind: KIND_BY_STATUS[marker], path: file });
  }
  return { ok: true, changes };
}

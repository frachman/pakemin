import { git, limitMessage } from "../git.js";
import { runtimeError } from "./changes.js";

const KIND_BY_STATUS = { A: "added", M: "modified", D: "deleted" };

export function resolveComparison(root, baseline, target) {
  const repository = resolveRepository(root);
  if (!repository.ok) return repository;

  const baselineCommit = resolveRevision(repository.path, baseline);
  if (!baselineCommit.ok) return { ok: false, errors: [runtimeError("invalid-comparison", `baseline revision does not resolve: ${baseline}`)] };

  const workingTree = target === "working-tree";
  const targetCommit = resolveRevision(repository.path, workingTree ? "HEAD" : target);
  if (!targetCommit.ok) return { ok: false, errors: [runtimeError("invalid-comparison", `target revision does not resolve: ${workingTree ? "HEAD" : target}`)] };

  const ancestryError = checkAncestry(repository.path, baselineCommit.oid, targetCommit.oid, workingTree);
  if (ancestryError) return { ok: false, errors: [ancestryError] };

  return { ok: true, comparison: { source: "git", baseline: baselineCommit.oid, target: workingTree ? "working-tree" : targetCommit.oid, reproducible: !workingTree } };
}

export function collectChanges(root, baseline, target) {
  const resolved = resolveComparison(root, baseline, target);
  if (!resolved.ok) return resolved;

  const repository = resolveRepository(root);
  if (!repository.ok) return repository;

  // Explicit options keep the change set independent of Git config. The rename limit would otherwise come from diff.renameLimit,
  // and .gitmodules or Git config could hide submodule changes. "untracked" skips untracked files inside submodules, as for the
  // rest of the working tree.
  const args = ["diff", "--find-renames", "-l1000", "--ignore-submodules=untracked", "--name-status", "-z", resolved.comparison.baseline];
  if (target !== "working-tree") args.push(resolved.comparison.target);

  const diff = git(repository.path, args);
  if (diff.limitExceeded) return { ok: false, errors: [runtimeError("change-collection-failed", limitMessage("git diff"))] };
  if (!diff.ok) return { ok: false, errors: [runtimeError("change-collection-failed", `git diff failed for ${baseline}..${target}`)] };

  return parseNameStatus(diff.stdout);
}

export function resolveRepository(root) {
  const result = git(root, ["rev-parse", "--show-toplevel"]);
  if (result.unavailable) return { ok: false, errors: [runtimeError("change-collection-failed", "git could not be started; check that it is installed and on PATH")] };
  if (!result.ok || !result.stdout.trim()) return { ok: false, errors: [runtimeError("change-collection-failed", `not a git work tree: ${root}`)] };
  const prefix = git(root, ["rev-parse", "--show-prefix"]);
  return { ok: true, path: result.stdout.trim(), prefix: prefix.stdout.replace(/\/?\n$/, "") };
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
    "In CI, follow docs/getting-started/ci.md instead."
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

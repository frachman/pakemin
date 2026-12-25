import path from "node:path";

import { git, limitMessage } from "../git.js";
import { diagnostic, sortDiagnostics } from "../governance/diagnostics.js";
import { commitTree, diskTree, loadGovernanceFrom, resolveGovernancePaths } from "../governance/index.js";
import { checkRoot } from "./repository.js";
import { configurationEnvelope, configurationErrors, runtimeEnvelope, runtimeError } from "./changes.js";

const MANIFEST = ".ai/pakemin.yaml";

// Rules come from the baseline only. The target is loaded to validate it and to find its governance paths.
export function loadRevisions(root, repository, comparison) {
  const baselineTree = commitTree(repository.path, comparison.baseline, repository.prefix);
  const workingTree = comparison.target === "working-tree";
  const targetTree = workingTree ? diskTree(path.join(repository.path, repository.prefix)) : commitTree(repository.path, comparison.target, repository.prefix);

  const rootError = checkRoot(root, repository, workingTree ? [baselineTree] : [baselineTree, targetTree], workingTree);
  if (rootError) return runtimeEnvelope([rootError]);

  const baseline = validate(baselineTree);
  const target = validate(targetTree);
  if (workingTree) {
    const untracked = findUntracked(repository, [...targetTree.used]);
    if (!untracked.ok) return untracked;
    target.errors = sortDiagnostics([...target.errors, ...untracked.paths.map((file) => diagnostic("governance-file-untracked", file))]);
  }

  if (hasCode(baseline, "missing-manifest")) {
    if (hasCode(target, "missing-manifest")) target.errors = [];
    else if (!hasCode(target, "invalid-governance-root")) baseline.errors = [diagnostic("manifest-not-in-baseline", MANIFEST)];
  }

  const errors = [...configurationErrors(baseline.errors, "baseline"), ...configurationErrors(target.errors, "target")];
  if (errors.length) return configurationEnvelope(errors);

  const paths = new Set([...baselineTree.used, ...targetTree.used].map((file) => repository.prefix ? `${repository.prefix}/${file}` : file));
  return { ok: true, governance: baseline.governance, paths };
}

function validate(tree) {
  const loaded = loadGovernanceFrom(tree);
  if (!loaded.ok) return { errors: loaded.errors };
  // An exception outside its scope passes loading but stops every later check, so reject it before it reaches a baseline.
  const resolved = resolveGovernancePaths(loaded.governance, []);
  return { governance: loaded.governance, errors: resolved.ok ? [] : resolved.errors };
}

function hasCode(revision, code) { return revision.errors.some((error) => error.code === code); }

function findUntracked(repository, files) {
  if (files.length === 0) return { ok: true, paths: [] };
  const inRepository = (file) => repository.prefix ? `${repository.prefix}/${file}` : file;
  const listed = git(repository.path, ["--literal-pathspecs", "ls-files", "-z", "--", ...files.map(inRepository)]);
  if (listed.limitExceeded) return runtimeEnvelope([runtimeError("change-collection-failed", limitMessage("git ls-files"))]);
  if (!listed.ok) return runtimeEnvelope([runtimeError("change-collection-failed", "git ls-files failed for the governance files")]);
  const tracked = new Set(listed.stdout.split("\0"));
  return { ok: true, paths: files.filter((file) => !tracked.has(inRepository(file))) };
}

import fs from "node:fs";
import path from "node:path";

import { git } from "../git.js";
import { runtimeError } from "./changes.js";

const MAX_SYMLINKS = 40;

// Finds the Git root and the verified root's path inside it from the path as written. Asking Git from inside the directory
// would follow a symlink or enter a submodule there, and a change could then point the check at other governance.
// `cwd` is the directory the path was written from. Its own repository is used when it contains the path.
export function resolveRepository(root, cwd = root) {
  const current = topLevel(nearestDirectory(cwd));
  if (current.unavailable) return failure("change-collection-failed", "git could not be started; check that it is installed and on PATH");

  const found = (current.path && within(root, current.path)) || search(root);
  if (found) return { ok: true, ...found };
  if (!fs.existsSync(root)) return failure("invalid-comparison", `path to verify does not exist: ${root}`);
  if (!fs.statSync(root).isDirectory()) return failure("invalid-comparison", `path to verify is not a directory: ${root}`);
  return failure("change-collection-failed", `not a git work tree: ${root}`);
}

// Checks the verified root itself. Two commits are checked in their trees only, so the result is the same from any checkout.
export function checkRoot(root, repository, trees, workingTree) {
  if (repository.prefix === "") return null;

  const parts = repository.prefix.split("/");
  const lookups = trees.map((tree) => (index) => tree.entryType(parts.slice(0, index)));
  if (workingTree) lookups.push((index) => diskType(path.join(repository.path, ...parts.slice(0, index))));

  for (let index = 1; index <= parts.length; index += 1) {
    const types = lookups.map((lookup) => lookup(index));
    const name = parts.slice(0, index).join("/");
    if (types.includes("symlink")) return runtimeError("invalid-comparison", `path to verify goes through a symlink inside the repository: ${name}. Use the path of the real directory.`);
    if (types.includes("submodule")) return runtimeError("invalid-comparison", `path to verify is inside another Git repository: ${name}. Run the check from inside that repository to verify it.`);
  }

  const types = lookups.map((lookup) => lookup(parts.length));
  if (workingTree ? types.at(-1) !== "directory" : !types.includes("directory")) {
    const exists = types.some((type) => type !== "missing");
    return runtimeError("invalid-comparison", `path to verify ${exists ? "is not a directory" : "does not exist"}: ${root}`);
  }
  return null;
}

function failure(code, message) { return { ok: false, errors: [runtimeError(code, message)] }; }

function topLevel(directory) {
  const result = git(directory, ["rev-parse", "--show-toplevel"]);
  if (result.unavailable) return { unavailable: true };
  return { path: result.ok ? result.stdout.replace(/\r?\n$/, "") : "" };
}

// Symlinks above the Git root are allowed, so the root is matched by its real location. The outermost match wins: a deeper
// one is a symlink inside the repository that leads back to its root.
function within(root, repository) {
  const real = realPath(repository);
  const match = ancestors(root).find((directory) => realPath(directory) === real);
  return match === undefined ? null : located(match, root);
}

// For a path outside the current repository. An outer repository that tracks something on the way to the path owns it, even
// if the checkout has a symlink or submodule there. Otherwise the innermost repository is used.
function search(root, fallback = null, links = 0) {
  for (const directory of ancestors(root)) {
    if (hasRepository(directory)) {
      const found = located(directory, root);
      if (found.prefix === "" || tracks(found)) return found;
      fallback = found;
    } else if (isSymlink(directory)) {
      // Start again from the destination's top, because the destination can be inside a repository too.
      const real = realPath(directory);
      if (real === null || links === MAX_SYMLINKS) return fallback;
      return search(path.join(real, path.relative(directory, root)), fallback, links + 1);
    }
  }
  return fallback;
}

function located(repository, root) {
  return { path: repository, prefix: path.relative(repository, root).split(path.sep).join("/") };
}

function hasRepository(directory) {
  return fs.existsSync(path.join(directory, ".git")) && realPath(topLevel(directory).path) === realPath(directory);
}

function tracks({ path: repository, prefix }) {
  const listed = git(repository, ["--literal-pathspecs", "ls-files", "-z", "--", prefix]);
  // Output above the limit means that the path is tracked.
  if (listed.stdout || listed.limitExceeded) return true;
  // A symlink or submodule higher up is one index entry, and paths below it are not listed.
  const parts = prefix.split("/");
  const parents = parts.slice(1).map((_, index) => parts.slice(0, index + 1).join("/"));
  return parents.some((parent) => git(repository, ["--literal-pathspecs", "ls-files", "-z", "--", parent]).stdout.split("\0").includes(parent));
}

function ancestors(directory) {
  const parent = path.dirname(directory);
  return parent === directory ? [directory] : [...ancestors(parent), directory];
}

function nearestDirectory(directory) {
  return ancestors(directory).reverse().find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) ?? directory;
}

function realPath(file) {
  if (!file) return null;
  try { return fs.realpathSync.native(file); } catch { return null; }
}

function isSymlink(file) { return fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false; }

function diskType(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return "missing";
  if (stat.isSymbolicLink()) return "symlink";
  if (!stat.isDirectory()) return "file";
  return fs.existsSync(path.join(file, ".git")) ? "submodule" : "directory";
}

import fs from "node:fs";
import path from "node:path";

import { git } from "../git.js";

const MAX_SYMLINKS = 40;

// A source tree resolves paths below one root, either on disk or inside a commit. Both use the same walk, so containment and
// symlink rules cannot differ between them. `used` collects every file and symlink that was needed, relative to the root.
//
// `committed` treats a nested repository like the submodule that Git would commit, so its files are not found.
export function diskTree(root, { committed = false } = {}) {
  const base = fs.realpathSync(root);
  const absolute = (parts) => path.join(base, ...parts);
  return sourceTree({
    lookup(parts) {
      let stat;
      try { stat = fs.lstatSync(absolute(parts)); } catch (cause) {
        if (cause.code === "ENOENT" || cause.code === "ENOTDIR") return { type: "missing" };
        throw readError(parts, cause);
      }
      if (stat.isSymbolicLink()) return { type: "symlink", target: () => fs.readlinkSync(absolute(parts)).split(path.sep).join("/") };
      if (committed && stat.isDirectory() && fs.existsSync(path.join(absolute(parts), ".git"))) return { type: "submodule" };
      return { type: stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "other" };
    },
    read: (parts) => fs.readFileSync(absolute(parts))
  });
}

// `prefix` is the verified root relative to the Git root, without a trailing slash. A prefix that is not a directory in the
// commit gives an empty tree.
export function commitTree(repository, commit, prefix = "") {
  const directories = new Map();
  const list = (oid) => {
    if (!directories.has(oid)) directories.set(oid, listTree(repository, oid));
    return directories.get(oid);
  };
  const find = (oid, parts) => {
    let entry = { type: "directory", oid };
    for (const part of parts) {
      if (entry.type !== "directory") return { type: "missing" };
      entry = list(entry.oid).get(part) ?? { type: "missing" };
    }
    return entry;
  };
  const root = find(`${commit}^{tree}`, prefix ? prefix.split("/") : []);
  const lookup = (parts) => root.type === "directory" ? find(root.oid, parts) : { type: "missing" };
  const read = (parts) => readBlob(repository, lookup(parts).oid);
  const tree = sourceTree({
    lookup(parts) {
      const entry = lookup(parts);
      return entry.type === "symlink" ? { type: "symlink", target: () => read(parts).toString("utf8") } : entry;
    },
    read
  });
  // The type of an entry named from the top of the commit, without following symlinks.
  return { ...tree, entryType: (parts) => find(`${commit}^{tree}`, parts).type };
}

function sourceTree({ lookup, read }) {
  const used = new Set();
  return {
    used,
    // Returns { status: "directory" | "file" | "other" | "missing" | "outside" | "cycle", path }.
    resolve(file) {
      const pending = file.split("/");
      const resolved = [];
      let links = 0;
      while (pending.length) {
        const part = pending.shift();
        if (part === "" || part === ".") continue;
        if (part === "..") {
          if (resolved.length === 0) return { status: "outside" };
          resolved.pop();
          continue;
        }
        resolved.push(part);
        const entry = lookup(resolved);
        if (entry.type === "symlink") {
          used.add(resolved.join("/"));
          links += 1;
          if (links > MAX_SYMLINKS) return { status: "cycle" };
          const target = guard(resolved, entry.target);
          // An absolute target points at one machine's file system, never at a place inside a commit.
          if (path.posix.isAbsolute(target) || path.win32.isAbsolute(target)) return { status: "outside" };
          resolved.pop();
          pending.unshift(...target.split("/"));
        } else if (entry.type === "missing" || (entry.type !== "directory" && pending.length)) {
          return { status: "missing" };
        }
      }
      const { type } = resolved.length ? lookup(resolved) : { type: "directory" };
      if (type === "file") used.add(resolved.join("/"));
      return { status: type, path: resolved.join("/") };
    },
    read(file) {
      const parts = file.split("/");
      return guard(parts, () => read(parts));
    }
  };
}

function listTree(repository, oid) {
  const result = git(repository, ["ls-tree", "--full-tree", "-z", oid]);
  if (!result.ok) throw new Error(`git ls-tree failed for ${oid}`);
  return new Map(result.stdout.split("\0").filter(Boolean).map((line) => {
    const tab = line.indexOf("\t");
    const [mode, , entryOid] = line.slice(0, tab).split(" ");
    return [line.slice(tab + 1), { type: typeOf(mode), oid: entryOid }];
  }));
}

function typeOf(mode) {
  if (mode === "040000") return "directory";
  if (mode === "120000") return "symlink";
  if (mode === "160000") return "submodule";
  return mode.startsWith("100") ? "file" : "other";
}

function readBlob(repository, oid) {
  const result = git(repository, ["cat-file", "blob", oid], { encoding: "buffer" });
  if (!result.ok) throw new Error(`git cat-file failed for ${oid}`);
  return result.stdout;
}

function guard(parts, action) {
  try { return action(); } catch (cause) { throw readError(parts, cause); }
}

function readError(parts, cause) {
  const error = new Error(`cannot read ${parts.join("/")}`, { cause });
  error.code = "governance-read-failed";
  return error;
}

import fs from "node:fs";
import path from "node:path";

export function writeFiles(root, files, options) {
  const written = [];
  const skipped = [];
  const blocked = [];

  assertContained(root, files);

  for (const entry of files) {
    const target = path.join(root, entry.file);
    if (exists(target) && !options.force) {
      blocked.push(entry.file);
      continue;
    }

    if (options.dryRun) {
      skipped.push(entry.file);
      continue;
    }

    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `${entry.content.trimEnd()}\n`);
    } catch (error) {
      if (error.code === "ENOTDIR" || error.code === "EEXIST") {
        throw new Error(
          `unable to write ${entry.file}: a path segment exists as a file, not a directory`
        );
      }

      throw error;
    }
    written.push(entry.file);
  }

  return { written, skipped, blocked };
}

// Refuse to write through any symlink that leaves the target root (or cannot be
// resolved). Runs before any write so a rejected run leaves no partial output.
// Symlinks that resolve to a location inside the root remain allowed.
function assertContained(root, files) {
  let realRoot;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    return; // root does not exist yet (dry-run): nothing below it can be a symlink
  }

  const problems = [];
  for (const entry of files) {
    const problem = findEscape(root, realRoot, entry.file);
    if (problem && !problems.includes(problem)) {
      problems.push(problem);
    }
  }

  if (problems.length > 0) {
    throw new Error(`refusing to write outside the target root:\n  ${problems.join("\n  ")}`);
  }
}

function findEscape(root, realRoot, file) {
  let current = root;
  let walked = "";
  for (const segment of file.split("/")) {
    current = path.join(current, segment);
    walked = walked ? `${walked}/${segment}` : segment;

    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch {
      return null; // this segment and everything below it does not exist yet
    }

    if (!stat.isSymbolicLink()) {
      continue;
    }

    let real;
    try {
      real = fs.realpathSync(current);
    } catch {
      return `${walked} is a dangling or unresolvable symlink (needed for ${file})`;
    }

    const rel = path.relative(realRoot, real);
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      return `${walked} is a symlink to ${real}, outside ${realRoot} (needed for ${file})`;
    }
  }

  return null;
}

export function ensureDirectory(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    throw new Error(`unable to create target directory: ${dir}`);
  }
}

export function listMarkdownFiles(root) {
  const results = [];
  walk(root, results);
  return results.filter((file) => file.endsWith(".md"));
}

export function resolveTarget(cwd, target) {
  return path.resolve(cwd, target);
}

export function exists(file) {
  return fs.existsSync(file);
}

export function isDirectory(target) {
  return exists(target) && fs.statSync(target).isDirectory();
}

export function relative(root, file) {
  return path.relative(root, file) || ".";
}

function walk(dir, results) {
  if (!exists(dir)) {
    return;
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if ([".git", "node_modules"].includes(entry.name)) {
      continue;
    }

    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, results);
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
}

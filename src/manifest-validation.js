import fs from "node:fs";
import path from "node:path";

import { git } from "./git.js";
import { compare } from "./governance/diagnostics.js";
import { diskTree, loadGovernanceFrom, validateGovernanceTree } from "./governance/index.js";
import { matchesGovernancePattern } from "./governance/paths.js";
import { resolveRepository } from "./verification/index.js";

const MANIFEST = ".ai/pakemin.yaml";

// Checks the manifest and its includes on disk, with the same code that `check --working-tree` uses.
export function validateManifest(root) {
  const found = hasManifest(root);
  const { governance, errors } = found ? readManifest(root) : { errors: [] };
  return {
    errors: errors.map((error) => oneLine(describe(error))),
    warnings: findWarnings(root, found, governance).map(oneLine),
    note: found ? `Checked ${MANIFEST}` : `No ${MANIFEST} found; rules for \`pakemin check\` were not checked`
  };
}

// Looks at the directory entry itself: the loader reports a broken symlink as a missing manifest.
function hasManifest(root) {
  try { fs.lstatSync(path.join(root, MANIFEST)); return true; } catch (error) { return error.code !== "ENOENT" && error.code !== "ENOTDIR"; }
}

function readManifest(root, validate = validateGovernanceTree) {
  try { return validate(diskTree(root)); } catch (error) {
    if (error.code !== "governance-read-failed") throw error;
    return { errors: [{ code: error.code, source: { document: MANIFEST }, detail: error.message }] };
  }
}

function describe({ code, source, path: file, detail = file }) {
  return `${source.document}${source.field ? ` ${source.field}` : ""}: ${code}${detail === undefined ? "" : ` (${detail})`}`;
}

// Folder names and YAML keys can contain line breaks, which could add misleading lines to a CI log.
function oneLine(text) { return text.replace(/[\u0000-\u001f]/g, (character) => JSON.stringify(character).slice(1, -1)); }

// Warnings need the list of files in Git. Without it, only the manifest itself is checked.
function findWarnings(root, found, governance) {
  const repository = resolveRepository(root);
  if (!repository.ok) return [];
  const files = listFiles(repository.path);
  const folder = repository.prefix ? `${repository.prefix}/` : "";

  const nested = files
    .filter((file) => file.startsWith(folder) && file.endsWith(`/${MANIFEST}`) && file !== `${folder}${MANIFEST}`)
    .map((file) => file.slice(folder.length, -`/${MANIFEST}`.length))
    .filter((name) => hasManifest(path.join(root, name)));

  const warnings = governance ? misplacedPatterns(files, folder, governance) : [];
  for (const name of nested) {
    if (found) warnings.push(`${name}/${MANIFEST} is not read by \`pakemin check\` from this folder; \`pakemin check ${name}\` reads it`);
    const own = readManifest(path.join(root, name), validateUnlessSlow);
    // An example or a test file can be invalid on purpose, so this is not an error.
    warnings.push(...own.errors.map((error) => `${name}/${describe(error)}; \`pakemin check ${name}\` stops on this error`));
    if (own.governance) warnings.push(...misplacedPatterns(files, `${folder}${name}/`, own.governance).map((warning) => `${name}/${warning}`));
  }
  return warnings;
}

// Exceptions are matched with patterns too, so a manifest with a slow pattern is only loaded.
function validateUnlessSlow(tree) {
  const loaded = loadGovernanceFrom(tree);
  if (!loaded.ok) return { errors: loaded.errors };
  return patternsOf(loaded.governance).some(({ pattern }) => isSlow(pattern)) ? { errors: [] } : validateGovernanceTree(tree);
}

// Patterns start at the Git root. In a manifest inside a folder, `src/**` is probably wrong when only `<folder>/src/**` matches.
function misplacedPatterns(files, folder, governance) {
  const patterns = patternsOf(governance);
  if (!folder || patterns.some(({ pattern }) => isSlow(pattern))) return [];
  const inFolder = files.filter((file) => file.startsWith(folder)).map((file) => file.slice(folder.length));
  const matches = (pattern, names) => {
    // Comparing the start of the name first keeps this fast with many files and manifests.
    const start = pattern.split("/")[0].split("*")[0];
    return names.some((name) => name.startsWith(start) && matchesGovernancePattern(pattern, name));
  };
  const warnings = patterns
    .filter(({ pattern }) => matches(pattern, inFolder) && !matches(pattern, files))
    .map(({ document, pattern }) => `${document}: "${pattern}" matches no file, but "${folder}${pattern}" does; patterns start at the Git root`);
  return [...new Set(warnings)];
}

function patternsOf({ scopes, rules }) {
  return [...scopes, ...rules].flatMap(({ definition: { paths = [], when, require: required }, source }) =>
    [...paths, ...(when?.changedPaths.include ?? []), ...(required?.changedPaths.include ?? [])].map((pattern) => ({ document: source.document, pattern })));
}

// Matching time grows with every wildcard, and a long file name could then keep validate busy for minutes.
function isSlow(pattern) {
  const segments = pattern.split("/");
  return segments.filter((segment) => segment === "**").length > 2 || segments.some((segment) => segment !== "**" && segment.split("*").length > 3);
}

// Tracked files, and untracked files that Git does not ignore, relative to the Git root.
function listFiles(repository) {
  const result = git(repository, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  return result.ok ? [...new Set(result.stdout.split("\0").filter(Boolean))].sort(compare) : [];
}

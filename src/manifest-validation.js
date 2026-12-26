import fs from "node:fs";
import path from "node:path";

import { git } from "./git.js";
import { compare } from "./governance/diagnostics.js";
import { diskTree, validateGovernanceTree } from "./governance/index.js";
import { matchesGovernancePattern } from "./governance/paths.js";
import { resolveRepository } from "./verification/index.js";

const MANIFEST = ".ai/pakemin.yaml";

// Checks the manifest and its includes on disk, with the same code that `check --working-tree` uses.
export function validateManifest(root) {
  if (!hasManifest(root)) return { errors: [], warnings: [], note: `No ${MANIFEST} found; rules for \`pakemin check\` were not checked` };

  const { governance, errors } = readManifest(root);
  return { errors: errors.map(describe).map(oneLine), warnings: findWarnings(root, governance).map(oneLine), note: `Checked ${MANIFEST}` };
}

// Looks at the directory entry itself: the loader reports a broken symlink as a missing manifest.
function hasManifest(root) {
  try { fs.lstatSync(path.join(root, MANIFEST)); return true; } catch (error) { return error.code !== "ENOENT" && error.code !== "ENOTDIR"; }
}

function readManifest(root) {
  try { return validateGovernanceTree(diskTree(root)); } catch (error) {
    if (error.code !== "governance-read-failed") throw error;
    return { errors: [{ code: error.code, message: error.message }] };
  }
}

function describe({ code, message, source, path: file }) {
  if (message) return `${code}: ${message}`;
  return `${source.document}${source.field ? ` ${source.field}` : ""}: ${code}${file === undefined ? "" : ` (${file})`}`;
}

// Folder names and YAML keys can contain line breaks, which could add misleading lines to a CI log.
function oneLine(text) { return text.replace(/[\u0000-\u001f]/g, (character) => JSON.stringify(character).slice(1, -1)); }

// Both warnings need the list of files in Git. Without it, only the manifest itself is checked.
function findWarnings(root, governance) {
  const repository = resolveRepository(root);
  if (!repository.ok) return [];
  const files = listFiles(repository.path);
  const folder = repository.prefix ? `${repository.prefix}/` : "";

  const nested = files
    .filter((file) => file.startsWith(folder) && file.endsWith(`/${MANIFEST}`) && file !== `${folder}${MANIFEST}`)
    .map((file) => file.slice(folder.length, -`/${MANIFEST}`.length))
    .filter((name) => hasManifest(path.join(root, name)));

  const warnings = governance ? misplacedPatterns(files, repository.prefix, governance, "") : [];
  for (const name of nested) {
    warnings.push(`${name}/${MANIFEST} is not read by \`pakemin check\` from this folder; \`pakemin check ${name}\` reads it`);
    const { governance: own } = readManifest(path.join(root, name));
    if (own) warnings.push(...misplacedPatterns(files, `${folder}${name}`, own, `${name}/`));
  }
  return warnings;
}

// Patterns start at the Git root. In a manifest inside a folder, `src/**` is probably wrong when only `<folder>/src/**` matches.
function misplacedPatterns(files, folder, governance, prefix) {
  if (!folder) return [];
  const matches = (pattern) => files.some((file) => matchesGovernancePattern(pattern, file));
  const used = new Map([...governance.scopes, ...governance.rules].flatMap(({ definition, source }) => patternsOf(definition).map((pattern) => [`${source.document}\0${pattern}`, { document: source.document, pattern }])));
  return [...used.values()]
    .filter(({ pattern }) => matches(`${folder}/${pattern}`) && !matches(pattern))
    .map(({ document, pattern }) => `${prefix}${document}: "${pattern}" matches no file, but "${folder}/${pattern}" does; patterns start at the Git root`);
}

function patternsOf({ paths = [], when, require: required }) {
  return [...paths, ...(when?.changedPaths.include ?? []), ...(required?.changedPaths.include ?? [])];
}

// Tracked files, and untracked files that Git does not ignore, relative to the Git root.
function listFiles(repository) {
  const result = git(repository, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  return result.ok ? [...new Set(result.stdout.split("\0").filter(Boolean))].sort(compare) : [];
}

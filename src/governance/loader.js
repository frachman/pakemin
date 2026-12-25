import { compare, diagnostic, sortDiagnostics } from "./diagnostics.js";
import { validateIncludePath } from "./paths.js";
import { diskTree } from "./source-tree.js";
import { parseYaml, pointer } from "./yaml.js";

const ENTRY_DOCUMENT = ".ai/pakemin.yaml";

export function loadGovernanceSources(root) {
  return loadSourcesFrom(diskTree(root));
}

export function loadSourcesFrom(tree) {
  const root = resolveGovernanceRoot(tree);
  if (!root.ok) return failure([diagnostic(root.code, ENTRY_DOCUMENT)]);

  const manifest = resolveFile(tree, root.path, "pakemin.yaml", { missing: "missing-manifest", outside: "manifest-outside-ai", notFile: "manifest-not-file", cycle: "manifest-not-file" });
  if (!manifest.ok) return failure([diagnostic(manifest.code, ENTRY_DOCUMENT)]);
  const readManifest = readSource(tree, manifest.path, "manifest");
  if (readManifest.errors) return failure(readManifest.errors);

  const sources = [readManifest.source];
  const seen = new Set([manifest.path]);
  const includes = readManifest.source.value.includes;
  if (includes !== undefined && !Array.isArray(includes)) return failure([diagnostic("invalid-include-path", ENTRY_DOCUMENT, "/includes")]);
  for (const [index, include] of (includes || []).entries()) {
    const field = pointer("/includes", index);
    if (!validateIncludePath(include)) return failure([diagnostic("invalid-include-path", ENTRY_DOCUMENT, field)]);
    const loaded = resolveFile(tree, root.path, include, { missing: "missing-include", outside: "include-outside-ai", notFile: "include-not-file", cycle: "include-cycle" });
    if (!loaded.ok) return failure([diagnostic(loaded.code, ENTRY_DOCUMENT, field)]);
    if (seen.has(loaded.path)) return failure([diagnostic("duplicate-include", ENTRY_DOCUMENT, field)]);
    seen.add(loaded.path);
    const fragment = readSource(tree, loaded.path, "fragment");
    if (fragment.errors) return failure(fragment.errors);
    sources.push(fragment.source);
  }
  return { ok: true, sources: sources.sort((left, right) => compare(left.document, right.document)) };
}

function resolveGovernanceRoot(tree) {
  const { status, path } = tree.resolve(".ai");
  if (status === "directory") return { ok: true, path };
  // A broken .ai symlink exists but is unusable; only an absent entry means there is no manifest.
  return { ok: false, code: status === "missing" && !tree.used.has(".ai") ? "missing-manifest" : "invalid-governance-root" };
}

function resolveFile(tree, directory, file, codes) {
  const { status, path } = tree.resolve(directory ? `${directory}/${file}` : file);
  if (status === "missing" || status === "cycle" || status === "outside") return { ok: false, code: codes[status] };
  if (directory && path !== directory && !path.startsWith(`${directory}/`)) return { ok: false, code: codes.outside };
  return status === "file" ? { ok: true, path } : { ok: false, code: codes.notFile };
}

function readSource(tree, document, kind) {
  const parsed = parseYaml(tree.read(document), document);
  return parsed.errors ? parsed : { source: { document, kind, value: parsed.value } };
}

function failure(errors) { return { ok: false, errors: sortDiagnostics(errors) }; }

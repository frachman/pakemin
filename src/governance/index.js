import { loadGovernanceSources, loadSourcesFrom } from "./loader.js";
import { resolveGovernancePaths } from "./resolver.js";
import { validateGovernance } from "./schema.js";

export { resolveGovernancePaths } from "./resolver.js";
export { commitTree, diskTree } from "./source-tree.js";

export function loadGovernance(root) { return validated(loadGovernanceSources(root)); }

export function loadGovernanceFrom(tree) { return validated(loadSourcesFrom(tree)); }

// Everything that can stop `check` before it evaluates a change. `check` and `validate` both use this, so they accept the same files.
export function validateGovernanceTree(tree) {
  const loaded = loadGovernanceFrom(tree);
  if (!loaded.ok) return { errors: loaded.errors };
  // An exception outside its scope passes loading but stops every later check, so reject it before it reaches a baseline.
  const resolved = resolveGovernancePaths(loaded.governance, []);
  return { governance: loaded.governance, errors: resolved.ok ? [] : resolved.errors };
}

function validated(loaded) { return loaded.ok ? validateGovernance(loaded.sources) : loaded; }

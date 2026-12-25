import { loadGovernanceSources, loadSourcesFrom } from "./loader.js";
import { validateGovernance } from "./schema.js";

export { resolveGovernancePaths } from "./resolver.js";
export { commitTree, diskTree } from "./source-tree.js";

export function loadGovernance(root) { return validated(loadGovernanceSources(root)); }

export function loadGovernanceFrom(tree) { return validated(loadSourcesFrom(tree)); }

function validated(loaded) { return loaded.ok ? validateGovernance(loaded.sources) : loaded; }

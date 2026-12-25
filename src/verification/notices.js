import { git, GIT_OUTPUT_LIMIT, limitMessage } from "../git.js";
import { compare } from "../governance/diagnostics.js";
import { runtimeError } from "./changes.js";

// Notices are ordered by code and never affect the outcome.
export function collectNotices(repository, comparison, changes, governancePaths) {
  const notices = [];
  const touched = new Set(changes.flatMap((change) => change.kind === "renamed" ? [change.oldPath, change.newPath] : [change.path]));
  const changed = [...governancePaths].filter((file) => touched.has(file)).sort(compare);
  if (changed.length) notices.push({ code: "governance-changed", paths: changed });

  if (comparison.target === "working-tree") {
    const untracked = listUntracked(repository);
    if (!untracked.ok) return untracked;
    if (untracked.paths.length) notices.push({ code: "untracked-files-ignored", paths: untracked.paths });
  }
  return { ok: true, notices };
}

export function listUntracked(repository, limit = GIT_OUTPUT_LIMIT) {
  const result = git(repository.path, ["ls-files", "--others", "--exclude-standard", "-z"], { encoding: "buffer", limit });
  if (result.limitExceeded) return { ok: false, errors: [runtimeError("change-collection-failed", limitMessage("git ls-files", limit))] };
  if (!result.ok) return { ok: false, errors: [runtimeError("change-collection-failed", "git ls-files failed for untracked files")] };

  const paths = [];
  for (let start = 0; start < result.stdout.length;) {
    const end = result.stdout.indexOf(0, start);
    paths.push(displayPath(result.stdout.subarray(start, end)));
    start = end + 1;
  }
  return { ok: true, paths: paths.sort(compare) };
}

// Decoding invalid UTF-8 would turn different names into the same string, so those names use a quoted form with octal escapes.
export function displayPath(bytes) {
  // Git ends an untracked nested repository with a slash.
  const name = bytes.at(-1) === 0x2f ? bytes.subarray(0, -1) : bytes;
  if (isUtf8(name) && name[0] !== 0x22) return name.toString("utf8");

  let text = "";
  for (let index = 0; index < name.length;) {
    const length = characterLength(name, index);
    if (length === 0) {
      text += `\\${name[index].toString(8).padStart(3, "0")}`;
      index += 1;
      continue;
    }
    const character = name.subarray(index, index + length).toString("utf8");
    text += character === "\\" || character === '"' ? `\\${character}` : character;
    index += length;
  }
  return `"${text}"`;
}

function isUtf8(bytes) {
  try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); return true; } catch { return false; }
}

function characterLength(bytes, start) {
  for (let length = 1; length <= 4 && start + length <= bytes.length; length += 1) if (isUtf8(bytes.subarray(start, start + length))) return length;
  return 0;
}

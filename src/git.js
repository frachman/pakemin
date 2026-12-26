import { spawnSync } from "node:child_process";
import os from "node:os";

const MEBIBYTE = 1024 * 1024;
export const GIT_OUTPUT_LIMIT = 64 * MEBIBYTE;

// The repository's own configuration can name programs that Git runs while it only reads: a file system monitor and hooks. Git 2.54 and later also reads hooks from the configuration, and disables an event with its own setting; older versions ignore it.
// Nothing here needs them. An empty value also works in Git before 2.36, which would run a program called "false".
// Filters stay on, because Git needs them to compare files, for example with Git LFS.
const NO_PROGRAMS = ["-c", "core.fsmonitor=", "-c", `core.hooksPath=${os.devNull}`, "-c", "hook.post-index-change.enabled=false"];

// Replacement objects and grafts are local repository state that can change what a commit ID means, so every command ignores them.
export function git(cwd, args, { encoding = "utf8", limit = GIT_OUTPUT_LIMIT, env = {} } = {}) {
  const result = spawnSync("git", ["--no-replace-objects", ...NO_PROGRAMS, ...args], {
    cwd,
    encoding,
    maxBuffer: limit,
    env: { ...process.env, GIT_GRAFT_FILE: os.devNull, ...env }
  });
  return {
    ok: result.status === 0,
    status: result.status,
    stdout: result.stdout ?? "",
    limitExceeded: result.error?.code === "ENOBUFS",
    unavailable: result.error?.code === "ENOENT"
  };
}

export function limitMessage(command, limit = GIT_OUTPUT_LIMIT) {
  return `${command} output exceeded the limit of ${limit / MEBIBYTE} MiB; no partial result is reported`;
}

import { spawnSync } from "node:child_process";
import os from "node:os";

const MEBIBYTE = 1024 * 1024;
export const GIT_OUTPUT_LIMIT = 64 * MEBIBYTE;

// Replacement objects and grafts are local repository state that can change what a commit ID means, so every command ignores them.
export function git(cwd, args, { encoding = "utf8", limit = GIT_OUTPUT_LIMIT, env = {} } = {}) {
  const result = spawnSync("git", ["--no-replace-objects", ...args], {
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

import fs from "node:fs";

import {
  adaptersGenerateCommand,
  adaptersListCommand,
  checkCommand,
  doctorCommand,
  initCommand,
  validateCommand
} from "./commands.js";
import { write } from "./output.js";

export { validateProject } from "./validation.js";

const packageJson = JSON.parse(
  fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")
);

export async function runCli(args, io) {
  const command = args[0];

  if (!command || command === "help" || command === "--help" || command === "-h") {
    write(io.stdout, helpText());
    return 0;
  }

  if (command === "--version" || command === "-v") {
    write(io.stdout, `${packageJson.version}\n`);
    return 0;
  }

  if (args.slice(1).includes("--help") || args.slice(1).includes("-h")) {
    write(io.stdout, helpText());
    return 0;
  }

  try {
    if (command === "init") {
      return initCommand(args.slice(1), io);
    }

    if (command === "validate") {
      return validateCommand(args.slice(1), io);
    }

    if (command === "check") {
      return checkCommand(args.slice(1), io);
    }

    if (command === "adapters") {
      if (args[1] === "generate") {
        return adaptersGenerateCommand(args.slice(2), io);
      }

      if (args[1] === "list") {
        return adaptersListCommand(args.slice(2), io);
      }
    }

    if (command === "doctor") {
      return doctorCommand(args.slice(1), io);
    }
  } catch (error) {
    write(io.stderr, `Error: ${error.message}\n`);
    return 1;
  }

  write(io.stderr, `Unknown command: ${args.join(" ")}\n\n${helpText()}`);
  return 1;
}

function helpText() {
  return `Pakemin

Open-source AI engineering governance for coding agents.

Usage:
  pakemin init [path] [--force] [--dry-run] [--preset=<id>[,<id>...]]
  pakemin validate [path] [--links-only] [--adapters]
  pakemin check [path] --baseline=<revision> (--target=<revision> | --working-tree)
  pakemin adapters list [path]
  pakemin adapters generate [path] [--force] [--dry-run] [--only=agents,claude]
  pakemin doctor [path]
  pakemin --version

Commands:
  init                 Create a minimal .ai portable core.
  validate             Validate local Pakemin structure, rules, and Markdown links.
  check                Check Git changes against the rules in the baseline commit.
  adapters list        List primary and optional compatibility adapters.
  adapters generate    Generate the default adapter profile or selected adapters.
  doctor               Print local environment and project checks.
`;
}

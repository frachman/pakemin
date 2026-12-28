import fs from "node:fs";
import path from "node:path";

import { ADAPTERS, CORE_CATEGORIES } from "./catalog.js";
import { defaultAdapters } from "./adapters.js";
import { exists, listMarkdownFiles, relative } from "./fs-utils.js";
import { validateManifest } from "./manifest-validation.js";
import { isExternalLink, markdownLinks } from "./markdown.js";
import { STARTER_DOCUMENTS } from "./starter-documents.js";

const PROJECT_CONTEXT_FILE = ".ai/context/project.md";

export function validateProject(root, options = {}) {
  const requireCore = options.requireCore !== false;
  const requireAdapters = options.requireAdapters === true;
  const errors = [];
  const warnings = [];
  const notes = [];
  const coreReadme = path.join(root, ".ai/README.md");

  if (requireCore) {
    if (!exists(coreReadme)) {
      errors.push(".ai/README.md is missing");
    }

    for (const category of CORE_CATEGORIES) {
      const readme = path.join(root, ".ai", category, "README.md");
      if (!exists(readme)) {
        errors.push(`.ai/${category}/README.md is missing`);
        continue;
      }

      requireHeadings(root, readme, [`# ${titleCase(category)}`, "## Documents"], errors);
    }

    for (const entry of STARTER_DOCUMENTS) {
      const starterFile = path.join(root, entry.file);
      if (!exists(starterFile)) {
        errors.push(`${entry.file} is missing`);
        continue;
      }

      requireHeadings(root, starterFile, ["# "], errors);

      if (entry.file === PROJECT_CONTEXT_FILE && isUneditedStarter(starterFile, entry.content)) {
        warnings.push(
          `${entry.file} still contains only the starter template; describe your project in it so agents have real context`
        );
      }
    }

    if (exists(coreReadme)) {
      requireHeadings(root, coreReadme, ["# Portable Core", "## Categories"], errors);
    }

    const manifest = validateManifest(root);
    errors.push(...manifest.errors);
    warnings.push(...manifest.warnings);
    notes.push(manifest.note);
  }

  if (requireAdapters) {
    for (const adapter of ADAPTERS) {
      const adapterFile = path.join(root, adapter.file);
      if (!exists(adapterFile) && defaultAdapters().includes(adapter)) {
        errors.push(`${adapter.file} is missing`);
        continue;
      }

      if (!exists(adapterFile)) {
        continue;
      }

      const text = readText(adapterFile);
      if (!text.includes(".ai/README.md")) {
        errors.push(`${adapter.file} does not point to .ai/README.md`);
      }
    }
  }

  const markdownFiles = listMarkdownFiles(root);
  for (const file of markdownFiles) {
    const links = markdownLinks(readText(file));
    for (const href of links) {
      const target = href.split(/[?#]/, 1)[0];
      if (!target || isExternalLink(target)) {
        continue;
      }

      const resolved = path.resolve(path.dirname(file), target);
      if (!exists(resolved)) {
        errors.push(`${relative(root, file)} links to missing target ${href}`);
      }
    }
  }

  if (markdownFiles.length === 0) {
    warnings.push("no Markdown files found");
  }

  validateAdrFilenames(root, errors);

  return { errors, warnings, notes };
}

// A symlink can lead to a device such as /dev/zero, which never ends.
function readText(file) {
  if (!fs.statSync(file).isFile()) throw new Error(`cannot read ${file}: not a regular file`);
  return fs.readFileSync(file, "utf8");
}

function isUneditedStarter(file, template) {
  return starterBody(readText(file)) === starterBody(template);
}

// Metadata values, blank lines, and line endings do not add project context.
function starterBody(text) {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^(?:Status|Owner|Updated):/.test(line))
    .join("\n");
}

function requireHeadings(root, file, headings, errors) {
  const text = readText(file);
  for (const heading of headings) {
    if (!text.includes(heading)) {
      errors.push(`${relative(root, file)} is missing heading ${heading}`);
    }
  }
}

function validateAdrFilenames(root, errors) {
  const adrDir = path.join(root, "docs/adr");
  if (!exists(adrDir)) {
    return;
  }

  for (const entry of fs.readdirSync(adrDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md") || entry.name === "README.md") {
      continue;
    }

    if (!/^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(entry.name)) {
      errors.push(
        `docs/adr/${entry.name} should follow the Pakemin ADR filename convention: 0001-kebab-case.md`
      );
    }
  }
}

function titleCase(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

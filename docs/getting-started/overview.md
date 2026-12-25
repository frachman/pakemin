# Overview

## Purpose

Pakemin is an open-source AI Engineering Governance Framework for helping software projects work with coding agents without duplicating project knowledge across vendor-specific instruction files.

The central principle is that project knowledge belongs to the project, not to the AI vendor.

## Background

Different AI coding agents expect different files and conventions. A team may maintain `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, Cursor rules, GitHub Copilot instructions, and other configuration files for the same repository.

When each file contains full instructions, the project gradually accumulates conflicting copies of the same context. Pakemin proposes a portable core as the canonical source of truth, with thin vendor adapters that refer to or translate that core.

## Current Status

Pakemin provides `.ai` scaffolding, adapter generation, local validation, language presets, and repository-level governance checks. `pakemin check` evaluates path-based rules from `.ai/pakemin.yaml`; it does not read `.ai/rules/*.md` or enforce task authority. See the [README Quick Start](../../README.md#quick-start) for the command flow and the [CLI reference](../reference/cli.md) for exact behavior and limits.

## Basic Model

```mermaid
flowchart TD
  A[Project-owned governance] --> B[Portable core]
  B --> C[Vendor adapter]
  C --> D[AI coding agent]
  D --> E[Development tools]
```

## Governance checks

`pakemin check` loads rules from the committed baseline. Commit rule changes before they take effect; stricter rules govern subsequent changes. The first pull request adding a manifest exits `3` and needs maintainer review and merge before the required check is enabled. CI must take its baseline from the platform merge commit, verify the pull request head, and require up-to-date branches and human review. A local merge-base suggestion is diagnostic only. Notices do not change outcomes. The CI guide will receive the final workflow and verified sample output from Nexus.

For migration details, see `Moving from Contract v0` in the Verification Contract v1 documentation.

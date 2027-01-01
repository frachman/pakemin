# Requirement Template

Status: Example
Owner: Farandy Rachman
Updated: 2027-01-01

## Problem

Describe the user or system problem.

## Desired Behavior

Describe the expected behavior after the change.

## Acceptance Criteria

Write each criterion as one line with a stable ID: `REQ-01`, `REQ-02`, and so on. An ID is unique within this document and is never reused, even after its criterion is removed.

- REQ-01: A tenant cannot read another tenant's records through the API.
- REQ-02: The behavior is observable in the staging environment.

## Evidence

Record one row per criterion. Evidence is a command or a link, not prose.

| ID | Evidence (command or link) | Result | Status |
| --- | --- | --- | --- |
| REQ-01 | `npm test -- tenant-isolation` | 12 passed, 0 failed | PASS |
| REQ-02 | `curl -fsS https://staging.example.com/health` | not run yet | OPEN (owner: a.person, due 2027-01-15) |

REQ-02 shows an OPEN row; the command and result are examples, not evidence.

Status is one of PASS, FAIL, or OPEN.

## Closing Rule

A requirement may be closed only when all of these hold:

- No row is FAIL.
- No row is OPEN unless it is moved to another task that names an owner and a date. A requirement with an OPEN row cannot be closed.
- No row says deferred, TBD, or pending without an owner and a date. The list of markers is not exhaustive: postponed, later, skipped, or not run count too.
- Every PASS row has evidence in the same row.

## Checking

Pakemin does not check this convention. `pakemin check` compares changed paths only ([Verification Contract v1](../../../../docs/architecture/verification-contract-v1.md)); it does not read IDs, tables, or statuses. The convention is for authors and reviewers.

To require that a verification document changes whenever a requirement document changes, use a `changed-path-requires-changed-path` rule. It proves only that a file changed, not what it says.

## Out of Scope

List related work that should not be included.

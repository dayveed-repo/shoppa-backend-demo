# NN. Feature name

Status: draft | approved | done
Branch: feature/<short-kebab-name>
Date: YYYY-MM-DD

## Goal

One or two sentences: what the user can do after this, and why.

## Context

What exists today that this builds on (files, earlier plans by file name), and the docs or skills read.

## Decisions

Answers the user gave, then defaults picked (marked "default").

## Scope

- In:
- Out (for later):

## API and data

Routes (method, path, auth, request, response, errors), schema or table changes, migrations (written, not applied unless approved). Note any change the mobile app must pick up.

## Steps

Each step is one commit. Stop after each and wait for the user to commit.

1. Step. Files: ... Tests: ... Commit: `feat(scope): ...`
2. ...

## Tests

- Unit: rules covered and the spec files.
- End-to-end: only if this is an agreed critical flow; name the scenarios.

## Verification

Commands to run and what each should show (`npm run lint`, `npm run test`, `npm run test:e2e`, `npm run build`, manual requests).

## Result

Filled in at close-out: what shipped, what differed from the plan, what is left.

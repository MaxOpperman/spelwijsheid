---
name: update-specs
description: Validate the Spelwijsheid specifications in specs/ against the code and correct their status, or write a new specification. Use when the user asks to check, update, finish, reorder, remove, or create spec files, and after a change that implements a requirement (FR-xxx).
---

# Update the specifications

`specs/README.md` has the status values and the index. Each `specs/NNN-name/spec.md` has the details.

## Validate

1. Run `git fetch` and work from `origin/main`. Run `gh pr list` and note open pull requests that implement a requirement. Work in an open pull request is not complete.
2. Examine each `FR-xxx` and each acceptance criterion separately. Find the code **and** a test that proves it. Do not use the status text, a commit title, or a pull request description as proof.
3. Run the related tests. If a criterion needs a measurement, measure it.
4. Record the result:
   - All criteria proven: **Complete**.
   - Some criteria open: **Partially complete**. List the open `FR` numbers.
   - No implementation: **Draft**, or **Approved** if all open questions have answers.
5. Update the `## Status` line with the current date, **and** the index in `specs/README.md`. The two must agree. Correct "Recommended Order" if an item is complete.

If the code differs from the specification, report it. Do not change a requirement to fit the code without the approval of the user.

## Write a new specification

Use the next number and the sections of a current file: Status, Context (with Evidence), User Scenarios, Requirements, Open Questions, Non-Goals, Acceptance Criteria.

- Evidence is a result that you saw in this code, with the date. It is not an assumption.
- Each requirement is one testable sentence with "must".
- Write a decision that only the user can make as `[NEEDS CLARIFICATION: …]` with a recommendation.

## Implement from a specification

Use one pull request for each logical part. Update the status in the same pull request as the code. If you renumber or remove a specification, search for its old number: `grep -rnE "spec(s/| )?0NN|0NN-" --exclude-dir=node_modules .`

Use ASD-STE100 style. Run `pnpm exec prettier --check specs` before you commit.

# Specifications

This folder contains one specification for each feature or improvement. Each specification contains the context, scenarios, requirements, and acceptance criteria.

## Status Values

- **Draft**: The specification is ready for review. Implementation has not started.
- **Approved**: The open questions have answers. Planning can start.
- **Partially complete**: Some acceptance criteria are not met. The specification lists the open work.
- **Complete**: A validation showed that all acceptance criteria are met.

## Index

| Specification                                                            | Type                 | Priority | Status             |
| ------------------------------------------------------------------------ | -------------------- | -------- | ------------------ |
| [001 Global UI components](001-global-components/spec.md)                | Refactor             | P3       | Partially complete |
| [002 Global styling](002-global-styling/spec.md)                         | Refactor             | P2       | Complete           |
| [003 Generic components](003-generic-components/spec.md)                 | Refactor             | P3       | Complete           |
| [004 Privacy and data lifecycle](004-privacy-data-lifecycle/spec.md)     | Security             | P1       | Complete           |
| [005 Request hardening](005-request-hardening/spec.md)                   | Security             | P1       | Complete           |
| [006 Delivery and supply chain](006-delivery-supply-chain/spec.md)       | Security             | P1 / P2  | Partially complete |
| [007 Game state integrity](007-game-state-integrity/spec.md)             | Refactor and defects | P1 / P2  | Complete           |
| [008 Server structure and tests](008-server-structure-and-tests/spec.md) | Refactor             | P2       | Partially complete |
| [009 Word list delivery](009-word-list-delivery/spec.md)                 | Refactor             | P2       | Complete           |

## Recommended Order

1. 006, FR-001 to FR-004: Correct the Docker ignore file, vulnerable packages, and runner access.
2. 007, FR-001 and FR-002: Correct the Wordle statistics and guess limit.
3. 008, FR-002 and FR-012: Measure coverage and make the e2e suite stable.
4. 004 and 005: Correct the privacy and request defects.
5. The remaining work in 006 and 007, then 008 and 009.
6. The open work in 002, then 001 and 003.

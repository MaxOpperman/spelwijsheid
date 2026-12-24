# Generic UI Components

## Status

Complete. Validated: 2026-12-24. FR-015 to FR-020 are withdrawn. See "Adoption Decisions" and "Validation".

## Context

The repository contains shared `Button`, `LoadingState`, `Panel`, `Modal`, `ProgressBar`, and `StatsPanel` components. Several routes still implement their own loading indicators, action buttons, word-length selectors, and form inputs. These implementations repeat visual states and responsive rules while using different class names, dimensions, and theme values.

The goal is to provide small generic components for repeated controls and feedback states. The components must centralize shared interaction and styling without moving game rules, labels, or route-specific layout into `src/lib/components/`.

## User Scenarios

### Scenario 1: See a loading state

As a player, I see the same accessible loading treatment while a game, clue set, or word list is being prepared.

### Scenario 2: Use a common action

As a player, primary, secondary, reset, pause, and resume actions have consistent dimensions, focus behavior, disabled states, and theme support.

### Scenario 3: Choose a word length

As a player, I can select a word length through the same keyboard-accessible segmented control in Wordle, Impossible Wordle, and the solver.

### Scenario 4: Enter a value

As a player, text inputs have consistent surface, border, focus, disabled, placeholder, and responsive behavior across games and solvers.

### Scenario 5: Add a route

As a developer, I can use generic components with caller-provided labels and event handlers instead of copying control CSS into a route.

## Requirements

- **FR-001**: Provide a reusable `LoadingState` component with a required accessible label and optional detail text. It must support a default and compact presentation without duplicating spinner behavior.
- **FR-002**: Provide a reusable `Button` component with primary, secondary, and ghost variants. It must support `button`, `submit`, and `reset` types, disabled state, accessible naming, and caller-provided content.
- **FR-003**: Extend or replace the current `Button` contract only when the resulting API preserves existing callers or provides an explicit migration path. Do not move game actions or persistence logic into the component.
- **FR-004**: Provide a reusable `SegmentedControl` component for a finite set of labelled options. It must expose the selected value, support keyboard operation, use appropriate button semantics, and provide an accessible group label.
- **FR-005**: Migrate the repeated word-length selectors in Wordle, Impossible Wordle, and the Wordle solver to `SegmentedControl` without changing form actions or route behavior.
- **FR-006**: Provide a reusable `Input` component for text-like form controls. It must support label or accessible name, placeholder, value binding, disabled state, error state, and caller-provided input attributes.
- **FR-007**: Migrate repeated text input styling in Spelwijze, Pinpoint, and the Wordle solver to `Input` where the control contracts are compatible. Keep game-specific keyboard handling and validation in the route or owning component.
- **FR-008**: Generic components must consume semantic global tokens for colors, spacing, radii, shadows, focus, control heights, and motion. They must not contain route-specific colors or copy.
- **FR-009**: Generic components must provide consistent hover, active, disabled, focus-visible, loading, success, warning, and error states where the component supports those states.
- **FR-010**: Generic components must preserve reduced-motion behavior and must not create layout shifts when labels, loading indicators, or selected values change.
- **FR-011**: Generic components must support the existing responsive breakpoint and must not cause horizontal overflow at narrow viewports.
- **FR-012**: All generic controls must retain semantic HTML, accessible names, keyboard operation, visible focus indicators, and appropriate ARIA state. ARIA must not replace native semantics when native elements are sufficient.
- **FR-013**: Components must use i18n labels supplied by callers or existing shared keys. They must not hard-code game-specific text.
- **FR-014**: Existing `Panel`, `Modal`, `ProgressBar`, and `StatsPanel` components remain separate primitives. This specification must not merge unrelated component responsibilities.
- **FR-015**: Withdrawn on 2026-12-24. The `DisclosureMenu` component had no consumer. See "Adoption Decisions".
- **FR-016**: Withdrawn on 2026-12-24. The `DocumentationPage` component had no consumer. See "Adoption Decisions".
- **FR-017**: Withdrawn on 2026-12-24. The `DefinitionList` component had no consumer. See "Adoption Decisions".
- **FR-018**: Withdrawn on 2026-12-24. The `ResultList` component had no consumer. See "Adoption Decisions".
- **FR-019**: Withdrawn on 2026-12-24. The `InlineFormRow` component had no consumer. See "Adoption Decisions".
- **FR-020**: Withdrawn on 2026-12-24. The `Callout` component had no consumer. See "Adoption Decisions".
- **FR-021**: New generic components must be introduced incrementally. A candidate must have at least two compatible consumers or a documented reuse case before migration.

## Component Contracts

### `LoadingState`

- Required prop: `label: string`
- Optional props: `detail?: string`, `compact?: boolean`
- Output: a status region with an accessible label and a decorative spinner
- Ownership: loading presentation only; the caller owns loading state and data fetching

### `Button`

- Content: caller-provided children or snippet
- Props: `variant`, `size` (`medium` or `small`), `type`, `disabled`, and accessible naming attributes
- Output: a native `button` element with stable control dimensions
- Ownership: visual and interaction states only; the caller owns the action

### `SegmentedControl`

- Required props: `options`, `value`, and `label`
- Required behavior: emit or bind the selected option and expose the selected state
- Output: labelled group containing native buttons
- Ownership: selection presentation and keyboard interaction; the caller owns form submission and domain meaning

### `Input`

- Required prop: an accessible label or explicit accessible name
- Optional props: `value`, `placeholder`, `disabled`, `error`, `type`, and native input attributes
- Output: labelled native input with shared states
- Ownership: input presentation and binding; the caller owns parsing, validation, and submission

## Migration Targets

1. Adopt `LoadingState` in the WelcomeScreen, Pinpoint, Queens, Wordle, and Impossible Wordle loading paths.
2. Migrate route-local primary, secondary, reset, pause, resume, and new-game buttons to `Button` where their visual contract matches.
3. Replace duplicated word-length selector styles in Wordle, Impossible Wordle, and the Wordle solver with `SegmentedControl`.
4. Migrate compatible text inputs in GameView, Pinpoint, and the Wordle solver to `Input`.
5. Keep board cells, keyboard keys, clue bands, solver-specific fields, and game-specific actions local when their behavior or visual identity is not generic.
6. Remove duplicate declarations only after the consuming route uses the generic component and its behavior is covered by tests.

## Non-Goals

- Do not change game rules, route actions, persistence, analytics, translations, or server behavior.
- Do not force game boards, virtual keyboards, clue bands, or solver-specific controls into generic components.
- Do not introduce a CSS framework or replace Svelte component styles without a migration need.
- Do not hide route-specific validation or keyboard behavior inside generic components.
- Do not change the visual identity of a game beyond the shared states required for consistency.

## Adoption Decisions

### Removed components

Decision (2026-12-24): the recommendation to remove a component that no planned change uses is adopted. No specification from 004 to 009 uses these components. The maintainer confirms this decision in the pull request review. If a later change has two compatible consumers, add the component again (FR-021).

| Component           | Reason                                                                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `DisclosureMenu`    | The header and the language selector coordinate route state, locale state, focus, and navigation in one boundary. They keep their local menus. |
| `DocumentationPage` | The examples, board illustrations, and markup of the how-to-play pages differ for each game.                                                   |
| `DefinitionList`    | Only the account page shows labelled rows.                                                                                                     |
| `ResultList`        | Pangram styles, checkboxes, and pagination differ for each word list.                                                                          |
| `InlineFormRow`     | Pinpoint puts the input, counter, and button in one border and needs the input element. Spelwijze has no form element.                         |
| `Callout`           | No two routes have the same notice.                                                                                                            |
| `EmptyState`        | The empty texts are one paragraph and need no component.                                                                                       |

### Buttons

These buttons use `Button`: the two choices in `ConsentBanner`, "Add" and "Play again" in `GameView`, "Clear" and "Undo" in Queens, and "Reset" and "Show more" in the Wordle solver.

These buttons stay local:

| Button                                                       | Reason                                                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Board cells and keyboard keys                                | Their state and appearance belong to the game.                                      |
| Restart in both Wordle routes                                | It is also the Enter key: the key handler finds it with `data-key`.                 |
| Pause, resume, new game, and the welcome screen in Spelwijze | They use the accent and gray colors of the game, which are not variants.            |
| New game in Queens, and start in Pinpoint                    | They are large calls to action with their own dimensions.                           |
| Guess, new game, and pause in Pinpoint                       | They are text buttons in or below the bordered guess field.                         |
| Letter tags in the Wordle solver                             | They are removable tags with the warning color.                                     |
| Sort buttons in the Spelwijze solver                         | They are a joined selector, not an action. `SegmentedControl` is a later candidate. |
| Header, theme, and language controls                         | They are parts of the application shell.                                            |

### Inputs

The word input in `GameView` and the absent letters in the Wordle solver use `Input`. These inputs stay local:

- The letter cells in the two solvers accept one letter or a digraph, change their maximum length, and move the focus to adjacent cells.
- The Pinpoint input has no border of its own, and the route needs the element to restore the focus after a submission.
- Checkboxes and hidden fields are not text inputs.

### Visual differences

Screenshots of 14 page states before and after the migration, in both themes and at 1280 px and 320 px, showed these differences. All other compared pages, and the consent banner, are identical.

- Wordle solver: "Reset", "Show more", and the absent letters field have the shared radius, border, and padding. They are 6 px to 12 px lower than before.
- Queens: "Clear" has bold text and the shared radius. "Undo" has a 1 px border. At 320 px, both buttons are 4 px higher.
- Spelwijze: the text of "Add" and "Play again" uses `--color-on-primary`, which is darker in the dark theme. The disabled state has the shared opacity.
- The hover effect of all migrated buttons is the shared effect.

## Acceptance Criteria

- Each generic component has one documented prop or snippet contract and one owner under `src/lib/components/`.
- `LoadingState` is used by all compatible repeated loading paths, with an explicit rationale for any remaining local loading UI.
- `SegmentedControl` replaces the repeated word-length selector implementation without changing form submission behavior.
- Compatible action buttons and text inputs use the shared components without moving route-specific logic into them.
- Repeated header and language disclosure behavior, documentation shells, definition lists, result lists, inline form rows, callouts, and empty states have a written rationale for remaining local.
- Shared components pass light-theme, dark-theme, narrow-viewport, reduced-motion, keyboard, and focus-visible checks.
- Component tests cover normal, disabled, selected, empty, error, and state-transition paths that each component supports.
- Relevant route e2e tests continue to pass, including navigation, game start, word-length selection, input submission, and loading behavior.
- `pnpm check`, `pnpm check:style`, and the relevant unit and e2e test suites pass.
- No generic component contains game-specific copy, route-specific colors, or game business logic.

## Validation

Validated on 2026-12-24.

| Acceptance criterion                                | Result | Evidence                                                                                                                                                                                    |
| --------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Each component has one contract and one owner       | Met    | All components are in `src/lib/components/` and have typed props.                                                                                                                           |
| `LoadingState` has all compatible loading paths     | Met    | Queens, Wordle, Impossible Wordle, Pinpoint, `WelcomeScreen`, and `GameState` use it.                                                                                                       |
| `SegmentedControl` replaces the length selectors    | Met    | Wordle, Impossible Wordle, and the Wordle solver use it.                                                                                                                                    |
| Compatible buttons and inputs use shared components | Met    | "Adoption Decisions" lists the migrated controls and the reason for each local control.                                                                                                     |
| Other patterns have a rationale for remaining local | Met    | "Adoption Decisions" gives the reason for each removed component.                                                                                                                           |
| Theme, viewport, motion, and focus checks pass      | Met    | `test/global-styling.spec.ts` and `test-e2e/global-styling.spec.ts` pass. The screenshot comparison covered both themes and 320 px.                                                         |
| Component tests cover each supported state          | Met    | `test/components/` covers the normal, disabled, selected, empty, and error states, and the changes between them.                                                                            |
| Route e2e tests pass                                | Met    | `test-e2e/game-flow.spec.ts` covers game start, length selection, input submission, and loading. The full suite passes. Pinpoint submission is not covered, because it needs an AI service. |
| Type check, style check, and test suites pass       | Met    | `pnpm check`, `pnpm check:style`, all unit and component tests, and all e2e tests pass.                                                                                                     |
| Components contain no game copy or logic            | Met    | The components in this specification contain no game logic. `001-global-components` tracks the Spelwijze components.                                                                        |

### Open Work

- [x] **FR-002**: Migrate compatible route buttons to `Button`. Board cells and keyboard keys stay local.
- [x] **FR-007**: Migrate the compatible solver input to `Input`, and document why the others stay local.
- [x] **FR-021**: Use `Button`. Remove `Callout`, `DefinitionList`, `DisclosureMenu`, `DocumentationPage`, `EmptyState`, `InlineFormRow`, and `ResultList`.
- [x] Add component tests for the normal, disabled, selected, empty, and error states.
- [x] Add e2e tests for game start, length selection, and input submission.

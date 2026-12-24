# Global Styling System

## Status

Partially complete. Validated: 2026-12-24. All items in "Open Work" are complete. The older e2e tests are not stable, so the test criterion is only partially met. See "Validation".

## Context

Global tokens and base rules live in `src/app.css`, but many Svelte files repeat surface, border, button, metric, progress, modal, and responsive declarations. The application already has light and dark token sets, shared font variables, and a global layout. The styling system should centralize repeated visual decisions while allowing game-specific board and puzzle styling to remain local.

## User Scenarios

### Scenario 1: Use the application in either theme

As a visitor, I see readable text, clear controls, and sufficient contrast in light and dark mode on every route.

### Scenario 2: Move between games

As a player, common panels, buttons, inputs, dialogs, progress indicators, and loading states look and behave consistently.

### Scenario 3: Add a new page

As a developer, I can use documented global tokens and utility classes instead of copying color, spacing, radius, shadow, and responsive CSS.

### Scenario 4: Resize the viewport

As a mobile player, shared controls remain usable, text fits its container, and pages do not overflow horizontally.

## Requirements

- **FR-001**: Define semantic global tokens in `src/app.css` for color roles, typography, spacing, radii, borders, shadows, control heights, and z-index layers.
- **FR-002**: Keep light and dark values behind the same semantic token names. Components must consume tokens rather than raw theme colors.
- **FR-003**: Define shared primitives for page surfaces, bordered panels, buttons, inputs, stat metrics, progress bars, loading states, overlays, and focus indicators.
- **FR-004**: Preserve the existing `--color-*` variables during migration or provide a deliberate compatibility mapping so route components do not break.
- **FR-005**: Establish one documented spacing and radius scale. Repeated values such as panel padding, 8px control radii, and common gaps must use tokens or shared component styles.
- **FR-006**: Establish consistent interactive states for hover, active, disabled, focus-visible, loading, success, warning, and error.
- **FR-007**: Focus indicators must remain visible in both themes and must not depend on hover.
- **FR-008**: Global styles must respect reduced-motion preferences for transitions and animations. Theme transitions may remain enabled only when they do not interfere with interaction.
- **FR-009**: Shared responsive rules must cover the existing small-screen layouts, including navigation, stats grids, action rows, inputs, and dialogs.
- **FR-010**: New global styles must not leak game-specific selectors into unrelated routes. Use component classes, semantic utility classes, or scoped component styles with explicit global tokens.
- **FR-011**: Avoid layout shifts caused by loading text, dynamic metrics, button labels, or responsive state changes. Define stable dimensions where a control or board requires them.
- **FR-012**: Verify color contrast and readable text sizes for normal and dark themes before migration is considered complete.

## Initial Token Groups

- `--color-*`: background, surface, text, muted text, primary, accent, warning, error, and focus roles.
- `--space-*`: page padding, panel padding, control gap, section gap, and grid gap.
- `--radius-*`: control, panel, overlay, and round indicator radii.
- `--shadow-*`: panel, elevated menu, and modal shadows.
- `--font-*`: body, heading, mono, label, and numeric display roles.
- `--control-*`: minimum touch target, input height, icon size, and progress height.
- `--layer-*`: navigation, backdrop, modal, and consent banner stacking order.

## Migration Targets

1. Normalize the repeated stats panel structure in the Queens, Wordle, and Impossible Wordle routes.
2. Normalize repeated panel, button, input, progress, modal, and loading styles in `GameView.svelte`, `WelcomeScreen.svelte`, and `GameState.svelte`.
3. Align route-local Wordle and Impossible Wordle controls with the shared button, input, focus, and feedback states.
4. Keep board tiles, letter states, solver-specific controls, and Pinpoint clue presentation local unless the structure is independently repeated.
5. Remove duplicate declarations only after the consuming component has adopted the shared token or primitive.

## Non-Goals

- Do not redesign the games or change their visual identity without a separate feature specification. Only allow redesign if components are similar.
- Do not introduce a new CSS framework.
- Do not replace Svelte scoped styles where a style is genuinely local.
- Do not change content, translations, game logic, persistence, or analytics behavior.

## Acceptance Criteria

- Global tokens and their light/dark values are documented in or next to `src/app.css`.
- Repeated shared styles have one source of truth and route pages use it without raw theme colors.
- Existing dark-mode, global-style, and responsive e2e tests pass.
- `pnpm check` and the relevant test suites pass with no new accessibility or CSS diagnostics.
- Keyboard focus, reduced-motion behavior, contrast, and narrow viewport behavior are verified for shared controls.
- Game-specific styles remain scoped to the game that owns the behavior.

## Local Colors

These colors stay in the component that owns them. `test/global-styling.spec.ts` fails if a different component contains a color literal.

| Owner                               | Local colors                                                                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `pinpoint` and its how-to-play page | The five blue clue bands, their text colors, and the label for a clue that was not used.                         |
| `queens`                            | The region colors in `game.ts`, the queen and cross marks, the cell focus outline, and the confetti colors.      |
| `wordle` and `wordle-impossible`    | The confetti colors. Tile and key states use tokens.                                                             |
| `DarkModeToggle`                    | The sun, moon, and sky illustration.                                                                             |
| `about/you`                         | The green and orange confidence badges. Each badge sets its text and its background, so the theme has no effect. |

The queens cells keep light region colors in both themes. Thus, the focus outline on a cell is dark and is inside the cell. It does not use `--color-focus`.

## Validation

Validated on 2026-12-24. Contrast values use the WCAG 2 formula and the token values in `src/app.css`.

| Acceptance criterion                                   | Result  | Evidence                                                                                                                                                                                 |
| ------------------------------------------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tokens and theme values are documented                 | Met     | `src/app.css` groups the tokens and supplies light and dark values. "Local Colors" lists the exceptions.                                                                                 |
| Shared styles have one source and no raw colors        | Met     | `test/global-styling.spec.ts` rejects color literals, undefined tokens, and fixed layers in components.                                                                                  |
| Dark mode, global style, and responsive e2e tests pass | Partial | These tests passed in most runs. The mobile header test in `global-styles.spec.ts` failed in one of five runs.                                                                           |
| Type check and test suites pass                        | Partial | The type check, style check, and unit suite pass. All tests in `test-e2e/global-styling.spec.ts` passed in five of five runs. One to three of the 12 older e2e tests failed in each run. |
| Focus, motion, contrast, and narrow view are verified  | Met     | The unit test checks the token pairs in both themes. The new e2e tests check focus outlines, reduced motion, and a 320 px viewport on 16 routes.                                         |
| Game styles stay in the game that owns them            | Met     | Game styles are scoped to their components.                                                                                                                                              |

The older e2e tests also failed in three of three runs on the base commit `3f60122`, with different tests in each run. Some of them click a control before the page is hydrated. A separate task makes these tests stable.

A temporary browser script calculated the contrast of the text that each route shows, in both themes, at 1280 px and 320 px. It found no text below the WCAG AA minimum. Disabled controls were not included. The Pinpoint board used test data, because the AI service was not available.

### Open Work

- [x] **FR-012**: Correct the light theme contrast. On `--color-bg-0`, the darkest page color, `--color-text-muted` is now 4.61:1 and `--color-text-light` is 6.92:1. The check found more defects. These tokens also changed: light `--color-accent` and `--color-error`, and dark `--color-bg-2` and `--color-error`.
- [x] **FR-007**: Correct the light theme focus color. `--color-focus` is now 3.79:1 on `--color-surface` and 3.46:1 on `--color-bg-0`.
- [x] **FR-007**: Restore the focus outline in `wordle`, `wordle-impossible`, `spelwijze-solver`, and `pinpoint`. All four routes use the global focus style.
- [x] **FR-001**: Use the `--layer-*` tokens in `Header`, `LangDropdown`, and `ConsentBanner`. The new token `--layer-menu` puts the language menu above its backdrop.
- [x] **FR-002**: Replace color literals in shared controls with tokens. "Local Colors" documents the game colors that stay local.
- [x] **FR-005**: Remove the unused `.spinner` styles from the two Wordle routes.
- [x] **FR-009**: Correct the horizontal overflow at 320 px in `wordle-solver`, `spelwijze-solver`, its how-to-play page, and the Spelwijze game header.
- [x] **FR-012**: Add an automated contrast check for the token pairs in `test/global-styling.spec.ts`.

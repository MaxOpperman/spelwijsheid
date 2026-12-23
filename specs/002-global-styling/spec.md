# Global Styling System

## Status

Partially complete. Validated: 2026-12-23. The earlier status was "Complete". See "Validation" for the open work.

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

## Validation

Validated on 2026-12-23 against commit `64d442c`. Contrast values use the WCAG 2 formula and the token values in `src/app.css`.

| Acceptance criterion                                   | Result  | Evidence                                                                                                                  |
| ------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| Tokens and theme values are documented                 | Met     | `src/app.css` groups the tokens and supplies light and dark values.                                                       |
| Shared styles have one source and no raw colors        | Not met | 17 Svelte files contain color literals. Some are valid game colors, but `ConsentBanner` and `Header` are shared controls. |
| Dark mode, global style, and responsive e2e tests pass | Met     | These tests passed in all four runs.                                                                                      |
| Type check and test suites pass                        | Partial | The type check and unit suite pass. The full e2e suite passed in two of four runs. The failed tests are not style tests.  |
| Focus, motion, contrast, and narrow view are verified  | Not met | The global reduced-motion rule exists. Contrast and focus have the defects below.                                         |
| Game styles stay in the game that owns them            | Met     | Game styles are scoped to their components.                                                                               |

### Open Work

- [ ] **FR-012**: Correct the light theme contrast. `--color-text-muted` on `--color-surface` is 2.56:1, and `--color-text-light` on `--color-bg-0` is 4.34:1. Normal text needs 4.5:1.
- [ ] **FR-007**: Correct the light theme focus color. `--color-focus` on `--color-surface` is 2.15:1. A focus indicator needs 3:1.
- [ ] **FR-007**: Restore the focus outline in `wordle`, `wordle-impossible`, `spelwijze-solver`, and `pinpoint`. These routes set `outline: none`. Some of them use a different focus style as a replacement.
- [ ] **FR-001**: Use the `--layer-*` tokens. `Header`, `LangDropdown`, and `ConsentBanner` use fixed values from 999 to 10000.
- [ ] **FR-002**: Replace color literals in shared controls with tokens. Document the game colors that stay local.
- [ ] **FR-005**: Remove the unused `.spinner` styles from the two Wordle routes. They refer to the undefined token `--color-theme-1-rgb`.
- [ ] **FR-012**: Add an automated contrast check for the token pairs.

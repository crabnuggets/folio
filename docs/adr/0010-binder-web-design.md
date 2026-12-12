# ADR 0010: Rebuild the web UI on the Binder design

Status: Accepted by the user, 2026-11-30. Replaces the web parts of the [visual design guide](../planning/10-visual-design.md). [ADR 0015](0015-year-view.md) adds a Year tab to the month strip.

## Context

The web app followed the October visual guide: ocean-teal accent, Inter, glass top bar and white cards on a wave backdrop. The owner then designed Binder in Claude Design: a design canvas of every screen and state, and a Folio Binder design system with tokens, type styles and component notes. Binder treats the month as one sheet in a binder and each section as a colour-tabbed sheet.

## Decision

- The web UI follows Binder. Its tokens live in `apps/web/src/styles.css` as CSS custom properties, with light and dark values. Figtree is bundled locally, like Inter was, because the production CSP allows no font hosts.
- Months are a strip of tabs with a year stepper. The selected tab joins the month sheet. A phone shows five tabs around the selected month. Stepping a year keeps the month and loads it. The year itself opens a list of the three years before this one through next year, plus the selected year when it is outside them.
- Each section takes one of ten pastel tab colours by its position on the sheet, in the palette's order. Colour is never the only signal: tabs carry names and the summary key names every amount.
- The new mark is Dot leaves: two rounded sheets held by a dot.
- Item details and the add form open inside the section's sheet on every screen size. The design's phone bottom sheet is not built.
- Motion follows the design prototype: the sheet slides out and in on a month change, the remainder counts to its new value, new rows slide in, panels fold open and closed, and menus, dialogs and the toast scale or fade in and out. A closing panel's controls leave at once and only an empty block folds away, so no control appears twice. With reduced motion set, none of this runs.

## Consequences

Choosing a section's colour needs a saved per-section setting, which the API does not have. Until it does, Manage sections shows each colour and the colour a new section will take, and has no picker. The Android client, which does not exist yet, should follow Binder rather than the October guide.

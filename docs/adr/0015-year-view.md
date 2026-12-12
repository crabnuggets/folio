# ADR 0015: A read-only year view in the web app

Status: Accepted by the user, 2026-12-12. Replaces the line in [ADR 0011](0011-categories.md) that the web app offers no view across months, extends the month strip of [ADR 0010](0010-binder-web-design.md), and reuses the read of [ADR 0013](0013-read-across-months-over-mcp.md).

## Context

Folio shows one monthly sheet at a time. The old spreadsheet could show a whole year, and the owner still wants that: how the year is going, which months stood out, and what each item did through the year. A first design was a grid of every amount. The owner found it had too many numbers to read at a glance, so the grid became the fallback and the view leads with a summary.

## Decision

- The month strip gains a **Year** tab before January. Selected, it is ink and joins an ink band, which no monthly sheet has, so the change of view shows before anything is read. On a phone, Year sits beside the year stepper instead, so the five month tabs get the full width; selected, it is an ink button above the same band. This is the one use of the ink fill besides the primary button. On the year, the year stepper changes the year shown and opens no month.
- The year view is read-only. Every month, amount and blank in it opens that monthly sheet, with the item's amount focused. The monthly sheet stays the only place to enter amounts.
- It leads with the year's remainder, money in minus money out, and where the money that came in went. Below are up to three notes (what is still blank, the largest remainder, the smallest), money in and money out for each month on one scale from zero, and each item's year as twelve marks. A switch shows categories in place of sections, counted by ADR 0011's rule. A table of every amount with its cents is one button away.
- Blank, an entered zero, not on that month's sheet, and a month not reached yet each have their own mark. Totals leave blanks out, as the monthly sheet does, and a total that leaves one out is underlined with dashes and says so.
- A month nobody has opened shows its monthly recurring items, blank, as ADR 0013 reads it. Blanks count as something to fill in only up to the current month. Months that still have a blank are left out of the comparison between months.
- An item that moved section has a row in each section it sat in, with the amounts of the months it was there, so every section subtotal is the sum of its rows.
- The overview rounds amounts to the whole dollar. The opened row and the table show cents.
- Go owns the sums ([ADR 0006](0006-monthly-sheet.md)). `GET /api/v1/monthly-summary` returns the read of ADR 0013 with a row for each section an item sat in and each section's subtotals. React arranges them and compares months; it adds nothing up. `read_monthly_summary` over MCP keeps its shape.

## Consequences

Reading a year opens no month and writes nothing. The month by category in the menu is still counted in React, so the two counting rules must keep agreeing. The notes pick months out for the owner, which is nearer a dashboard than the monthly sheet is; they only restate figures already on the sheets and set no targets. The Binder canvas has no dark frames for this view, so dark colours follow the existing tokens: the band takes the dark theme's ink, which is light.

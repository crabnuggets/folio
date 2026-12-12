# ADR 0013: Read a range of months over MCP, with totals by category

Status: Accepted by the user, 2026-12-11. Extends [ADR 0009](0009-recurring-item-changes-over-mcp.md) and [ADR 0011](0011-categories.md). [ADR 0015](0015-year-view.md) reads the same summary for the web app's year view.

## Context

Over MCP, Claude reads one month at a time. A question such as "how much did I spend on travel this year?" took twelve calls, and each returned the whole monthly sheet with every explanation. A year of full sheets is too large to read for one number. ADR 0011 left any view of categories across months as a new decision.

## Decision

- Add a read-only tool, `read_monthly_summary`, for a range of at most 24 months. `read_monthly_sheet` keeps its shape, because proposals depend on it.
- The summary lists each item once with its monthly amount in every month of the range. A month the item is not on has no entry, a blank amount is null, and an entered zero is zero. Totals add entered amounts only and say how many blank months they leave out.
- Folio calculates totals by category for each month and for the range, by the counting rule of ADR 0011. Claude does not add them up. Explanations are returned only on request, and can be narrowed to one category or one item.
- A month nobody has opened shows its monthly recurring items, blank, as `read_monthly_sheet` does under ADR 0009, and is marked as not opened.
- Pending proposals appear only as a count for each month. They stay out of every total.
- The total over a range is the sum of its months. A remainder over a range is the sum of the monthly remainders, with the limits the glossary gives the monthly remainder.

## Consequences

Go now has the category counting rule, and so does the web app, which still calculates its own month by category. The two must give the same answer until the web app reads the Go one. The web app still offers no view across months; that stays a separate decision. A total over a range that includes blank or unopened months is a total of what was entered, and Claude is told to say so.

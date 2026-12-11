# ADR 0014: Point out monthly amounts that differ from their recent average

Status: Accepted by the user, 2026-12-11. Adds one use of categories across months to [ADR 0011](0011-categories.md).

## Context

The monthly sheet records each item's monthly amount and says nothing about whether it is unusual. The owner wants the sheet to work as a check-in: a card bill well above its recent months should say so, and say why when the explanations allow it. The owner does not want budgets, targets or a dashboard between them and the inputs.

ADR 0011 says the web app offers no view of categories across months and that one would be a new decision. Naming the category behind a difference compares categories across months, so it is recorded here.

## Decision

- An item's **recent average** is the average of its entered monthly amounts in the six calendar months before the selected month. Blank and removed months are left out. An entered zero counts. With fewer than three such months there is no recent average.
- The usual amount is not part of this. It stays a suggestion for entry and is never compared against.
- An entered monthly amount is pointed out when it differs from the recent average by at least 25% and by at least 50 whole currency units, above or below, on money in and money out. Both numbers are fixed. There is no setting, and a difference cannot be dismissed.
- The difference shows as one text line on the item's row and in a short list in the summary, beside the blank items. Sections, money in, money out and the monthly remainder are not compared, because blank months leave those totals incomplete.
- The wording is neutral: "40% above its recent average of 1,250.00". It never says usual, normal, over, budget or target, and it takes no warning colour.
- When one category accounts for at least half of the difference, the line names it: "mostly Travel". Each month's amount is split by category with ADR 0011's counting rule, and each category is compared with its own average. A month takes part only when explanations with their own category cover at least half of its amount, and the selected month and at least three earlier months must take part. Without that, the line gives no reason: an older month that was never explained would make every category look new.
- Go works the comparison out on each read of a monthly sheet ([ADR 0006](0006-monthly-sheet.md)). Nothing is stored. `read_monthly_sheet` over MCP carries the same field.

## Consequences

Editing or explaining an earlier month changes what later months say. A new item says nothing for its first three months. An average, unlike a median, stays raised for six months after one large amount, so the month after a large bill is less likely to be pointed out. The comparison counts categories with the Go code behind the read across months ([ADR 0013](0013-read-across-months-over-mcp.md)); the category summary for one month is still counted in React. The Binder design ([ADR 0010](0010-binder-web-design.md)) has no state for this line or list, so they reuse the note and panel styles.

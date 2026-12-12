# ADR 0011: Categories on items and explanations

Status: Accepted by the user, 2026-12-08. [ADR 0013](0013-read-across-months-over-mcp.md) adds totals by category across months, over MCP only. [ADR 0014](0014-recent-average.md) names the category behind a difference from an item's recent average. [ADR 0015](0015-year-view.md) adds a year view to the web app, with categories across the year.

## Context

A section says where an item sits on the monthly sheet. It does not say what the money was for: one card bill holds groceries, travel and subscriptions. The owner wants to see a month's money in and money out by what it was for, without turning the sheet into a transaction ledger.

## Decision

- A category is a name the owner keeps in a list. An item takes at most one, in every month. An explanation takes at most one of its own.
- An explanation without a category counts under its item's. So does an item without explanations, and whatever the explanations leave unexplained. Every entered amount is counted once.
- Categories never change amounts, totals or sections.
- Categories live in the owner document beside sections ([ADR 0005](0005-backend-owner-aggregate.md)). A new owner, and an existing document that has no list yet, starts with 18 defaults. The owner can add, rename and remove them. Removing a category leaves its items and explanations with none.
- Claude can name a category on a proposal. A name the owner does not have is a suggested category. It joins the owner's list only when the owner accepts a proposal that still uses it. MCP has no other way to change the list.
- An explanation proposed without a category takes the category the owner last used for an explanation of the same name.
- The web app shows the selected month by category. It offers no view across months.

## Consequences

A card charge counts in the month of its bill, as the bill does. Categories are not budgets and carry no targets. A view across months, and any colour or grouping of categories, would be new decisions.

# Monthly sheet API

Implementation contract, agreed backend/frontend boundary. All paths below have
the `/api/v1` prefix. Existing financial endpoints and export fields stay intact.

## Commands and concurrency

Every POST/PUT needs the existing UUID `Idempotency-Key` and JSON content type.
Except `open`, commands need `If-Match: "<version>"` from the latest sheet.
The version covers the owner's complete monthly-sheet model because recurrence,
sections and Undo can change more than one month. Clients serialize commands and
retain immutable request bodies and retry keys, with saving/errors shown per row.
Settings keep their existing independent version. Stale commands return 412.
Frontend agreed to queue writes globally, construct immutable commands at the
queue head with the newest version, and keep row-local failure/retry status.
All successful commands return status 200 and `MonthlySheet`, with its ETag.

| Method | Path | Request schema |
| --- | --- | --- |
| GET | `/monthly-sheets/{month}` | none, persisted rows only |
| POST | `/monthly-sheets/{month}/open` | `EmptyInput`, `{}` |
| POST | `/monthly-sheets/{month}/items` | `MonthlyItemInput` |
| PUT | `/monthly-sheets/{month}/items/{id}` | `MonthlyItemUpdate` |
| POST | `/monthly-sheets/{month}/items/{id}/remove` | `EmptyInput` |
| POST | `/monthly-sheets/{month}/items/{id}/restore` | `EmptyInput` |
| POST | `/monthly-sheets/{month}/usual-amounts` | `MonthlyUsualInput` |
| POST | `/monthly-sheets/{month}/undo` | `MonthlyUndoInput` |
| POST | `/monthly-sheets/{month}/sections` | `MonthlySectionInput` |
| PUT | `/monthly-sheets/{month}/sections/{id}` | `MonthlySectionRename` |
| POST | `/monthly-sheets/{month}/categories` | `MonthlyCategoryInput` |
| PUT | `/monthly-sheets/{month}/categories/{id}` | `MonthlyCategoryInput` |
| POST | `/monthly-sheets/{month}/categories/{id}/remove` | `EmptyInput` |
| GET | `/monthly-item-suggestions?month=YYYY-MM&section_id=UUID&q=text` | none |
| GET | `/monthly-summary?from=YYYY-MM&to=YYYY-MM` | none |

`open` persists missing recurring rows for exactly the requested month and seeds
empty suggested sections. Reopening cannot duplicate rows or change amounts.
GET does not materialize rows. New clients open each selected month before editing.

## Exact JSON shapes

Money uses the existing canonical signed-int64 decimal minor-unit string on the
wire. Entered monthly and usual amounts must be nonnegative. `null` means blank;
`"0"` is an entered zero. Settings supply currency and exponent.

`MonthlyItemInput` requires `section_id`, `name`, `amount_minor`. Optional fields
are `item_id` default null, `note` default empty, `repeat_monthly` default false,
and `usual_amount_minor` default null. `item_id` reuses a history identity. When
reusing an item, recurrence and usual preferences are preserved when omitted.
To clear an existing usual suggestion on add, supply repeat_monthly explicitly
alongside usual_amount_minor null. A matching normalized typed name also reuses its
identity within the same direction. Existing active current-month rows are returned
unchanged, including their amount and section. Focus the returned matching row.
Reusing a removed monthly row preserves its item identity and applies the newly
submitted amount, note, section and preferences. Its previous saved fields remain
in history and Undo. The explicit restore endpoint instead recovers saved fields.

```json
{"section_id":"UUID","name":"Card name","amount_minor":"12345","item_id":null,"note":"","repeat_monthly":false,"usual_amount_minor":null}
```

`MonthlyItemUpdate` requires the full editable state below. `{id}` is the stable
item ID, also the row ID. Direction cannot change. Rename changes the item's
display name across months and retains old names for history lookup. Amount,
note and section apply only to the selected month. Repeat/usual changes take
effect from the selected month. A regular amount edit resubmits existing prefs.

```json
{"section_id":"UUID","name":"Card name","amount_minor":null,"note":"optional note","repeat_monthly":true,"usual_amount_minor":null}
```

`MonthlyUsualInput` is `{"section_id":null}` for all sections or a section UUID.
It fills only blank active recurring rows with their usual suggestion.
`MonthlyUndoInput` is `{"undo_token":"UUID"}`. Undo restores the last command's
monthly-sheet state only if no later monthly command changed that state; otherwise
412. Its response advances version and has null undo_token. Audit history remains.
Clear is an ordinary update with amount_minor null. Remove skips this item in
this month without disabling recurrence; restore retains its last entered fields.
Remove/restore and clear can be undone with the returned token.

`MonthlySectionInput` is `{"name":"Custom section","direction":"out"}`.
Direction is `in` or `out`. `MonthlySectionRename` is `{"name":"New heading"}`.
Custom sections have amount_label `Amount`. Renaming retains direction and label.

`MonthlyCategoryInput` is `{"name":"Gifts"}`, 1 to 60 bytes after trimming. Names
are unique without regard to case; a duplicate returns 409 `CATEGORY_NAME_EXISTS`.
Categories belong to the owner, not to a month; the month in the path only selects
the sheet that is returned. An owner has at most 100. Renaming keeps every use.
Removing clears the category from every item and explanation in every month and
leaves amounts as they are. All three can be undone.

`MonthlyItemInput` and `MonthlyItemUpdate` take an optional `category_id`. On
update, omitting it keeps the item's category, `""` clears it, and an
unknown ID returns 422. The item's category applies in every month. Each entry of
`explanations` takes its own optional `category_id`.

`MonthlySheet` has exactly these fields, all required:

```json
{
  "month":"2026-10","version":1,"currency":"SGD","currency_exponent":2,
  "currency_locked":false,"undo_token":null,
  "money_in_minor":"0","money_out_minor":"0","remainder_minor":"0","missing_count":0,
  "categories":[{"id":"UUID","name":"Groceries"}],
  "sections":[{
    "id":"UUID","name":"Credit cards","direction":"out","amount_label":"Bill amount",
    "total_minor":"0","missing_count":1,
    "items":[{"id":"UUID","name":"Card name","section_id":"UUID","amount_minor":null,
      "note":"","repeat_monthly":true,"usual_amount_minor":null,
      "recurrence_since":"2026-10","category_id":null}]
  }]
}
```

`recurrence_since` is the month the item's current recurrence settings
(`repeat_monthly`, `usual_amount_minor` and section) started, or null.

An item also has `explanations` and `unexplained_minor` when it has explanations,
and `comparison` when its amount differs from its recent average:

```json
{"average_minor":"125000","months":["2026-07","2026-08","2026-09"],
 "difference_minor":"50000","percent":40,"category_id":"UUID"}
```

The recent average is the average of the item's entered amounts in the six months
before the selected month. Blank and removed months are left out and an entered
zero counts. Fewer than three such months give no comparison, as does a blank
amount. `comparison` is present only when the difference is at least 25% of the
recent average and at least 50 whole currency units, above or below.
`difference_minor` is the amount minus the average. `percent` is null when the
average is zero. `category_id` is the category whose own difference from its
average is at least half of the item's, in the same direction, or null. Categories
are counted as the month by category counts them. A month counts towards it only
when explanations with their own category cover at least half of its amount, and
the selected month and three earlier months must count. Nothing is stored.

Schemas are `MonthlySheet`, `MonthlySection`, `MonthlyItem`, `MonthlyComparison`,
`MonthlyItemSuggestion`, `MonthlyItemSuggestions` plus the inputs named above.
Suggestions return `{"items":[...]}`. Each suggestion has exactly `id`, `name`,
`section_id`, `section_name`, `direction`, `repeat_monthly`, `usual_amount_minor`,
`current_month_item_id` which is the ID or null. No amount is copied from history.
Matches ignore case and repeated whitespace, include prior names, deduplicate by
normalized current name and direction, rank current section before same direction,
then frequency and recency, and return at most 10. Opposite directions never match.

## Reading a range of months

`GET /monthly-summary` reads at most 24 months for the year view and stores
nothing. Each month is shown as opening it would show it, so a month nobody has
opened lists its monthly recurring items, blank, with `opened` false. `items` has
one entry for each section an item sat in; `amounts` is keyed by month, where a
missing month means the item was not on that sheet in that section, null means
blank and `"0"` means zero was entered. `by_section` gives each section's subtotal
in every month, `by_category` counts every entered amount once under its
category, and `months` and `total` give money in, money out, the monthly
remainder and the number of blank items. Totals add entered amounts only.

## Recurrence and defaults

New items never repeat unless opted in, independent of section. Effective-dated
preferences prevent rows before the start month. Opening later months creates
blank rows in the effective preferred section. Editing a month's section updates
that month's placement and recurrence's future placement without moving older rows.
Usual amounts are suggestions only; changing them never overwrites entered cells.
Stopping removes only future untouched blank generated rows. User-entered future
amounts and notes survive. Removing one month creates a persistent skip. Resuming
starts a new effective period without backfilling stopped months.

An accepted recurring item change applies one item's complete settings from its
month onward the same way. In that month the item's row moves to the new section,
and an untouched blank generated row is removed when the item stops repeating.
The MCP `read_monthly_sheet` tool lists items that recur into a month before it is
opened, as blank items, without storing rows. `GET /monthly-sheets/{month}` does
not; `open` stores them.

Suggested section UUIDs and order are stable:

| ID | Name | Direction | Amount label |
| --- | --- | --- | --- |
| `00000000-0000-4000-8000-000000000001` | Income | in | Amount |
| `00000000-0000-4000-8000-000000000002` | Other money in | in | Amount |
| `00000000-0000-4000-8000-000000000003` | Recurring expenses | out | Amount |
| `00000000-0000-4000-8000-000000000004` | Credit cards | out | Bill amount |
| `00000000-0000-4000-8000-000000000005` | Other money out | out | Amount |

All totals sum active leaf amounts once in Go. Blank rows add to missing_count;
zero does not. A card amount is its bill amount for this month. No payment posting
or old summary contributes. Retired aggregate fields are not exposed through this contract.
`GET /exports` uses schema_version 2 and includes `state.monthly_sheet` containing
sections, item identities and aliases, effective preferences, all monthly rows,
skips, version and latest Undo state. Currency locks once any monthly or usual
amount exists, including zero or a removed amount. No migration is inferred.
`currency_locked` reports the same owner-wide immutability predicate used by
Settings. Historical non-SGD settings stay read-only. An empty selected month
does not imply that currency can change.

## Validation evidence

The backend adds domain cases for totals, blank/zero, direction isolation,
normalized identity reuse, historical aliases, suggestion ranking, rename
collisions, effective recurrence start/stop/resume, skips, future note/amount
preservation, usual changes, overflow and Undo after JSON serialization.

Real httptest requests validate successful sheet/suggestion/export payloads
against generated OpenAPI and exercise retry replay, stale/missing preconditions,
malformed inputs, overflow rollback, sections, removal/restore and currency lock.
Memory store tests exercise detached JSON state, Undo persistence, failed-command
rollback and loading legacy aggregates without a monthly_sheet field.

`go test ./...`, `go vet ./...`, the OpenAPI generator check and
`scripts/validate_contract.py` pass. Generated TypeScript schemas are current.
`TestPostgresMonthlySheetRestart` runs the same monthly store checks and verifies
retry bytes and Undo through a new connection pool when TEST_DATABASE_URL is set.
It is explicitly skipped in this environment because no PostgreSQL URL is set;
the orchestrator's local Docker attempt hung. No restart claim rests on Memory.

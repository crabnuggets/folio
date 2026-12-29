# Folio web

One monthly sheet for incoming and outgoing amounts. React, TypeScript and Vite
render the sheet; Go computes totals, recurrence, history suggestions and Undo.
The API contract is [monthly-sheet-contract.md](../../api/monthly-sheet-contract.md).

## Local development

Use a Node version supported by package.json. From apps/web on PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

Start the Go API using [its instructions](../../services/api/README.md). Vite
proxies /api/v1 to http://localhost:8080. FOLIO_API_PROXY_TARGET overrides that
server-side development target. The production build is served by Go.

Signed out, / is the landing page (src/landing), which explains Folio on a made-up
year. Its Sign in links open /sign-in. Once signed in the address returns to / and
shows the sheet; a saved session skips the landing page, and an installed Folio
starts at /sign-in.

Sign in with the configured owner bearer token. Tokens stay in tab memory and
are sent only to the same-origin API, with cookies omitted and redirects rejected.
No credential belongs in a VITE variable, URL or source file. A browser tab keeps
the hosted session in sessionStorage and forgets it when the tab closes.

## Installed app

Folio can be installed to a phone's home screen (see docs/adr/0014-installable-web-app.md).
The build writes dist/sw.js from service-worker.js. The worker caches the app shell
only and never answers an API or sign-in request, so Folio opens at once while the
server wakes and shows no amounts until it answers. When a newer build is ready,
Folio offers Reload and never reloads by itself. An installed Folio keeps its
session in localStorage and opens signed in; Sign out removes it. The worker is
not registered by `npm run dev`.

## Monthly entry

Choose a month, then add an item inside its section with Name and Amount.
Credit cards use Bill amount. Saved history suggests names without copying prior
amounts. Repeat monthly is optional and off for new names. Fixed recurring amounts
can have a usual suggestion; applying suggestions fills only blank rows.

Edit a row's amount directly. Blur or Enter saves. Enter moves to the next
amount and Shift+Enter to the previous one. Tab follows page order, so item
names and Add item stay reachable. Escape focuses Discard edit for an unsaved amount, or the item name
otherwise. Enter on the item name opens and focuses details. Blank differs from
an explicit zero. Details contain notes, rename, recurrence and usual amounts.
Skip this month retains history and recurrence; turning off Repeat monthly ends
future automatic rows. Clear and skip offer Undo, and wait until
unsaved detail changes are saved or cancelled. An untouched Add item form does
not count as unsaved work.

The top bar moves between months with arrows or a month and year picker. Its menu
holds Manage sections, Export JSON and Sign out. Old financial data stays separate
and remains in the lossless export. The monthly remainder is entered money in minus
entered money out, not a bank balance or a measure of consumption.

Proposals from Claude, connected over [MCP](../../docs/mcp.md), wait under Pending
proposals. Each one fills or adds an item, or amends an item that already has an
amount, and changes nothing until you accept it. An amendment shows the entered
amount and breakdown from when it was proposed beside the proposed ones.

## Saving and recovery

The client serializes monthly writes because one version covers all monthly
sheets. Each submitted write retains an immutable body, retry key and precondition.
Saving, saved and failed states appear beside the affected row or form. An
uncertain write blocks subsequent writes until Try again recovers it.
A stale precondition offers Compare latest, retaining the typed edit for an
explicit fresh save. The app never silently replaces a stale command's version.

Edits and retry identities survive session interruption in this tab. Sign in with
the same owner token to continue. Month changes and sign-out wait for unsaved
edits to be saved or discarded. Closing or reloading the tab loses in-memory edits
and retry identities; the browser warns while work is unsaved. This is not a
durable offline write queue. Reconcile saved rows before resubmitting after reload.

## Validation

```powershell
npm.cmd run check:api
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd exec tsc -- --project e2e/tsconfig.json
npm.cmd exec playwright -- install chromium
npm.cmd run test:e2e
```

The backend owns generated src/lib/schema.d.ts. Unit tests cover exact money,
API command identity, authentication races and retained form state. Browser tests
run the built app against the real Go test server, including lost committed
responses, stale versions, history, recurrence, export, keyboard focus and 320px
reflow. See [e2e/README.md](e2e/README.md). Do not run concurrent browser suites
against its one resettable store.

The interface follows the Binder design (see docs/adr/0010-binder-web-design.md):
the system light or dark preference, locally bundled Figtree, colour-tabbed section
sheets, visible focus, and 44px controls. Hosted auth, import/migration, restore, Android changes and durable
offline writes are outside this frontend change.

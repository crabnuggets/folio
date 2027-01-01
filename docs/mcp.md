# Folio MCP

Folio exposes seven tools over the official Go MCP SDK's stateless Streamable HTTP
transport at `https://folio-j4md.onrender.com/mcp`:

- `read_monthly_sheet` reads a month's items (with IDs, amounts, explanations,
  categories and recurrence settings), section IDs, the owner's categories,
  current version, and totals. Items that
  recur into the month appear blank even before the month is opened; the read
  stores nothing.
  An item whose amount differs from its recent average carries a `comparison`
  ([ADR 0014](adr/0014-recent-average.md)).
- `read_monthly_summary` reads a range of up to 24 months in one call, for a
  question such as "how much did I spend on travel this year?". It returns each
  month's totals and its count of pending proposals, each item once with its
  amount in every month, and totals by category. See
  [Reading across months](#reading-across-months).
- `list_pending_monthly_drafts` reads pending proposals for one month.
- `create_monthly_item_draft` persists one pending proposal for a blank or new
  item, optionally with a breakdown (explanations) for a money-out item. With
  `repeat_monthly` it proposes a new monthly recurring item, optionally with a
  usual amount, and the amount may be left blank.
- `propose_monthly_item_amendment` persists one pending proposal to change an item
  that already has an amount: a corrected amount, or explanations that add detail.
- `propose_recurring_item_change` persists one pending recurring item change: an
  item's complete recurrence settings (repeats, usual amount, section) from a
  month onward. It starts or stops repeating, sets or clears the usual amount, or
  moves the item to another section. It never changes amounts or names.
- `change_pending_monthly_drafts` corrects, splits, merges or withdraws pending
  amount proposals of one month when the owner asks for it. See
  [Changing pending proposals](#changing-pending-proposals).

The intended client is Claude (claude.ai, desktop or mobile) with Folio added as a
custom connector. You upload a statement, screenshot, or describe amounts in chat;
Claude reads the file and calls the tools. Folio receives only the structured
proposal, never the uploaded file.

Every MCP request, including initialization and tool discovery, requires an owner
access token. MCP cannot accept a proposal or change the monthly sheet. The signed-in Folio
UI shows Pending proposals with review, edit, accept, reject, and refresh actions.
Accepting a proposal fills a matching blank item or adds a monthly item, and copies
its breakdown to the item's explanations. It refuses to overwrite an entered amount;
only an amendment, accepted explicitly, changes one. Recurrence settings stay
intact, except that a proposed monthly recurring item starts repeating from its
month. Such a proposal is refused when its name is already an item (at proposal
time, or with `ITEM_EXISTS` on acceptance), because recurrence on an existing item
is a recurring item change. Pending and rejected proposals never contribute to
totals.

An amendment records the item's entered amount, explanations and category when it
is proposed. Accepting it replaces them and keeps the item's name, section, note
and recurrence. Acceptance is refused with `ITEM_CHANGED` if any has changed since.
An amendment may change only categories.

## Changing pending proposals

`change_pending_monthly_drafts` takes a month, the sheet version and any of:

- `revise`: a proposal's `draft_id` and `version`, and the fields to change. A field
  that is left out keeps its value. `explanations` replaces the whole breakdown, and
  an empty list removes it. A part sent without a category keeps the one it had,
  matched by name and amount, then by name. An amendment keeps its item.
- `withdraw`: a `draft_id` and `version`. The proposal is stored as rejected.
- `split`: a new proposal for a part of a proposal that the same call revises or
  withdraws. It gets that proposal's source identity with a number, such as
  `1234:2026-11-21 #2`.

To merge proposals, revise one and withdraw the others. All changes in a call are
saved, or none. Nothing is saved when the sheet or one of the proposals changed
since Claude read it. The same call again returns the first result with the
proposals as they are now, so a retry does not split twice. The tool works on any
pending amount proposal, including one from an import in Folio. It cannot change or
withdraw a recurring item change, or change whether an item repeats. See
[ADR 0017](adr/0017-change-pending-proposals-over-mcp.md).

## Reading across months

`read_monthly_summary` takes `from` and `to` (YYYY-MM, inclusive, at most 24
months). The read stores nothing.

- `months` has, for each month, money in, money out, the monthly remainder,
  `missing_count`, `pending_drafts` and `opened`. A month nobody has opened shows
  its monthly recurring items, blank, as `read_monthly_sheet` does, and has
  `opened: false`. Pending proposals are counted and are in no total.
- `items` lists each item once, with `amounts` keyed by month. A month without a
  key means the item is not on that monthly sheet. `null` is a blank amount, which
  is unknown. `"0"` is an entered zero. `total_minor` adds the entered amounts and
  `blank_months` counts the months it leaves out.
- `by_category` gives totals by category for money in and money out, by month
  and for the range. Every entered amount counts once, by the rule in
  [ADR 0011](adr/0011-categories.md). A `category_id` of `null` is no category.
- `total` adds the months. It covers the whole range even when `category` or
  `item_id` narrows the rest.

`category` (a category name) narrows `by_category`, `parts` and `items` to what
counts under that category. `item_id` narrows them to one item. With
`include_parts`, `parts` lists every counted amount with its month, item and
kind: `item` for an item without explanations, `explanation`, or `unexplained`
for what an item's explanations leave over. A year of every part is large, so
ask for parts together with `category` or `item_id`.

Claude still reads the month with `read_monthly_sheet` and
`list_pending_monthly_drafts` before it proposes anything. See
[ADR 0013](adr/0013-read-across-months-over-mcp.md).

## Categories

A proposal can name a category for its item and for each explanation, with the
`category` field. Names match the owner's categories without regard to case. A
name the owner does not have becomes a suggested category on the draft, shown as
new in review. Accepting the proposal adds each suggested category that is still
in use on it; the owner can choose another category first, and then nothing is
added. An explanation sent without a category takes the one the owner last used
for an explanation of the same name. When a proposal fills or adds an amount for
an existing item, the item's own category stays. MCP cannot add, rename or remove
categories any other way. Categories never change amounts or totals, and a
proposal that differs from an earlier one only by category is a different
proposal for the source identity check below. See
[ADR 0011](adr/0011-categories.md).

A recurring item change records the item's settings for its month when it is
proposed. Accepting applies the new settings from that month onward, as editing
the item in that month would: earlier months keep theirs, blank generated rows
that were never touched follow the change, and entered amounts and notes stay.
A setting the owner made for a later month still applies from that month.
Acceptance is refused with `ITEM_CHANGED` if the recorded settings have changed
since. The owner can accept or reject it, not edit it, and Undo reverses it. See
[ADR 0009](adr/0009-recurring-item-changes-over-mcp.md).

A recurring item change has no source identity. Each item can have one pending
recurring item change: the same settings again return `outcome: already_proposed`,
and different settings fail with `PROPOSAL_PENDING`, naming the pending proposal.
Once it is accepted or rejected, a new one can be proposed.

For other proposals, source namespace plus external identity deduplicates them across reconnects,
retries, edits, and review decisions. The match compares what a proposal would
change (month, item, amount and explanations), not the assistant's note or evidence
wording, so reading the same document again finds the earlier proposal. The tools
then return `outcome: already_proposed` with that proposal and its state (pending,
accepted or rejected). The same identity with a different item, amount or
explanations fails, and the error names the existing proposal so the assistant
can report it. Proposals staged before this matching existed conflict on any
re-proposal under their identity, with the same informative error.
Creation checks the sheet version; editing and rejection check the proposal
version. Acceptance checks both versions inside the owner transaction. State,
audit, and HTTP retry responses commit together. Replaying an acceptance cannot
add it twice, including after Undo. Undo reverses the monthly change, breakdown
included, while leaving the source marked as reviewed.

## Hosted authorization setup

Claude authorizes against Folio through Supabase's OAuth 2.1 server, using your
existing Folio sign-in.

These are external account changes. They have not been applied by this
implementation. The project's OAuth discovery returned 404 during investigation
(the OAuth server is not enabled yet); a successful round trip remains to be
verified after setup.

1. **Enable the OAuth server.** In Supabase project `jnmomouljwexebylcxei`, open
   Authentication > OAuth Server and enable it. Set the Authorization Path to
   `/oauth/consent`. Leave dynamic client registration disabled. In
   Authentication > URL Configuration set Site URL to
   `https://folio-j4md.onrender.com` and keep the existing callback
   `https://folio-j4md.onrender.com/auth/callback` allowlisted.
2. **Check discovery.** Open
   `https://jnmomouljwexebylcxei.supabase.co/.well-known/oauth-authorization-server/auth/v1`.
   It must return JSON advertising the authorization-code and refresh-token grants,
   PKCE `S256`, and issuer `https://jnmomouljwexebylcxei.supabase.co/auth/v1`. The
   project must sign tokens with asymmetric ES256 or RS256 keys, which Folio's JWT
   verification requires.
3. **Register Claude as a client.** Under Authentication > OAuth Apps, create a
   confidential client named `Claude` with these redirect URIs:

   ```text
   https://claude.ai/api/mcp/auth_callback
   https://claude.com/api/mcp/auth_callback
   ```

   Anthropic documents the first and says it may move to the second, so register
   both. Set the token endpoint authentication method to `client_secret_post`,
   because Claude sends the secret in the request body; Supabase rejects it under
   the default `client_secret_basic`. Keep the client ID and secret for steps 4, 5
   and 7. Also set Authentication > URL Configuration > Site URL to exactly
   `https://folio-j4md.onrender.com`. The consent page fails with "unauthorized
   request origin" if the scheme or host differs.
4. **Install the audience hook.** Supabase's default access-token audience
   (`authenticated`) is shared with the web app. Folio requires MCP tokens to carry
   the dedicated audience `https://folio-j4md.onrender.com/mcp` and refuses them on
   every `/api/v1/` route. Run [the token hook](mcp-token-hook.sql) in the SQL
   editor after replacing `REPLACE_WITH_MCP_CLIENT_ID` with the client ID from
   step 3. Then enable it under Authentication > Hooks > Custom Access Token. If
   the project already has a hook, merge this branch into it. The hook changes
   only this client's audience, on initial issue and on refresh.
5. **Configure Render.** Add these environment variables and deploy this
   release. No database migration is needed:

   ```text
   MCP_PUBLIC_ORIGIN=https://folio-j4md.onrender.com
   MCP_CLIENT_ID=<client ID from step 3>
   ```

   Keep `AUTH_MODE=jwt`, `JWT_AUDIENCE=authenticated`,
   `JWT_ISSUER=https://jnmomouljwexebylcxei.supabase.co/auth/v1`,
   `SUPABASE_PUBLISHABLE_KEY`, `OWNER_ID`, and the database settings as they are.
   The client secret does not go in Render. With both MCP variables absent the
   app runs with MCP disabled; partial or invalid values stop startup.
6. **Check the endpoint.** Open
   `https://folio-j4md.onrender.com/.well-known/oauth-protected-resource/mcp`. It
   should name Supabase's issuer as the authorization server. A request to `/mcp`
   without a token must return 401 with a `WWW-Authenticate` header pointing to
   that metadata.
7. **Add the connector in Claude.** In Claude, open Settings > Connectors > Add
   custom connector. Name it `Folio`, enter `https://folio-j4md.onrender.com/mcp`,
   open Advanced settings, and paste the client ID and secret from step 3. Select
   Connect, sign in to Folio, then choose "Allow monthly sheets and proposals" on
   the consent page. If Claude reports that authorization failed, check the
   Supabase auth logs for `/oauth/token`: an "invalid authentication method" error
   means the client is not `client_secret_post`, and `invalid_client` usually means
   stray spaces in the pasted values.
8. **Create a Claude Project** named Folio with Folio enabled and instructions
   such as:

   ```text
   Folio tracks one amount per item per month, not individual transactions.
   Before proposing anything from a document, read the month in Folio and list its
   pending proposals. If an entered item or a pending proposal already covers the
   document, tell me what is there and ask before proposing again.
   Reuse existing item names and sections.
   For a credit card statement, propose one draft for the statement total in that
   card's bill item and list the charges as explanations. List each refund,
   cashback or rebate as its own negative explanation; never subtract it from a
   charge. Explanations must not add up to more than the total.
   Give each explanation one of my categories from the monthly sheet. Suggest a
   new category only when none of mine fits.
   If the item already has an amount, propose an amendment instead: a corrected
   amount, or the charges as explanations.
   For a question about several months, read them with one read_monthly_summary
   call. Tell me which months are blank or have pending proposals; never count a
   blank as zero.
   When I ask for a new recurring item, propose it with repeat_monthly. To change
   an existing recurring item, propose a recurring item change from the month I
   name.
   Build source_id from the issuer and document type, and external_id from details
   printed in the document, such as the card's last 4 digits and the statement
   date. Never use the file name.
   If Folio says a proposal already exists, tell me instead of creating another.
   When I ask you to correct, split, merge or drop a pending proposal, change that
   proposal instead of creating another.
   Only create drafts. Never say anything has been saved or paid.
   ```

9. **Test.** Upload a statement or describe one amount, let Claude propose it, and
   confirm the Folio totals don't change until you accept it under Pending
   proposals. Use Undo to remove a test item. To revoke access, disconnect the
   connector in Claude and revoke the grant in Supabase. "Sign out other devices"
   in Folio's menu also ends Claude's access; connect it again with step 7.

The API checks signed JWTs locally. Revoking the grant in Supabase stops refresh,
but an access token already issued stays valid until it expires, so keep
Supabase's access-token lifetime short. Render's free instance sleeps when idle;
the first request after that can take close to a minute and may time out. Retry
once the app has woken.

ChatGPT can use the same endpoint by registering its own client and callback, but
write tools in custom connectors are limited to Business, Enterprise and Edu plans,
so it cannot create drafts on Plus or Pro.

## In-app composer removal

The in-app ChatGPT composer, its connection and capture routes, and the
`CHATGPT_*` settings are removed; see [ADR 0008](adr/0008-claude-only-assistant-and-amendments.md).
Remove `CHATGPT_REDIRECT_URI` and `CHATGPT_ENCRYPTION_KEY` from any environment
that sets them. A saved ChatGPT connection stays in the owner document as an
opaque retired field and is never read.

Folio has an in-app import again, built differently: it uses the owner's own Claude
API key and stages the same pending proposals as MCP. See
[ADR 0012](adr/0012-import-with-the-owners-claude-key.md).

## Legacy removal and storage compatibility

The owner's removal request supersedes ADR 0006's retained legacy endpoints and
combined export; see [ADR 0007](adr/0007-remove-legacy-accounting.md). Legacy
accounting routes, domain types, UI, contracts, and fixtures are removed. Export
schema 2 contains monthly sheets, monthly proposals, settings, and audit. It omits
private provider state and retired aggregate fields.

Existing PostgreSQL owner documents still decode with monthly sheets and
recurrence intact. Unknown aggregate fields remain opaque JSON and round-trip
through later writes. The implementation neither converts legacy postings nor
deletes stored legacy fields. Historical ADRs are kept as history.

## Primary references

- [Claude: custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
- [Claude: building custom connectors](https://support.anthropic.com/en/articles/11503834-building-custom-connectors-via-remote-mcp-servers)
- [Supabase OAuth setup and consent](https://supabase.com/docs/guides/auth/oauth-server/getting-started)
- [Supabase MCP authentication](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)
- [Supabase token audience hooks](https://supabase.com/docs/guides/auth/oauth-server/token-security)
- [Official Go MCP SDK](https://github.com/modelcontextprotocol/go-sdk)

# ADR 0018: Google is the only way in

Status: Accepted by the user, 2027-01-01. Extends [ADR 0004](0004-first-hosted-version.md).

## Context

The owner signs in with Google through Supabase Auth, but Go accepted any Supabase session of the owner. If Supabase also offered a password, an emailed code or a password reset, each was a second way in that depended on one dashboard setting. There was also no way to end a session on a lost phone from Folio.

## Decision

- In Supabase Auth, Google is the only provider that is on. Email sign-in and sign-ups are off.
- Go checks this too. `/api/v1` accepts an owner token only when its `amr` claim has the method `oauth`, which Supabase records at sign-in and keeps when it refreshes the session. A token without the claim is refused, so a change in Supabase's tokens locks the owner out instead of letting someone in.
- `/mcp` does not use this rule. It already needs the registered client, its own audience and scope, and Supabase gives those tokens a different method.
- The menu has "Sign out other devices". It ends every session except the current one, Claude's connection included, because Supabase has no narrower choice. Folio says so before it does it.

## Consequences

`oauth` means any social provider, not Google by name. Turning on a second provider in Supabase opens a second way in that Go does not stop.

Folio is as safe as the owner's Google account. Losing that account means no sign-in until the owner gets it back or changes the setup in the Supabase dashboard. The dashboard and the database therefore need their own two-step sign-in and a recovery method that does not use the same Google account.

Before turning email sign-in on again, clear any password stored for the owner in Supabase. Go would still refuse the session.

Go verifies tokens without asking Supabase, so an ended session keeps working until its access token expires, up to an hour. When Folio itself cannot be opened, end every session from the Supabase SQL editor:

```sql
DELETE FROM auth.sessions WHERE user_id = '<OWNER_ID>';
```

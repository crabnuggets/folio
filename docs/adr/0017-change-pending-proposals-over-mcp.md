# ADR 0017: Let Claude change pending proposals over MCP

Status: Accepted by the user, 2026-12-29. Extends [ADR 0008](0008-claude-only-assistant-and-amendments.md) and [ADR 0016](0016-reply-to-claude-about-proposals.md).

## Context

ADR 0016 lets the owner tell Claude, inside Folio, what to change about pending proposals. In the Claude app, Claude could only create them. When the owner corrected Claude there, it could do no more than say that a proposal already existed, although it still had the document and the conversation.

## Decision

- Add one tool, `change_pending_monthly_drafts`, that revises, splits and withdraws pending amount proposals of one month. All changes in a call are saved, or none, so a charge moved between two proposals is never in both or in neither. Separate tools for each change could not promise that.
- Claude uses it only when the owner asks. It is marked as destructive, so an assistant can ask for permission first. It cannot accept anything or change the sheet, a recurring item change, or whether an item repeats.
- Every changed proposal is named with the version Claude read, and the call with the sheet version. If the owner changed either since, nothing is saved.
- A revision keeps what the call leaves out. Inside Folio, Claude answers in a fixed shape that repeats every field. Over MCP it chooses the fields, and a forgotten breakdown must not disappear.
- A new proposal in a call must be split from a proposal that the call revises or withdraws, and takes that proposal's source identity with a number. The tool can therefore not propose a rejected or accepted document again. That rule of ADR 0016 stays.
- The same call again returns the first result.

## Consequences

Any Claude chat connected to Folio can now change or withdraw pending proposals, including ones the owner edited, not only add them. Totals are unaffected, withdrawn proposals are kept as rejected, and every change is in the audit trail. An existing connection gets the tool without a new consent, because the permission is the same; the consent page now says that Claude can change and withdraw proposals.

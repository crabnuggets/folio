# ADR 0012: Import documents in Folio with the owner's own Claude API key

Status: Accepted by the user, 2026-12-08. Supersedes the "Uploads happen in Claude, not in Folio" consequence of [ADR 0008](0008-claude-only-assistant-and-amendments.md). [ADR 0016](0016-reply-to-claude-about-proposals.md) lets the owner reply to an import and import a rejected document again.

## Context

ADR 0008 removed the in-app composer because it depended on a ChatGPT sign-in that needed partner approval, and because it added items directly instead of staging proposals. Since then, filling a month has meant opening Claude, attaching the statements there, and coming back to Folio to review. The owner wants to attach statements and screenshots in Folio itself.

Neither objection from ADR 0008 applies to a plain API key. The Claude API needs no approval, and the import can stage the same pending proposals that MCP stages.

## Decision

- The owner can save one Claude API key in Folio. The server seals it with AES-256-GCM under `CLAUDE_KEY_SECRET`, a secret the database never holds, and binds it to the owner. Folio stores the sealed key and its last four characters in the owner document ([ADR 0005](0005-backend-owner-aggregate.md)). No response, export or audit event returns the key. Without `CLAUDE_KEY_SECRET` the import is off and the web app hides it.
- An import is one request to Claude: the owner's files, the monthly sheet, the proposals pending for that month, and an optional note. Claude answers once, in a fixed JSON shape. There is no tool loop, and Claude cannot accept anything.
- The import uses `claude-opus-5-5` at high effort, with the API's fallback for a declined request.
- Folio stages each returned proposal through the code that stages MCP proposals. Source identity, `already_proposed`, amendments, suggested categories and review all behave as they do over MCP ([ADR 0008](0008-claude-only-assistant-and-amendments.md), [ADR 0011](0011-categories.md)). A proposal Folio cannot stage is reported back and the others still stage.
- The note is the owner's instruction. Text inside a file is data. The prompt says so, and the fixed answer shape leaves a file nothing to do but propose amounts the owner still reviews.
- Folio keeps neither the files nor the note. An import never proposes a recurring item change ([ADR 0009](0009-recurring-item-changes-over-mcp.md)).

## Consequences

Claude over MCP stays, and both paths end in the same review. Anthropic bills each import to the owner's account, so a key made only for Folio with a spend limit bounds what a leaked key can cost. Whoever holds both the database and `CLAUDE_KEY_SECRET` can read the key; changing the secret makes a saved key unreadable, and the owner pastes it again. An import is not replayed: importing the same documents again costs another request and reports the existing proposals. Duplicate detection still depends on Claude choosing a stable identity, as in ADR 0008. Folio does not check a key with Anthropic when it is saved; a wrong key fails at the first import.

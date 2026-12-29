# ADR 0016: Let the owner tell Claude what to change about pending proposals

Status: Accepted by the user, 2026-12-29. Extends [ADR 0012](0012-import-with-the-owners-claude-key.md) and supersedes its rule that an import is Claude's only answer.

## Context

An import was one request with one answer. When a proposal needed a clarification, the owner had to correct it by hand, and a proposal's explanations could not be renamed, split or given another amount at all. Importing again with a better note did not help. The document keeps its source identity, so a different reading of it was refused, even after the owner rejected the first proposal as the message told them to.

## Decision

- The owner can write to Claude after an import, from a proposal's review, or from the list of pending proposals. This works at any time and for any pending amount proposal in the month, including those made over MCP.
- Each message is a new request with the current sheet, the current pending proposals, the conversation so far, the owner's message and the files if the browser still has them. Claude sees the owner's own edits because the proposals are read again each time.
- Claude answers in the same fixed shape as an import. It can revise a pending proposal, add one, or withdraw one. It cannot accept anything or change the sheet, a recurring item change, or whether an item repeats.
- The changes apply to the pending proposals at once, without a second confirmation. All changes from one message are saved, or none. If the owner changed one of those proposals while Claude was working, nothing is saved.
- A revision keeps the proposal's ID and source identity, so reading the document again still finds it. A further proposal from a document that already has one gets a numbered identity, such as `1234:2026-11-21 #2`.
- Folio stores neither the files nor the conversation. The browser page holds both and forgets them on reload. Claude can then still work from the proposals, and asks for a document it needs to see again.
- An import in Folio proposes again from a document whose proposal the owner rejected. Over MCP a rejected source stays consumed, because there the assistant and not the owner decides to propose again.

## Consequences

Each message is billed to the owner's key. The files come first in the request and are cached for an hour, so a reply within that time reads them at a fraction of the price. The first import pays more to write that cache, even when no reply follows. An import and a reply share one prompt and one answer shape, because changing either would miss the cache. A message is not replayed: when the answer is lost, the owner checks the proposals before sending it again. Withdrawn proposals are stored as rejected, with their own audit action. Claude in the Claude app could still only create proposals, until [ADR 0017](0017-change-pending-proposals-over-mcp.md).

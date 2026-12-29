import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, UncertainError, type ApiClient, type S } from '../lib/api';
import { formatMoney, formatMonth } from '../lib/money';
import { useClosing } from '../lib/motion';
import { Dialog } from '../components/Dialog';
import { FilePicker, forRequest, type Picked } from './FilePicker';
import { count, importStatusKey, needsKey, sentence } from './claude';
import type { Sheet } from './shared';

type Draft = S['MonthlyDraft'];
type Entry = { from: 'owner' | 'claude'; text: string; about?: string; changes?: S['ProposalChange'][] };
/** One month's conversation with Claude, and the files Claude can look at again. It lives only in this page:
 * Folio stores neither, and a reload forgets both. */
export type Chat = { files: Picked[]; log: Entry[]; message: string };
export type OnChat = (update: (chat: Chat) => Chat) => void;
export const emptyChat: Chat = { files: [], log: [], message: '' };

/** What a change did, next to the proposal as it is now. */
function describe({ outcome, before, draft }: S['ProposalChange'], sheet: Sheet) {
  if (outcome === 'withdrawn') return 'Withdrawn';
  if (outcome === 'created' || !before) return draft.amendment ? 'New, for an item you already entered' : 'New proposal';
  const key = (part: S['MonthlyExplanation']) => JSON.stringify([part.name, part.amount_minor, part.category_id ?? '']);
  const missing = (from: Draft, other: Draft) => { const rest = other.explanations.map(key); return from.explanations.filter(part => { const at = rest.indexOf(key(part)); if (at >= 0) rest.splice(at, 1); return at < 0; }).length; };
  const explained = Math.max(missing(before, draft), missing(draft, before));
  const parts = [
    before.name !== draft.name && `renamed from ${before.name}`,
    before.amount_minor !== draft.amount_minor && `was ${before.amount_minor == null ? 'blank' : formatMoney(before.amount_minor, sheet.currency, sheet.currency_exponent)}`,
    before.section_id !== draft.section_id && `moved to ${sheet.sections.find(section => section.id === draft.section_id)?.name}`,
    explained > 0 && `${count(explained, 'explanation')} changed`,
    before.category_id !== draft.category_id && 'category changed',
    before.note !== draft.note && 'note changed',
  ].filter(Boolean);
  return parts.length ? `Updated, ${parts.join(', ')}` : 'Updated';
}

/** The conversation from one point on, with a box for the next message. Claude's changes apply to the pending proposals at once. */
export function Replies({ api, sheet, chat, onChat, since = 0, about, note, onBusy, onKey, onClose }: {
  api: ApiClient; sheet: Sheet; chat: Chat; onChat: OnChat; since?: number; about?: Draft; note: string;
  onBusy(busy: boolean): void; onKey(): void; onClose(): void;
}) {
  const id = useId();
  const closing = useClosing();
  const client = useQueryClient();
  const [sending, setSending] = useState<AbortController>();
  const [error, setError] = useState<unknown>();
  const [focus, setFocus] = useState(about);
  const last = useRef<HTMLLIElement>(null);
  useEffect(() => () => sending?.abort(), [sending]);
  const entries = chat.log.slice(since);
  useEffect(() => { if (entries.length) last.current?.scrollIntoView?.({ block: 'center' }); }, [entries.length, Boolean(sending)]);
  // A reopened conversation is for writing the next message, so go to the box. After an import the result comes first.
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (since) return;
    // The dialog moves focus to its first button when it opens, which is after this.
    const frame = requestAnimationFrame(() => { box.current?.focus({ preventScroll: true }); box.current?.scrollIntoView?.({ block: 'center' }); });
    return () => cancelAnimationFrame(frame);
  }, []);
  const message = chat.message.trim();
  const send = async () => {
    const cancel = new AbortController();
    setSending(cancel); setError(undefined); onBusy(true);
    try {
      const answer = await api.replyToProposals(sheet.month, {
        message, draft_id: focus?.id ?? '', files: forRequest(chat.files),
        conversation: chat.log.slice(-20).map(entry => ({ from: entry.from, text: entry.about ? `About ${entry.about}: ${entry.text}` : entry.text })),
      }, cancel.signal);
      if (cancel.signal.aborted) return;
      onChat(previous => ({ ...previous, message: '', log: [...previous.log, { from: 'owner', text: message, about: focus?.name }, { from: 'claude', text: answer.reply, changes: answer.changes }] }));
      const own = answer.changes.find(change => change.draft.id === focus?.id);
      if (own) setFocus(own.outcome === 'withdrawn' ? undefined : own.draft);
    } catch (failure) {
      if (!cancel.signal.aborted) setError(failure);
      if (failure instanceof ApiError && failure.code === 'DRAFT_RESOLVED') setFocus(undefined);
      if (failure instanceof ApiError && (failure.code === 'CLAUDE_KEY_MISSING' || failure.code === 'IMPORT_UNAVAILABLE')) void client.invalidateQueries({ queryKey: importStatusKey });
    } finally {
      // Changes may have been saved even when the answer was lost or cancelled.
      void client.invalidateQueries({ queryKey: ['monthly-drafts', sheet.month] });
      setSending(undefined); onBusy(false);
    }
  };
  return <>
    <ol className="chat" role="log" aria-label="Conversation with Claude">
      {entries.map((entry, index) => <li key={index} ref={!sending && index === entries.length - 1 ? last : undefined} className={`chat-${entry.from}`}>
        <small>{entry.from === 'claude' ? 'Claude' : entry.about ? `You, about ${entry.about}` : 'You'}</small>
        <p>{entry.text}</p>
        {entry.changes && entry.changes.length > 0 && <ul className="draft-list import-proposals" aria-label="Changed proposals">{entry.changes.map((change, at) => <li key={at}>
          <span className="draft-main"><span className="draft-name">{change.draft.name}</span><small>{describe(change, sheet)}</small></span>
          <span className={`draft-amount${change.outcome === 'withdrawn' ? ' is-withdrawn' : ''}`}>{change.draft.amount_minor == null ? 'Blank' : formatMoney(change.draft.amount_minor, sheet.currency, sheet.currency_exponent)}</span>
        </li>)}</ul>}
        {entry.changes?.length === 0 && <small>No proposal changed.</small>}
      </li>)}
      {sending && <><li className="chat-owner"><small>{focus ? `You, about ${focus.name}` : 'You'}</small><p>{message}</p></li>
        <li ref={last} className="chat-claude is-working"><small>Claude</small><p>Working on it. This can take a minute or more.</p></li></>}
    </ol>
    <form id={`${id}-form`} className="import-form chat-form" onSubmit={event => { event.preventDefault(); if (message && !sending) void send(); }}>
      {!sending && <>
        <div className="field"><label htmlFor={`${id}-message`}>{entries.length ? 'Reply to Claude' : 'Tell Claude what to change'}</label>
          <textarea ref={box} id={`${id}-message`} rows={3} maxLength={2000} value={chat.message} onChange={event => { const value = event.target.value; onChat(previous => ({ ...previous, message: value })); }} />
          <small>{focus ? `You are asking about ${focus.name}. Claude can change the other proposals too if you ask.` : 'Correct, split, merge or drop proposals, or answer a question from Claude. Changes apply to the proposals at once.'}</small></div>
        <FilePicker disabled={closing} files={chat.files} onChange={files => onChat(previous => ({ ...previous, files }))} label="Files Claude can see" hint={chat.files.length ? 'Sent again with each message. Folio forgets them when you reload.' : 'Attach a document if Claude needs to see it.'} />
      </>}
      {error != null && <div className="notice is-error" role="alert"><p>{error instanceof UncertainError ? 'Folio lost contact before Claude answered. Check the pending proposals before you send this again.' : sentence(error)}</p>{needsKey(error) && <button type="button" className="quiet" onClick={onKey}>Replace key</button>}</div>}
    </form>
    <div className="dialog-footer"><p className="dialog-footer-note">{sending ? 'Keep Folio open until this finishes.' : note}</p>
      {sending ? <button type="button" className="quiet" onClick={() => sending.abort()}>Cancel</button> : <>
        <button type="button" className={message ? 'quiet' : 'primary'} onClick={onClose}>Done</button>
        <button type="submit" form={`${id}-form`} className={message ? 'primary' : 'quiet'} disabled={!message}>Send</button></>}</div>
  </>;
}

/** Reopens the conversation about a month's pending proposals, at any time and for proposals from anywhere. */
export function AskClaude({ api, sheet, status, chat, onChat, about, onKey, onClose }: { api: ApiClient; sheet: Sheet; status: S['ImportStatus']; chat: Chat; onChat: OnChat; about?: Draft; onKey(): void; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  const subtitle = `Claude changes the pending proposals for ${formatMonth(sheet.month)}. Totals change only when you accept one.`;
  if (!status.key) return <Dialog title="Tell Claude what to change" subtitle={subtitle} onClose={onClose}>
    <p className="import-tip">This uses your own Claude API key. Add it once, and Folio keeps it encrypted.</p>
    <div className="dialog-footer"><button type="button" className="quiet" onClick={onClose}>Cancel</button><button type="button" className="primary" onClick={onKey}>Add Claude API key</button></div>
  </Dialog>;
  return <Dialog title={`Proposals for ${formatMonth(sheet.month)}`} subtitle={subtitle} onClose={onClose} locked={busy}>
    <Replies api={api} sheet={sheet} chat={chat} onChat={onChat} about={about} note={`Uses your Claude API key ending ${status.key.last4}.`} onBusy={setBusy} onKey={onKey} onClose={onClose} />
  </Dialog>;
}

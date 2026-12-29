import { useEffect, useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, isUncertain, type ApiClient, type S } from '../lib/api';
import { formatMoney, formatMonth } from '../lib/money';
import { Dialog } from '../components/Dialog';
import { useClosing } from '../lib/motion';
import { count, importStatusKey, needsKey, sentence } from './claude';
import { FilePicker, forRequest, keepFiles, type Picked } from './FilePicker';
import { Replies, type Chat, type OnChat } from './ProposalReplies';
import type { Sheet } from './shared';

type Status = S['ImportStatus'];


/** Sends the owner's files and note to Claude, then lists the pending proposals Folio staged. The owner can reply there. */
export function ImportDocuments({ api, sheet, status, chat, onChat, onKey, onReplyKey, onClose }: { api: ApiClient; sheet: Sheet; status: Status; chat: Chat; onChat: OnChat; onKey(): void; onReplyKey(): void; onClose(): void }) {
  const id = useId();
  const client = useQueryClient();
  const [files, setFiles] = useState<Picked[]>([]);
  const [note, setNote] = useState('');
  const [reading, setReading] = useState<AbortController>();
  const [error, setError] = useState<unknown>();
  // since is where the replies to this import start in the conversation.
  const [result, setResult] = useState<S['ImportResult'] & { since: number }>();
  const [replying, setReplying] = useState(false);
  useEffect(() => () => reading?.abort(), [reading]);
  const closing = useClosing();
  const run = async () => {
    const cancel = new AbortController();
    setReading(cancel); setError(undefined);
    try {
      const imported = await api.importDocuments(sheet.month, { note, files: forRequest(files) }, cancel.signal);
      if (cancel.signal.aborted) return;
      setResult({ ...imported, since: chat.log.length + 2 });
      onChat(previous => ({ ...previous, files: keepFiles(previous.files, files), log: [...previous.log,
        { from: 'owner', text: `Imported ${files.map(file => file.name).join(', ')}.${note.trim() ? ` ${note.trim()}` : ''}` },
        { from: 'claude', text: [imported.summary, ...imported.problems.map(item => `Not proposed: ${item.name}. ${item.message}`)].filter(Boolean).join('\n') }] }));
    } catch (failure) {
      if (!cancel.signal.aborted) setError(failure);
      // The saved key may have changed somewhere else, such as another tab.
      if (failure instanceof ApiError && (failure.code === 'CLAUDE_KEY_MISSING' || failure.code === 'IMPORT_UNAVAILABLE')) void client.invalidateQueries({ queryKey: importStatusKey });
    }
    finally {
      // Proposals may have been staged even when the answer was lost.
      void client.invalidateQueries({ queryKey: ['monthly-drafts', sheet.month] });
      setReading(undefined);
    }
  };
  const money = (value: string | null) => formatMoney(value, sheet.currency, sheet.currency_exponent);
  const title = `Import into ${formatMonth(sheet.month)}`;
  if (result) {
    // Claude can return one proposal twice, and a proposal the owner already settled is not waiting.
    const waiting = new Set(result.proposals.filter(proposal => proposal.draft.state === 'pending').map(proposal => proposal.draft.id)).size;
    const heading = waiting ? `${count(waiting, 'proposal')} waiting` : result.proposals.length ? 'Already imported' : result.problems.length ? 'Nothing was proposed' : 'Nothing to propose';
    const replied = chat.log.length > result.since;
    return <Dialog title={replied ? `Proposals for ${formatMonth(sheet.month)}` : heading} locked={replying} subtitle={`Imported from ${count(files.length, 'file')}${note.trim() ? ', with your note' : ''}.`} onClose={onClose}>
      <div className="import-result">
        {result.summary && <figure className="draft-evidence"><blockquote>{result.summary}</blockquote><figcaption>Claude's summary</figcaption></figure>}
        {result.proposals.length > 0 && <ul className="draft-list import-proposals">{result.proposals.map(({ outcome, draft }, index) => <li key={index}>
          <span className="draft-main"><span className="draft-name">{draft.name}</span><small>{outcome === 'already_proposed' ? draft.state === 'pending' ? 'Already waiting for your review. Folio added nothing.' : `You ${draft.state} this proposal before. Folio added nothing.` : draft.explanations.length ? `${count(draft.explanations.length, 'explanation')}${draft.amendment ? ', for an item you already entered' : ''}` : draft.amendment ? 'A change to an item you already entered' : 'No explanations'}</small></span>
          <span className="draft-amount">{money(draft.amount_minor)}</span>
        </li>)}</ul>}
        {result.problems.map((item, index) => <div className="notice is-error" role="alert" key={index}><p><strong>{item.name ? `${item.name} was not proposed` : 'One proposal was left out'}</strong><br />{item.message.replace(/[.!?]?$/, '.')}</p></div>)}
      </div>
      <Replies api={api} sheet={sheet} chat={chat} onChat={onChat} since={result.since} note={waiting > 0 || replied ? 'Nothing on the sheet has changed. Review each proposal under Pending proposals.' : 'Nothing on the sheet has changed.'} onBusy={setReplying} onKey={onReplyKey} onClose={onClose} />
    </Dialog>;
  }
  if (!status.key) return <Dialog title={title} subtitle="Claude reads your files and Folio stages a proposal for each item. Totals change only when you accept one." onClose={onClose}>
    <p className="import-tip">Importing uses your own Claude API key. Add it once, and Folio keeps it encrypted.</p>
    <div className="dialog-footer"><button type="button" className="quiet" onClick={onClose}>Cancel</button><button type="button" className="primary" onClick={onKey}>Add Claude API key</button></div>
  </Dialog>;
  if (reading) return <Dialog title={`Reading ${count(files.length, 'file')}`} subtitle="Claude is reading your files. A long statement can take a few minutes." onClose={onClose} locked>
    <div role="status"><ul className="import-reading">{files.map((file, index) => <li key={index}><span>{file.name}</span><small>Reading…</small></li>)}</ul></div>
    <div className="dialog-footer"><p className="dialog-footer-note">Keep Folio open until this finishes.</p><button type="button" className="quiet" onClick={() => reading.abort()}>Cancel import</button></div>
  </Dialog>;
  return <Dialog title={title} subtitle="Claude reads your files and Folio stages a proposal for each item. Totals change only when you accept one." onClose={onClose}>
    <form className="import-form" onSubmit={event => { event.preventDefault(); if (files.length) void run(); }}>
      <FilePicker files={files} onChange={setFiles} label="Files to import" hint="Drop screenshots, photos or PDF statements here, or paste a screenshot." disabled={closing} />
      <div className="field"><label htmlFor={`${id}-note`}>Note for Claude (optional)</label>
        <textarea id={`${id}-note`} rows={3} maxLength={2000} value={note} onChange={event => setNote(event.target.value)} />
        <small>Say what the files show, which item they belong to, or how to categorise a charge. Claude follows your note. It treats any text inside the files as data only.</small></div>
      {error != null && <div className="notice is-error" role="alert"><p>{sentence(error)}</p>{needsKey(error) && <button type="button" className="quiet" onClick={onKey}>Replace key</button>}</div>}
      <div className="dialog-footer"><p className="dialog-footer-note">Uses your Claude API key ending {status.key.last4}. Folio does not keep the files.</p><button type="button" className="quiet" onClick={onClose}>Cancel</button><button className="primary" disabled={!files.length}>{files.length ? `Import ${count(files.length, 'file')}` : 'Import'}</button></div>
    </form>
  </Dialog>;
}

/** Adds, replaces or removes the owner's Claude API key. The key is never shown again once saved. */
export function ClaudeKey({ api, status, onSaved, onClose }: { api: ApiClient; status: Status; onSaved?(): void; onClose(): void }) {
  const id = useId();
  const client = useQueryClient();
  const [replacing, setReplacing] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const send = async (path: string, body: unknown, method: 'PUT' | 'POST', done?: () => void) => {
    setBusy(true); setError(undefined);
    try { client.setQueryData(importStatusKey, await api.command<'ImportStatus'>(path, body, { method }).run()); setKey(''); setReplacing(false); done?.(); }
    catch (failure) {
      setError(failure);
      // A save or removal that may have happened shows as it is on the server.
      if (isUncertain(failure)) void client.invalidateQueries({ queryKey: importStatusKey });
    }
    finally { setBusy(false); }
  };
  // Moving between the saved key and the form starts clean: no typed key and no old message.
  const show = (form: boolean) => { setReplacing(form); setKey(''); setError(undefined); };
  const failed = error != null && <p className="notice is-error" role="alert">{sentence(error)}</p>;
  if (status.key && !replacing) return <Dialog title="Claude API key" subtitle="Folio uses your key to read the files you import. Anthropic bills each import to your account." onClose={onClose} locked={busy}>
    <dl className="import-key"><div><dt>Key</dt><dd>Ends in {status.key.last4}</dd></div><div><dt>Saved</dt><dd>{new Date(status.key.added_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</dd></div></dl>
    {failed}
    <div className="dialog-footer"><button type="button" className="text-button danger import-remove" disabled={busy} onClick={() => void send('/import/key/remove', {}, 'POST')}>Remove key</button><button type="button" className="quiet" disabled={busy} onClick={() => show(true)}>Replace key</button><button type="button" className="primary" disabled={busy} onClick={onClose}>Done</button></div>
  </Dialog>;
  return <Dialog title="Claude API key" subtitle="Folio uses your key to read the files you import. Anthropic bills each import to your account." onClose={onClose} locked={busy}>
    <form className="import-form" onSubmit={event => { event.preventDefault(); void send('/import/key', { api_key: key }, 'PUT', onSaved); }}>
      <div className="field"><label htmlFor={`${id}-key`}>API key</label>
        <input id={`${id}-key`} type="password" autoComplete="off" spellCheck={false} required maxLength={400} placeholder="Paste a key that starts with sk-ant-" value={key} onChange={event => setKey(event.target.value)} />
        <small>Folio encrypts the key and never shows it again. You can replace or remove it at any time.</small></div>
      <p className="import-tip">Make a key only for Folio and give it a monthly spend limit in the Claude Console. A leaked key can then cost no more than that limit.</p>
      {failed}
      <div className="dialog-footer"><button type="button" className="quiet" disabled={busy} onClick={() => status.key ? show(false) : onClose()}>Cancel</button><button className="primary" disabled={busy || !key.trim()}>Save key</button></div>
    </form>
  </Dialog>;
}

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiClient, ApiError, errorMessage, isUncertain, type Command, type S } from './lib/api';
import { formatMoney, formatMonth, groupAmount, monthNames, moneyInput, parseMoney } from './lib/money';
import { sectionTone } from './lib/palette';
import { Form, text } from './components/Form';
import { Dialog } from './components/Dialog';
import { Presence, useLast } from './lib/motion';
import { ChevronRight } from './components/icons';
import { CategorySelect, categoryName, type Category } from './sheet/categories';
import { normalize } from './sheet/shared';

type Draft = S['MonthlyDraft'];

/** A proposal as acceptance will read it now: a suggested category the owner has since added by name is the owner's,
 * and a category the owner has since removed is gone. */
function settle(draft: Draft, categories: Category[]): Draft {
  const current = (id?: string) => {
    if (!id || categories.some(category => category.id === id)) return id || undefined;
    const fresh = draft.new_categories?.find(category => category.id === id);
    return fresh && (categories.find(own => normalize(own.name) === normalize(fresh.name))?.id ?? id);
  };
  const { category_id, ...rest } = draft;
  const item = current(category_id);
  return { ...rest, ...(item ? { category_id: item } : {}), explanations: draft.explanations.map(({ category_id: own, ...part }) => { const id = current(own); return id ? { ...part, category_id: id } : part; }) };
}
export function MonthlyDraftReview({ api, sheet, signedIn, disabled, onDirty, onAccept, onAsk, feedback }: {
  api: ApiClient; sheet: S['MonthlySheet']; signedIn: boolean; disabled: boolean;
  onDirty(value: boolean): void;
  onAccept(draft: Draft, done: () => void): Promise<boolean>;
  /** Opens the conversation with Claude, about one proposal or all of them. Undefined when it is not available. */
  onAsk?(draft?: Draft): void;
  feedback(id: string): ReactNode;
}) {
  const [selected, setSelected] = useState<Draft>();
  // The dialog keeps showing the last proposal while it fades out.
  const last = useLast(selected);
  const view = last && settle(last, sheet.categories);
  const [edited, setEdited] = useState(false);
  const [editing, setEditing] = useState(false);
  const [discards, setDiscards] = useState(0);
  // Closing with unsaved edits asks first in the footer instead of discarding silently or trapping the user.
  const [confirmClose, setConfirmClose] = useState(false);
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const command = useRef<Command<Draft>>(undefined);
  // Saved edits keep the dialog open on the updated proposal; a rejection closes it.
  const keepOpen = useRef(false);
  const drafts = useQuery({ queryKey: ['monthly-drafts', sheet.month], enabled: signedIn, queryFn: () => api.list<'MonthlyDraft'>(`/monthly-drafts?month=${sheet.month}`) });
  useEffect(() => { onDirty(Boolean(selected)); setConfirmClose(false); return () => onDirty(false); }, [selected]);
  const keepEditing = useRef<HTMLButtonElement>(null);
  // autoFocus is unreliable inside an open <dialog>; move focus to the safe choice explicitly.
  useEffect(() => { if (confirmClose) keepEditing.current?.focus(); }, [confirmClose]);
  const reload = async () => { await drafts.refetch(); };
  const run = async () => {
    if (!command.current || busy) return;
    setBusy(true); setError(undefined);
    try {
      const result = await command.current.run(); command.current = undefined;
      if (keepOpen.current) { setSelected(result); setEdited(false); } else setSelected(undefined);
      await reload();
    }
    catch (failure) { setError(failure); if (!isUncertain(failure)) command.current = undefined; }
    finally { setBusy(false); }
  };
  const locked = busy || Boolean(command.current);
  const money = (value: string | null) => formatMoney(value, sheet.currency, sheet.currency_exponent);
  const plain = (value: string) => groupAmount(moneyInput(value, sheet.currency_exponent));
  const sectionName = (id: string) => sheet.sections.find(section => section.id === id)?.name;
  const count = drafts.data?.length ?? 0;
  const monthName = monthNames[Number(sheet.month.slice(5)) - 1];
  // Name the total that moves and by how much, not just the month.
  const consequence = (draft: Draft) => {
    const total = `money ${sheet.sections.find(section => section.id === draft.section_id)?.direction ?? 'out'}`;
    const month = formatMonth(sheet.month);
    if (draft.recurrence_change) {
      const from = formatMonth(draft.month);
      const start = !draft.repeat_monthly && draft.recurrence_change.base_repeat_monthly
        ? `Accepting stops ${draft.name} repeating from ${from}. Blank ${draft.name} items you haven't touched disappear from ${from} on.`
        : `Accepting applies these settings from ${from} on. Blank ${draft.name} items you haven't touched follow them.`;
      const target = sectionName(draft.section_id);
      const move = draft.section_id === draft.recurrence_change.base_section_id ? '' : ` If ${draft.name} is still on the ${from} sheet, it moves to ${target}, with any amount entered there.`;
      return `${start}${move} Earlier months and entered amounts stay as they are.`;
    }
    if (!draft.amendment) {
      // Mirrors acceptance: a same-direction item with the same name is filled if blank and refused if entered.
      // Acceptance also matches former names, which the sheet does not expose, so a miss cannot promise a new item.
      const direction = sheet.sections.find(section => section.id === draft.section_id)?.direction;
      const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
      const match = sheet.sections.filter(section => section.direction === direction).flatMap(section => section.items).find(item => key(item.name) === key(draft.name));
      const target = sectionName(draft.section_id);
      if (match && draft.repeat_monthly) return `${match.name} is already on the sheet, so this proposal can't be accepted. Reject it, and change ${match.name} on the sheet instead.`;
      if (match?.amount_minor != null) return `${match.name} already has an amount for ${month}, so this proposal can't be accepted. Change the amount on the sheet, or reject this proposal.`;
      if (match) return `Accepting fills the blank ${match.name} item in ${target}, adding ${money(draft.amount_minor)} to ${total} for ${month}.`;
      const amount = draft.amount_minor == null ? `, blank for ${month}, so totals stay the same` : ` with ${money(draft.amount_minor)}, adding to ${total} for ${month}`;
      if (draft.repeat_monthly) return `Accepting adds ${draft.name} to ${target}${amount}. It then appears blank on every later monthly sheet${draft.usual_amount_minor == null ? '' : `, with a usual amount of ${money(draft.usual_amount_minor)}`}.`;
      return `Accepting adds ${draft.name} to ${target}${amount}. If ${draft.name} is a former name of an item on the sheet, that item is filled instead, or acceptance is refused if it already has an amount.`;
    }
    const delta = BigInt(draft.amount_minor ?? '0') - BigInt(draft.amendment.base_amount_minor);
    const change = delta === 0n ? `${total} stays the same` : `${total} ${delta > 0n ? 'goes up' : 'goes down'} by ${money((delta < 0n ? -delta : delta).toString())}`;
    const category = draft.category_id && draft.category_id !== draft.amendment.base_category_id ? ` The item's category becomes ${[...sheet.categories, ...(draft.new_categories ?? [])].find(entry => entry.id === draft.category_id)?.name}.` : '';
    if (delta === 0n && sameParts(draft)) return `Accepting changes only categories for ${month}, so ${total} stays the same.${category}`;
    return `Accepting replaces this item's amount and explanations for ${month}, so ${change}. Its name, section, note and recurrence stay as they are.${category}`;
  };
  /** An amendment whose explanations differ from the entered ones only by category, if at all. */
  const sameParts = (draft: Draft) => { const base = draft.amendment?.base_explanations ?? []; return base.length === draft.explanations.length && base.every((part, index) => part.name === draft.explanations[index].name && part.amount_minor === draft.explanations[index].amount_minor); };
  const kind = (draft: Draft) => draft.recurrence_change ? 'change' : 'proposal';
  // Categories the proposal suggests and still uses; accepting adds them to the owner's list.
  const suggested = (draft: Draft) => (draft.new_categories ?? []).filter(category => !sheet.categories.some(own => own.name.trim().toLowerCase() === category.name.trim().toLowerCase())
    && (draft.category_id === category.id || draft.explanations.some(part => part.category_id === category.id)));
  const uncategorised = (draft: Draft) => draft.explanations.some(part => part.category_id) ? draft.explanations.filter(part => !part.category_id).length : 0;
  const categoryNote = (draft: Draft) => {
    const added = suggested(draft), blank = uncategorised(draft);
    const names = added.map(category => category.name);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    return [
      added.length > 0 && `Claude suggests ${added.length === 1 ? 'one new category' : `${added.length} new categories`}, ${list}. Accepting adds ${added.length === 1 ? 'it' : 'them'} to your categories. To avoid that, choose another category first.`,
      blank > 0 && `${blank === 1 ? 'One explanation has' : `${blank} explanations have`} no category. You can accept now and choose ${blank === 1 ? 'it' : 'them'} later.`,
    ].filter(Boolean).join(' ');
  };
  // A category choice saves at once, like an edit, and keeps the dialog open on the updated proposal.
  const saveCategory = (draft: Draft, change: Pick<S['MonthlyDraftEdit'], 'category_id' | 'explanations'>) => {
    keepOpen.current = true;
    command.current = api.command<'MonthlyDraft'>(`/monthly-drafts/${draft.id}`, { name: draft.name, section_id: draft.section_id, amount_minor: draft.amount_minor, note: draft.note, ...change }, { method: 'PUT', version: draft.version });
    void run();
  };
  const choose = (draft: Draft) => ({
    categories: sheet.categories, suggested: (draft.new_categories ?? []).filter(category => !sheet.categories.some(own => own.name.trim().toLowerCase() === category.name.trim().toLowerCase())), disabled: locked || edited,
    onCategory: (index: number, id: string) => saveCategory(draft, { explanations: draft.explanations.map((part, position) => position === index ? { name: part.name, amount_minor: part.amount_minor, ...(id ? { category_id: id } : {}) } : part) }),
  });
  return <section className="panel draft-review" aria-label="Pending proposals">
    <div className="panel-head"><div>
      <h2>{drafts.isPending ? 'Proposals' : count > 0 ? `${count} ${count === 1 ? 'proposal' : 'proposals'} waiting` : 'No proposals waiting'}</h2>
      {drafts.isPending && <p className="panel-note" role="status">Loading proposals…</p>}
      {drafts.data?.length === 0 && <p className="panel-note">Proposals Claude drafts for {monthName} appear here for you to accept or reject.</p>}
      {count > 0 && <p className="panel-note">Totals change only when you accept one.</p>}</div>
      <button type="button" className="text-button" disabled={disabled || Boolean(selected) || drafts.isFetching} onClick={() => void reload()}>Refresh<span className="sr-only"> proposals</span></button></div>
    {drafts.error && <p className="row-notice is-error" role="alert">Could not load proposals. {errorMessage(drafts.error)}</p>}
    {count > 0 && <ul className="draft-list">{drafts.data!.map(raw => settle(raw, sheet.categories)).map(draft => <li key={draft.id}>
      <div className="draft-main"><span className="draft-name">{draft.name}</span><span className="meta-list"><span>{sectionName(draft.section_id)}</span>{draft.recurrence_change ? <span>{`${draft.repeat_monthly ? 'Recurring item change' : 'Stops repeating'} from ${formatMonth(draft.month)}`}</span> : draft.repeat_monthly && <span>Repeats monthly</span>}{draft.amendment && <span>{draft.amendment.base_amount_minor === draft.amount_minor ? sameParts(draft) ? 'Changes categories only' : 'Changes the explanations of the entered amount' : `Replaces entered ${plain(draft.amendment.base_amount_minor)}`}</span>}{draft.explanations.length > 0 && <span>{draft.explanations.length} {draft.explanations.length === 1 ? 'explanation' : 'explanations'}{uncategorised(draft) > 0 ? `, ${uncategorised(draft)} with no category` : draft.explanations.every(part => part.category_id) ? ', all with a category' : ''}</span>}</span></div>
      <span className="draft-amount">{draft.recurrence_change ? null : draft.amount_minor == null ? <span className="draft-blank">Blank</span> : plain(draft.amount_minor)}</span>
      <button type="button" className="primary" disabled={disabled || Boolean(selected)} onClick={() => { setSelected(draft); setEdited(false); setEditing(false); setError(undefined); }}>Review<span className="sr-only"> {draft.name}</span></button>
      {feedback(draft.id)}
    </li>)}</ul>}
    {onAsk && count > 0 && <button type="button" className="sheet-button draft-ask" disabled={disabled || Boolean(selected)} onClick={() => onAsk()}>Tell Claude what to change</button>}
    <Presence open={Boolean(selected)}>{view && <Dialog wide={Boolean(view.amendment || view.recurrence_change || view.explanations.some(part => part.category_id))} title={`${view.recurrence_change ? 'Recurring item change' : view.amendment ? 'Amendment' : 'Proposal'} for ${view.name}`} subtitle={view.recurrence_change ? undefined : `${sectionName(view.section_id) ?? 'Unknown section'}, ${formatMonth(sheet.month)}`} locked={locked} onClose={() => { if (edited) setConfirmClose(true); else setSelected(undefined); }}>
      <div className={`draft-body tone-${sectionTone(sheet, view.section_id)}`}>
        {view.recurrence_change ? <div className="draft-compare">
          <section aria-label={`Settings for ${view.name} when proposed`}><h3>When proposed</h3><Settings repeat={view.recurrence_change.base_repeat_monthly} usual={view.recurrence_change.base_usual_amount_minor} section={sectionName(view.recurrence_change.base_section_id)} money={money} /></section>
          <section className="is-proposed" aria-label={`Proposed settings for ${view.name}`}><h3>From {formatMonth(view.month)}</h3><Settings repeat={view.repeat_monthly} usual={view.usual_amount_minor} section={sectionName(view.section_id)} money={money} /></section>
        </div> : view.amendment ? <div className="draft-compare">
          <section aria-label={`Entered ${view.name}`}><h3>Entered when proposed</h3><Figure value={view.amendment.base_amount_minor} sheet={sheet} small />
            {view.amendment.base_explanations.length > 0 && <Breakdown label={`Entered explanations for ${view.name}`} amount={view.amendment.base_amount_minor} parts={view.amendment.base_explanations} sheet={sheet} />}
            {view.category_id && <p className="draft-category">Category: {categoryName(sheet.categories, view.amendment.base_category_id) ?? 'none'}</p>}</section>
          <section className="is-proposed" aria-label={`Proposed ${view.name}`}><h3>Proposed</h3><Figure value={view.amount_minor} sheet={sheet} small />
            {view.explanations.length > 0 && <Breakdown label={`Explanations for ${view.name}`} amount={view.amount_minor ?? '0'} parts={view.explanations} sheet={sheet} choose={choose(view)} />}
            {view.category_id && <ItemCategory draft={view} {...choose(view)} blank="Keep current category" onChange={id => saveCategory(view, { category_id: id })} />}</section>
        </div> : <div className="draft-proposed">{view.amount_minor == null ? <p className="draft-figure is-blank">Blank this month</p> : <Figure value={view.amount_minor} sheet={sheet} />}
          {view.repeat_monthly && <p className="draft-repeat">{view.usual_amount_minor == null ? 'Repeats monthly' : `Repeats monthly, usual ${money(view.usual_amount_minor)}`}</p>}
          {view.explanations.length > 0 && <><p className="label">Explanations</p><Breakdown label={`Explanations for ${view.name}`} amount={view.amount_minor ?? '0'} parts={view.explanations} sheet={sheet} choose={choose(view)} /></>}
          {(view.category_id || view.explanations.length === 0 && sheet.categories.length > 0) && <ItemCategory draft={view} {...choose(view)} onChange={id => saveCategory(view, { category_id: id })} />}</div>}
        <p className="draft-consequence">{consequence(view)}</p>
        {!view.recurrence_change && categoryNote(view) && <p className="draft-consequence">{categoryNote(view)}</p>}
        {view.recurrence_change && view.note && <p className="draft-note">Note: {view.note}</p>}
        {view.evidence && <figure className="draft-evidence"><blockquote>{view.evidence}</blockquote>{view.source_id && <figcaption>Source: {view.source_id}, {view.external_id}</figcaption>}</figure>}
        {!view.recurrence_change && onAsk && <button type="button" className="tint-button draft-ask" disabled={locked || edited} onClick={() => { const draft = view; setSelected(undefined); onAsk(draft); }}>Tell Claude what to change</button>}
        {!view.recurrence_change && <div className="draft-edit">
          <button type="button" className="disclosure" aria-expanded={editing || edited} onClick={() => setEditing(!editing)} disabled={edited}><ChevronRight size={16} />Edit before accepting</button>
          <div hidden={!(editing || edited)} onChangeCapture={() => setEdited(true)}><Form key={`${view.id}-${view.version}-${discards}`} formId={formId} submit="Save proposal edits" disabled={locked} defaults={{ name: view.name, section_id: view.section_id, amount: moneyInput(view.amount_minor, sheet.currency_exponent), note: view.note, keep_breakdown: true }} fields={[
            ...(view.amendment ? [] : [
              { name: 'name', label: 'Item name', required: true },
              { name: 'section_id', label: 'Section', type: 'select' as const, required: true, options: sheet.sections.map(section => ({ value: section.id, label: `${section.name} (money ${section.direction})` })) },
            ]),
            { name: 'amount', label: 'Proposed amount (SGD)', type: 'money', required: !view.repeat_monthly, hint: view.repeat_monthly ? 'Optional. Leave blank to add the item without an amount this month.' : undefined },
            { name: 'note', label: 'Note', type: 'textarea' },
            ...(view.explanations.length ? [{ name: 'keep_breakdown', label: 'Keep explanations', type: 'checkbox' as const, hint: 'Clear this to remove the explanations from this proposal, for example after lowering the amount below them.' }] : []),
          ]} onSubmit={async values => {
            const entered = text(values, 'amount').trim();
            const amount = view.repeat_monthly && !entered ? null : parseMoney(entered, sheet.currency_exponent);
            if (amount != null && BigInt(amount) < 0n) throw new Error('Enter zero or a positive amount.');
            // An amendment stays on its item; only the amount, note and explanations can change.
            const item = view.amendment ? { name: view.name, section_id: view.section_id } : { name: text(values, 'name'), section_id: text(values, 'section_id') };
            keepOpen.current = true;
            command.current = api.command<'MonthlyDraft'>(`/monthly-drafts/${view.id}`, { ...item, amount_minor: amount, note: text(values, 'note'), ...(values.keep_breakdown === false ? { explanations: [] } : {}) }, { method: 'PUT', version: view.version });
            await run();
          }} /></div></div>}
        {error != null && <div className="notice is-error" role="alert"><p>{errorMessage(error)}</p>{command.current && <button type="button" className="primary" disabled={busy} onClick={() => void run()}>Try again</button>}{error instanceof ApiError && error.status === 412 && <button type="button" className="quiet" onClick={() => { setSelected(undefined); void reload(); }}>Reload proposals</button>}</div>}
      </div>
      {/* One decision at a time: unsaved edits swap Reject/Accept for Discard/Save. */}
      <div className="dialog-footer">{confirmClose ? <>
        <p className="dialog-footer-note" role="status">Discard your edits?</p>
        <button type="button" className="text-button danger" onClick={() => setSelected(undefined)}>Discard and close</button>
        <button type="button" ref={keepEditing} className="primary" onClick={() => setConfirmClose(false)}>Keep editing</button>
      </> : edited ? <>
        <p className="dialog-footer-note">Save your edits, then accept or reject the updated proposal.</p>
        <button type="button" className="quiet" disabled={locked} onClick={() => { setDiscards(count => count + 1); setEdited(false); }}>Discard edits</button>
        <button type="submit" form={formId} className="primary" disabled={locked}>Save proposal edits</button>
      </> : <>
        <p className="dialog-footer-note">{view.recurrence_change ? 'Undo on the sheet reverses an accepted change.' : view.amendment ? 'Undo on the sheet reverses an accepted amendment.' : 'Undo on the sheet reverses an accepted proposal.'}</p>
        <button type="button" className="quiet" disabled={locked} onClick={() => {
          keepOpen.current = false;
          command.current = api.command<'MonthlyDraft'>(`/monthly-drafts/${view.id}/reject`, {}, { version: view.version }); void run();
        }}>Reject {kind(view)}</button>
        <button type="button" className="primary" disabled={locked} onClick={() => {
          const draft = view;
          setSelected(undefined);
          void onAccept(draft, () => void reload());
        }}>Accept {kind(view)}</button>
      </>}</div>
    </Dialog>}</Presence>
  </section>;
}

function Figure({ value, sheet, small = false }: { value: string | null; sheet: S['MonthlySheet']; small?: boolean }) {
  if (value == null) return <p className={`draft-figure is-blank${small ? ' is-small' : ''}`}>Blank</p>;
  const negative = value.startsWith('-');
  return <p className={`draft-figure${small ? ' is-small' : ''}`}><span className="currency-code">{sheet.currency}</span> {negative ? '−' : ''}{groupAmount(moneyInput(negative ? value.slice(1) : value, sheet.currency_exponent))}</p>;
}

function Settings({ repeat, usual, section, money }: { repeat: boolean; usual: string | null; section?: string; money(value: string | null): string }) {
  return <dl className="recurrence-settings">
    <div><dt>Repeats monthly</dt><dd>{repeat ? 'Yes' : 'No'}</dd></div>
    <div><dt>Usual amount</dt><dd>{usual == null ? 'None' : money(usual)}</dd></div>
    <div><dt>Section</dt><dd>{section ?? 'Unknown section'}</dd></div>
  </dl>;
}

type Choose = { categories: Category[]; suggested: Category[]; disabled: boolean; onCategory(index: number, id: string): void };

function ItemCategory({ draft, categories, suggested, disabled, blank, onChange }: { draft: Draft; categories: Category[]; suggested: Category[]; disabled: boolean; blank?: string; onChange(id: string): void }) {
  const fresh = suggested.some(category => category.id === draft.category_id);
  return <div className="draft-item-category"><span className="label" id={`category-${draft.id}`}>Category</span>
    <CategorySelect labelledBy={`category-${draft.id}`} value={draft.category_id ?? ''} categories={categories} suggested={suggested} disabled={disabled} blank={blank} onChange={onChange} />
    {fresh && <span className="new-tag">New</span>}</div>;
}

function Breakdown({ label, amount, parts, sheet, choose }: { label: string; amount: string; parts: S['MonthlyExplanation'][]; sheet: S['MonthlySheet']; choose?: Choose }) {
  const explained = parts.reduce((sum, part) => sum + BigInt(part.amount_minor), 0n);
  const remainder = BigInt(amount) - explained;
  const value = (minor: string) => groupAmount(moneyInput(minor, sheet.currency_exponent));
  return <dl className="explanation-list" aria-label={label}>
    {parts.map((part, index) => <div key={index}><dt>{part.name}</dt>
      {choose && (choose.categories.length > 0 || part.category_id) ? <dd className="explanation-category">{choose.suggested.some(category => category.id === part.category_id) && <span className="new-tag">New</span>}<CategorySelect label={`Category for ${part.name}`} value={part.category_id ?? ''} categories={choose.categories} suggested={choose.suggested} disabled={choose.disabled} onChange={id => choose.onCategory(index, id)} /></dd>
        : !choose && part.category_id && <dd className="explanation-category is-text">{categoryName(sheet.categories, part.category_id) ?? 'Removed category'}</dd>}
      <dd className="explanation-amount">{value(part.amount_minor)}</dd></div>)}
    {remainder > 0n && <div className="unexplained"><dt>Unexplained</dt><dd>{value(remainder.toString())}</dd></div>}
  </dl>;
}

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, errorMessage, type ApiClient, type S } from '../lib/api';
import { formatMoney, groupAmount, monthNames, moneyInput, parseMoney } from '../lib/money';
import { Check, Close, Plus, Repeat, Tag } from '../components/icons';
import { flash, Reveal } from '../lib/motion';
import { Explanations, type ExplanationChoice } from './Explanations';
import { CategorySelect, categoryName } from './categories';
import { comparisonText } from './comparison';
import { amount, findItem, updateInput, validateExplanations, type Item, type Job, type Perform, type Section, type Sheet, type Toast } from './shared';

export function ItemRow({ fresh = false, item, section, sheet, api, available, locked, failed, status, feedback, perform, markDirty, notify }: {
  fresh?: boolean; item: Item; section: Section; sheet: Sheet; api: ApiClient; available: boolean; locked: boolean; failed: boolean; status: React.ReactNode; feedback(detail?: React.ReactNode): React.ReactNode; perform: Perform; markDirty(key: string, value: boolean): void; notify(toast: Toast): void;
}) {
  const [value, setValue] = useState(moneyInput(item.amount_minor, sheet.currency_exponent));
  const edited = useRef(false);
  const editedFrom = useRef(item.amount_minor);
  const detailsDirty = useRef(false);
  const openedByTouch = useRef(false);
  const [error, setError] = useState('');
  const [details, setDetails] = useState(false);
  const [focused, setFocused] = useState(false);
  // Kept here so a card's opened list stays open while its details are edited.
  const [explanationChoice, setExplanationChoice] = useState<ExplanationChoice | null>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  // Decided once: a row that arrives after its month loaded slides in.
  const [arrived] = useState(fresh);
  // An amount that changes without typing here (usual amounts, an accepted proposal, undo) rings briefly.
  const shownAmount = useRef(item.amount_minor);
  useEffect(() => {
    if (item.amount_minor === shownAmount.current) return;
    shownAmount.current = item.amount_minor;
    if (item.amount_minor != null && !edited.current && document.activeElement !== amountInput.current) flash(amountInput.current);
  }, [item.amount_minor]);
  // Swapping grouped display for the raw value drops the selection; typing must replace, not append.
  useLayoutEffect(() => { if (focused) amountInput.current?.select(); }, [focused]);
  const current = findItem(sheet, item.id);
  const placementChanged = !current || current.section_id !== section.id;
  const saveEdit = (build: Job['build'], done: Job['done']) => {
    if (!current) {
      // Restore only after explicit reapply, then merge the draft into the
      // restored server row so concurrent saved notes remain intact.
      void perform(`${item.id}-restore`, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}/restore`, {}, { version: latest.version }), () => { void perform(item.id, build, done); });
    } else void perform(item.id, build, done);
  };
  useEffect(() => { if (!edited.current) setValue(moneyInput(item.amount_minor, sheet.currency_exponent)); }, [item.amount_minor, sheet.currency_exponent]);
  const clean = (result: Sheet) => {
    edited.current = false; markDirty(item.id, false); setError('');
    const saved = findItem(result, item.id);
    if (saved) shownAmount.current = saved.amount_minor;
    if (saved) setValue(moneyInput(saved.amount_minor, sheet.currency_exponent));
  };
  const save = (explicit = false) => {
    if (!edited.current || locked || !available || placementChanged && !explicit) return;
    let minor: string | null;
    try {
      minor = value.trim() === '' ? null : amount(value, sheet.currency_exponent);
      validateExplanations(minor, item.explanations ?? []);
    }
    catch (error) { setError(errorMessage(error)); return; }
    saveEdit(latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}`, { ...updateInput(findItem(latest, item.id)), amount_minor: minor }, { method: 'PUT', version: latest.version }), clean);
  };
  const saved = !current || item.amount_minor == null ? 'Not entered' : formatMoney(item.amount_minor, sheet.currency, sheet.currency_exponent);
  const reviewEdit = edited.current && !locked && (placementChanged || item.amount_minor !== editedFrom.current);
  const entered = (() => { try { return groupAmount(moneyInput(amount(value, sheet.currency_exponent), sheet.currency_exponent)); } catch { return value.trim(); } })();
  const discard = () => { edited.current = false; markDirty(item.id, false); setValue(moneyInput(item.amount_minor, sheet.currency_exponent)); setError(''); requestAnimationFrame(() => document.getElementById(`item-${item.id}`)?.focus()); };
  const closeDetails = () => { detailsDirty.current = false; setDetails(false); requestAnimationFrame(() => { if (document.activeElement === document.body) document.getElementById(`item-${item.id}`)?.focus(); }); };
  const category = categoryName(sheet.categories, item.category_id);
  const difference = comparisonText(item, sheet);
  // An explanation's category saves on its own, against the latest saved list.
  const setExplanationCategory = (index: number, categoryId: string) => {
    const part = item.explanations?.[index];
    if (!part) return;
    void perform(item.id, latest => {
      const saved = findItem(latest, item.id);
      const parts = saved?.explanations ?? [];
      if (parts[index]?.name !== part.name || parts[index]?.amount_minor !== part.amount_minor) throw new ApiError(412, 'STALE_VERSION', 'This item changed somewhere else. Choose the category again.');
      const explanations = parts.map((entry, position) => position === index ? { name: entry.name, amount_minor: entry.amount_minor, ...(categoryId ? { category_id: categoryId } : {}) } : entry);
      return api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}`, { ...updateInput(saved), explanations }, { method: 'PUT', version: latest.version });
    });
  };
  const movedTo = current ? `Moved to ${sheet.sections.find(section => section.id === current.section_id)?.name} in another tab.` : 'Removed in another tab.';
  return <div className={`sheet-row${details ? ' is-open' : ''}${arrived ? ' is-fresh' : ''}`} data-item={item.id}>
    <div className="item-cell">
      <button type="button" id={`item-${item.id}`} className="item-name" aria-expanded={details} title={details ? undefined : 'Item details'} onClick={event => { if (!details) { openedByTouch.current = event.detail > 0 && Boolean(window.matchMedia?.('(pointer: coarse)').matches); setDetails(true); } else if (!detailsDirty.current) closeDetails(); }}>{item.name}</button>
      <div className="item-meta">{item.repeat_monthly && <span className="meta-monthly"><Repeat />Monthly</span>}{category && <span className="meta-monthly meta-category"><Tag />{category}</span>}{status}</div>
      {item.note && !details && <span className="item-note">{item.note}</span>}
      {difference && !edited.current && <span className="item-difference">{difference.full}</span>}
    </div>
    <div className="amount-cell">
      <label className="sr-only" htmlFor={`amount-${item.id}`}>{section.amount_label} for {item.name}</label>
      <input id={`amount-${item.id}`} ref={amountInput} className={`amount-field${failed ? ' is-unconfirmed' : ''}${reviewEdit ? ' is-review' : ''}`} inputMode="decimal" autoComplete="off" value={focused || edited.current ? value : groupAmount(value)} placeholder={item.usual_amount_minor != null && item.repeat_monthly ? `Usual ${groupAmount(moneyInput(item.usual_amount_minor, sheet.currency_exponent))}` : 'Blank'} disabled={locked} aria-invalid={Boolean(error) || undefined} aria-describedby={error ? `error-${item.id}` : undefined} onChange={event => {
        if (!edited.current) editedFrom.current = item.amount_minor;
        edited.current = true; markDirty(item.id, true); setValue(event.target.value); setError('');
      }} onFocus={() => setFocused(true)} onBlur={event => { setFocused(false); if (!(event.relatedTarget instanceof HTMLElement && event.relatedTarget.dataset.discardAmount === item.id)) save(); }} onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          const target = edited.current ? document.querySelector<HTMLElement>(`[data-discard-amount="${item.id}"]`) : document.getElementById(`item-${item.id}`);
          target?.focus(); return;
        }
        // Enter and Shift+Enter move between amounts. Tab keeps page order so names and Add item stay reachable.
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const fields = Array.from(document.querySelectorAll<HTMLInputElement>('.amount-field:not(:disabled)'));
        const next = fields[fields.indexOf(event.currentTarget) + (event.shiftKey ? -1 : 1)];
        if (next) next.focus(); else save(true);
      }} />
      {edited.current && !locked && !reviewEdit && <div className="edit-actions"><button type="button" tabIndex={-1} className={error ? 'quiet' : 'primary'} aria-label="Save amount" title="Save amount (Enter)" onClick={() => save(true)} disabled={!available}><Check size={16} /></button><button type="button" tabIndex={-1} className="quiet" data-discard-amount={item.id} aria-label="Discard edit" title={`Discard edit. Saved amount: ${saved}`} onClick={discard}><Close size={16} /></button></div>}
    </div>
    {error && <div className="row-notice is-error field-error" id={`error-${item.id}`} role="alert">{error}</div>}
    {feedback(edited.current ? `Totals still use ${item.amount_minor == null ? 'a blank amount' : formatMoney(item.amount_minor, sheet.currency, sheet.currency_exponent)}.` : undefined)}
    {reviewEdit && <div className="row-notice is-review">{placementChanged ? <>{movedTo} Your unsaved edits remain here. Save to reapply or discard them. Latest saved amount: {saved}</> : <>Your entry: {entered || 'blank'}. Latest saved: {saved}.</>}<div className="actions"><button type="button" className="primary" onClick={() => save(true)} disabled={!available}>{!current ? 'Restore and reapply amount' : placementChanged ? 'Save amount' : entered ? `Keep my ${entered}` : 'Keep blank'}</button><button type="button" className="quiet" data-discard-amount={item.id} onClick={discard}>{placementChanged ? 'Discard edit' : item.amount_minor == null ? 'Use saved blank' : `Use saved ${groupAmount(moneyInput(item.amount_minor, sheet.currency_exponent))}`}</button></div></div>}
    {placementChanged && !reviewEdit && <p className="row-notice is-review">{movedTo} Your unsaved edits remain here. Save to reapply or discard them.</p>}
    {!details && Boolean(item.explanations?.length) && <Explanations label={`Explanations for ${item.name}`} parts={item.explanations!} amountMinor={item.amount_minor} unexplainedMinor={item.unexplained_minor} exponent={sheet.currency_exponent} choice={explanationChoice} onChoice={setExplanationChoice} categories={sheet.categories} disabled={locked || !available || edited.current || !current} onCategory={setExplanationCategory} />}
    <Reveal open={details}><ItemDetails item={item} sheet={sheet} api={api} perform={perform} saveEdit={saveEdit} disabled={locked || !available || edited.current} blockedByAmount={edited.current} focusName={!openedByTouch.current} markDirty={(key, value) => { detailsDirty.current = value; markDirty(key, value); }} onClose={closeDetails} clean={clean} notify={notify} /></Reveal>
  </div>;
}

function ItemDetails({ item, sheet, api, perform, saveEdit, disabled, blockedByAmount, focusName, markDirty, onClose, clean, notify }: {
  item: Item; sheet: Sheet; api: ApiClient; perform: Perform; saveEdit(build: Job['build'], done: Job['done']): void; disabled: boolean; blockedByAmount: boolean; focusName: boolean; markDirty(key: string, value: boolean): void; onClose(): void; clean(sheet: Sheet): void; notify(toast: Toast): void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { panel.current?.closest('.sheet-row')?.scrollIntoView?.({ block: 'nearest' }); }, []);
  const [name, setName] = useState(item.name);
  const [note, setNote] = useState(item.note);
  const [repeat, setRepeat] = useState(item.repeat_monthly);
  const [usual, setUsual] = useState(moneyInput(item.usual_amount_minor, sheet.currency_exponent));
  const [category, setCategory] = useState(item.category_id ?? '');
  const [explanations, setExplanations] = useState(() => (item.explanations ?? []).map((entry, key) => ({ key, name: entry.name, value: moneyInput(entry.amount_minor, sheet.currency_exponent), category: entry.category_id ?? '' })));
  const nextExplanationKey = useRef(explanations.length);
  const [error, setError] = useState('');
  const dirtyKey = `${item.id}-details`;
  const changedFields = useRef(new Set<keyof S['MonthlyItemUpdate']>());
  const changed = (field: keyof S['MonthlyItemUpdate']) => { changedFields.current.add(field); markDirty(dirtyKey, true); };
  const done = (result: Sheet) => { clean(result); markDirty(dirtyKey, false); onClose(); };
  const inputId = useId();
  const cancel = () => { markDirty(dirtyKey, false); onClose(); };
  const month = monthNames[Number(sheet.month.slice(5)) - 1];
  const out = sheet.sections.find(section => section.id === item.section_id)?.direction === 'out';
  const present = Boolean(findItem(sheet, item.id));
  return <div className="item-details" ref={panel} onKeyDown={event => { if (event.key === 'Escape' && !changedFields.current.size && !disabled) { event.preventDefault(); cancel(); } }}><form onSubmit={event => {
    event.preventDefault(); setError('');
    try {
      const usualMinor = repeat && usual.trim() ? amount(usual, sheet.currency_exponent) : null;
      const entries = explanations.map(entry => ({ name: entry.name, amount_minor: parseMoney(entry.value, sheet.currency_exponent), ...(entry.category ? { category_id: entry.category } : {}) }));
      if (changedFields.current.has('explanations')) validateExplanations(item.amount_minor, entries);
      const edits = { name, note, repeat_monthly: repeat, usual_amount_minor: usualMinor, explanations: entries, category_id: category };
      saveEdit(latest => {
        const input = updateInput(findItem(latest, item.id));
        for (const field of Object.keys(edits) as (keyof typeof edits)[]) if (changedFields.current.has(field)) Object.assign(input, { [field]: edits[field] });
        return api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}`, input, { method: 'PUT', version: latest.version });
      }, done);
    } catch (error) { setError(errorMessage(error)); }
  }}><fieldset disabled={disabled}>
    {blockedByAmount && <p className="hint details-hint">Save or discard the amount edit to change these details.</p>}
    <div className={`details-grid${out ? ' has-explanations' : ''}`}>
      <div className="details-fields">
        <div className="field"><label htmlFor={`${inputId}-name`}>Name</label><input id={`${inputId}-name`} autoFocus={focusName} value={name} required onChange={event => { setName(event.target.value); changed('name'); }} /></div>
        <div className="field"><label htmlFor={`${inputId}-note`}>Note</label><textarea id={`${inputId}-note`} rows={1} value={note} onChange={event => { setNote(event.target.value); changed('note'); }} /></div>
        {(sheet.categories.length > 0 || category) && <div className="field"><label htmlFor={`${inputId}-category`}>Category</label><CategorySelect id={`${inputId}-category`} value={category} categories={sheet.categories} onChange={value => { setCategory(value); changed('category_id'); }} />
          <small>{out ? 'Counts the whole amount, in every month. An explanation with its own category counts under that one.' : 'Counts the whole amount, in every month.'}</small></div>}
        <div className="switch-field"><div><label htmlFor={`${inputId}-repeat`}>Repeat monthly</label><small id={`${inputId}-repeat-hint`}>{repeat ? 'Appears each month. Enter the amount when you know it.' : item.repeat_monthly ? "Won't appear from next month, once saved." : 'Only this month.'}</small></div>
          <input id={`${inputId}-repeat`} type="checkbox" role="switch" aria-describedby={`${inputId}-repeat-hint`} checked={repeat} onChange={event => { setRepeat(event.target.checked); changed('repeat_monthly'); changed('usual_amount_minor'); }} /></div>
        {repeat && <div className="inline-field"><div><label htmlFor={`${inputId}-usual`}>Usual amount</label><small id={`${inputId}-usual-hint`}>A suggestion. Amounts already entered stay.</small></div><input id={`${inputId}-usual`} aria-describedby={`${inputId}-usual-hint`} className="amount-input" inputMode="decimal" placeholder="None" value={usual} onChange={event => { setUsual(event.target.value); changed('usual_amount_minor'); }} /></div>}
      </div>
      {out && <fieldset className="explanation-editor"><legend>Explanations</legend>
        <p className="hint">{item.amount_minor == null ? "Optional parts of this amount. Enter the amount first. They don't change your totals." : <>Optional parts of this amount, up to {formatMoney(item.amount_minor, sheet.currency, sheet.currency_exponent)}. Enter a refund or cashback as a negative amount. They don't change your totals.</>}</p>
        {explanations.map((entry, index) => <div className="explanation-fields" key={entry.key}>
          <label className="sr-only" htmlFor={`${inputId}-explanation-${entry.key}`}>Explanation {index + 1}</label><input id={`${inputId}-explanation-${entry.key}`} required maxLength={120} placeholder="What it was" value={entry.name} onChange={event => { setExplanations(previous => previous.map(value => value.key === entry.key ? { ...value, name: event.target.value } : value)); changed('explanations'); setError(''); }} />
          <label className="sr-only" htmlFor={`${inputId}-explanation-amount-${entry.key}`}>Explanation {index + 1} amount</label><input id={`${inputId}-explanation-amount-${entry.key}`} className="amount-input" required placeholder="0.00" value={entry.value} onChange={event => { setExplanations(previous => previous.map(value => value.key === entry.key ? { ...value, value: event.target.value } : value)); changed('explanations'); setError(''); }} />
          {(sheet.categories.length > 0 || entry.category) && <CategorySelect label={`Explanation ${index + 1} category`} value={entry.category} categories={sheet.categories} onChange={value => { setExplanations(previous => previous.map(row => row.key === entry.key ? { ...row, category: value } : row)); changed('explanations'); }} />}
          <button type="button" className="icon-button quiet" aria-label={`Remove explanation ${index + 1}`} onClick={() => {
            const remaining = explanations.filter(value => value.key !== entry.key);
            const adjacent = remaining[Math.min(index, remaining.length - 1)];
            setExplanations(remaining); changed('explanations'); setError('');
            requestAnimationFrame(() => document.getElementById(adjacent ? `${inputId}-explanation-${adjacent.key}` : `${inputId}-add-explanation`)?.focus());
          }}><Close size={16} /></button>
        </div>)}
        <button id={`${inputId}-add-explanation`} type="button" className="sheet-button" disabled={item.amount_minor == null} onClick={() => {
          const key = nextExplanationKey.current++;
          setExplanations(previous => [...previous, { key, name: '', value: '', category: '' }]); changed('explanations');
          requestAnimationFrame(() => document.getElementById(`${inputId}-explanation-${key}`)?.focus());
        }}><Plus />Add explanation</button>
      </fieldset>}
    </div>
    {error && <p className="row-notice is-error" role="alert">{error}</p>}
    <div className="details-actions"><button className="primary" disabled={present && !changedFields.current.size}>{present ? 'Save details' : 'Restore and reapply details'}</button><button type="button" className="sheet-button" onClick={cancel}>Cancel</button></div>
    <div className="details-more"><p className="details-more-title">This month</p>
      {changedFields.current.size > 0 && <p className="hint">Save or cancel your changes above first. These apply right away.</p>}
      <div className="details-more-actions">
        <button type="button" className="text-button" disabled={!present || item.amount_minor == null || Boolean(item.explanations?.length) || changedFields.current.size > 0} onClick={() => void perform(item.id, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}`, { ...updateInput(findItem(latest, item.id)), amount_minor: null }, { method: 'PUT', version: latest.version }), result => { done(result); notify({ text: `Cleared ${item.name}.`, undo: 'Undo clear' }); })}>Clear amount</button>
        <span className="hint">{item.explanations?.length ? 'Remove explanations before clearing the amount.' : "Leaves this month's amount blank."}</span>
        <button type="button" className="text-button danger" disabled={!present || changedFields.current.size > 0} onClick={() => void perform(item.id, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}/remove`, {}, { version: latest.version }), result => { done(result); notify({ text: `${item.name} removed from ${month}.`, undo: 'Undo remove' }); })}>Remove from {month}</button>
        <span className="hint">Only this month. History stays saved.</span>
      </div>
    </div>
  </fieldset></form></div>;
}

import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessage, type ApiClient, type S } from '../lib/api';
import { formatMoney } from '../lib/money';
import { amount, normalize, type Perform, type Section, type Sheet } from './shared';

export function AddItem({ section, sheet, api, signedIn, perform, locked, feedback, close, focusItem, onDirty }: {
  section: Section; sheet: Sheet; api: ApiClient; signedIn: boolean; perform: Perform; locked: boolean; feedback: React.ReactNode; close(): void; focusItem(id: string): void; onDirty(value: boolean): void;
}) {
  const id = useId();
  const formElement = useRef<HTMLFormElement>(null);
  useEffect(() => { formElement.current?.scrollIntoView?.({ block: 'nearest' }); }, []);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [repeat, setRepeat] = useState(false);
  const [suggestUsual, setSuggestUsual] = useState(false);
  const [usualEdited, setUsualEdited] = useState(false);
  const [preferenceEdited, setPreferenceEdited] = useState(false);
  const [selected, setSelected] = useState<S['MonthlyItemSuggestion']>();
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState('');
  // An untouched form holds nothing to lose, so it must not block months, undo or other sections.
  const hasContent = Boolean(name.trim() || value.trim());
  useEffect(() => { onDirty(hasContent); }, [hasContent]);
  const suggestions = useQuery({ queryKey: ['monthly-suggestions', sheet.month, section.id, name, sheet.version], queryFn: () => api.get<'MonthlyItemSuggestions'>(`/monthly-item-suggestions?month=${sheet.month}&section_id=${section.id}&q=${encodeURIComponent(name)}`), enabled: signedIn && showSuggestions && !selected && !locked });
  // Before anything is typed, offer only names that can actually be added again.
  const matches = showSuggestions && !selected ? (suggestions.data?.items ?? []).filter(item => name.trim() || !item.current_month_item_id) : [];
  // The list scrolls, so keep the keyboard selection in view.
  useEffect(() => { if (active >= 0) document.getElementById(`${id}-option-${active}`)?.scrollIntoView?.({ block: 'nearest' }); }, [active]);
  const select = (item: S['MonthlyItemSuggestion']) => {
    if (item.current_month_item_id) { close(); focusItem(item.current_month_item_id); return; }
    setSelected(item); setName(item.name); setRepeat(item.repeat_monthly); setSuggestUsual(item.usual_amount_minor != null); setPreferenceEdited(false); setUsualEdited(false); setActive(-1); setShowSuggestions(false);
    document.getElementById(`${id}-amount`)?.focus();
  };
  return <form className="add-form" ref={formElement} aria-label={`Add item to ${section.name}`} onSubmit={event => {
    event.preventDefault(); setError('');
    const existing = sheet.sections.filter(candidate => candidate.direction === section.direction).flatMap(candidate => candidate.items).find(item => normalize(item.name) === normalize(name));
    if (existing) { close(); focusItem(existing.id); return; }
    try {
      const minor = amount(value, sheet.currency_exponent);
      const input: S['MonthlyItemInput'] = { section_id: section.id, name, amount_minor: minor };
      if (selected) input.item_id = selected.id;
      // Omit preferences for a typed historical match unless the user chose them.
      if (preferenceEdited || !selected && repeat) {
        input.repeat_monthly = repeat;
        input.usual_amount_minor = repeat && suggestUsual ? usualEdited ? minor : selected?.usual_amount_minor ?? minor : null;
      }
      void perform('add', latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items`, input, { version: latest.version }), result => {
        close(); const saved = result.sections.flatMap(section => section.items).find(item => item.id === selected?.id || normalize(item.name) === normalize(name)); if (saved) focusItem(saved.id);
      });
    } catch (error) { setError(errorMessage(error)); }
  }}><h4>Add to {section.name}</h4><fieldset disabled={locked}>
    <div className="field name-field"><label htmlFor={`${id}-name`}>Name</label><input id={`${id}-name`} autoFocus required role="combobox" aria-autocomplete="list" aria-expanded={matches.length > 0} aria-controls={`${id}-suggestions`} aria-activedescendant={active >= 0 && matches[active] ? `${id}-option-${active}` : undefined} autoComplete="off" value={name} onFocus={() => setShowSuggestions(true)} onBlur={() => { setShowSuggestions(false); setActive(-1); }} onChange={event => {
      setName(event.target.value); setShowSuggestions(true); setActive(-1);
      if (selected) { setSelected(undefined); setRepeat(false); setSuggestUsual(false); setPreferenceEdited(false); setUsualEdited(false); }
    }} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); setShowSuggestions(false); setActive(-1); }
      if (event.key === 'ArrowDown' && matches.length) { event.preventDefault(); setActive(index => (index + 1) % matches.length); }
      if (event.key === 'ArrowUp' && matches.length) { event.preventDefault(); setActive(index => (index + matches.length - 1) % matches.length); }
      if (event.key === 'Enter' && active >= 0 && matches[active]) { event.preventDefault(); select(matches[active]); }
    }} />
      {matches.length > 0 && <div className="suggestions-pop"><ul className="suggestions" role="listbox" id={`${id}-suggestions`} aria-label="Suggestions from your history">{matches.map((item, index) => <li key={item.id} role="option" id={`${id}-option-${index}`} className={item.current_month_item_id ? 'is-present' : undefined} aria-selected={active === index} onPointerDown={event => event.preventDefault()} onClick={() => select(item)}><span>{item.name}</span><small>{item.current_month_item_id ? 'Already in this month' : `Used in ${item.section_name}${item.repeat_monthly ? ', monthly' : ''}`}</small></li>)}</ul>
        <button className="text-button dismiss-suggestions" type="button" onClick={() => setShowSuggestions(false)}>Dismiss suggestions</button></div>}
      {suggestions.isError && <small>Saved names could not be loaded. You can still type a name.</small>}
    </div>
    <div className="field amount-entry"><label htmlFor={`${id}-amount`}>{section.amount_label}</label><input id={`${id}-amount`} className="amount-input" inputMode="decimal" required value={value} onChange={event => setValue(event.target.value)} /></div>
    <div className="switch-field"><div><label htmlFor={`${id}-repeat`}>Repeat monthly</label><small id={`${id}-repeat-hint`}>Appears each month. Enter the amount when you know it.</small></div><input id={`${id}-repeat`} role="switch" type="checkbox" aria-describedby={`${id}-repeat-hint`} checked={repeat} onChange={event => { setRepeat(event.target.checked); setPreferenceEdited(true); }} /></div>
    {repeat && <div className="check-field"><input id={`${id}-usual`} type="checkbox" checked={suggestUsual} onChange={event => { setSuggestUsual(event.target.checked); setPreferenceEdited(true); setUsualEdited(true); }} /><label htmlFor={`${id}-usual`}>Suggest this amount each month</label></div>}
    {repeat && selected?.usual_amount_minor != null && suggestUsual && !usualEdited && <small className="hint">Saved usual amount: {formatMoney(selected.usual_amount_minor, sheet.currency, sheet.currency_exponent)}</small>}
    {error && <p className="row-notice is-error" role="alert">{error}</p>}
    <div className="form-buttons"><button type="button" className="sheet-button" onClick={close}>Cancel</button><button className="primary">Save item</button></div>
  </fieldset>{feedback}</form>;
}

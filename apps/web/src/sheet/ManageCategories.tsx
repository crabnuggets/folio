import { useId, useState } from 'react';
import type { ApiClient } from '../lib/api';
import { monthNames } from '../lib/money';
import { Dialog } from '../components/Dialog';
import { categoryUse, type Category } from './categories';
import type { Feedback, Perform, Sheet } from './shared';

export function ManageCategories({ sheet, disabled, perform, api, feedback, undo, onClose }: { sheet: Sheet; disabled: boolean; perform: Perform; api: ApiClient; feedback: Feedback; undo(): Promise<unknown>; onClose(): void }) {
  const id = useId();
  const [name, setName] = useState('');
  // A message outside the open dialog cannot be reached, so Undo is offered in the dialog's foot, which stays in view.
  const [removed, setRemoved] = useState<{ name: string; token: string | null }>();
  // Undo reverses the last change only, so the offer goes once anything else changes the sheet.
  const undoable = removed && removed.token != null && removed.token === sheet.undo_token ? removed : undefined;
  const use = categoryUse(sheet);
  const month = monthNames[Number(sheet.month.slice(5)) - 1];
  return <Dialog title="Categories" subtitle="Each item or explanation takes one category. Renaming a category keeps everything that uses it." onClose={onClose}>
    <div className="settings-group">
      {sheet.categories.length === 0 && <p className="hint">No categories yet. Add one below.</p>}
      <ul className="category-list">{sheet.categories.map(category => <CategoryRow key={`${category.id} ${category.name}`} category={category} used={use.get(category.id) ?? 0} monthName={month} disabled={disabled} perform={perform} api={api} month={sheet.month} onRemoved={setRemoved} feedback={<>{feedback(`category-${category.id}`)}{feedback(`category-remove-${category.id}`)}</>} />)}</ul>
    </div>
    <form className="settings-group" onSubmit={async event => {
      event.preventDefault();
      if (await perform('category-add', latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/categories`, { name: name.trim() }, { version: latest.version }))) setName('');
    }}>
      <fieldset disabled={disabled} className="add-category">
        <div className="field"><label htmlFor={`${id}-name`}>New category</label><input id={`${id}-name`} required maxLength={60} placeholder="For example, Gifts" value={name} onChange={event => setName(event.target.value)} /></div>
        <button className="primary">Add category</button>
      </fieldset>{feedback('category-add')}{feedback('undo')}
    </form>
    <div className="dialog-footer">{undoable ? <p className="category-removed" role="status">{undoable.name} removed from your categories.<button type="button" className="text-button" disabled={disabled} onClick={() => { setRemoved(undefined); void undo(); }}>Undo remove</button></p> : <p className="dialog-footer-note">Removing a category leaves its items and explanations with no category. Their amounts do not change.</p>}<button type="button" className="quiet" onClick={onClose}>Done</button></div>
  </Dialog>;
}

function CategoryRow({ category, used, monthName, disabled, perform, api, month, onRemoved, feedback }: { category: Category; used: number; monthName: string; disabled: boolean; perform: Perform; api: ApiClient; month: string; onRemoved(removed: { name: string; token: string | null }): void; feedback: React.ReactNode }) {
  const [name, setName] = useState(category.name);
  return <li><form className="category-rename" onSubmit={event => { event.preventDefault(); void perform(`category-${category.id}`, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${month}/categories/${category.id}`, { name: name.trim() }, { method: 'PUT', version: latest.version })); }}>
    <div className="category-name"><input aria-label={`Name of ${category.name}`} value={name} maxLength={60} onChange={event => setName(event.target.value)} required disabled={disabled} />
      <small>{used === 0 ? `Not used in ${monthName}` : used === 1 ? `Used once in ${monthName}` : `Used ${used} times in ${monthName}`}</small></div>
    {name !== category.name ? <button className="primary" disabled={disabled}>Rename</button>
      : <button type="button" className="text-button danger" disabled={disabled} onClick={() => void perform(`category-remove-${category.id}`, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${month}/categories/${category.id}/remove`, {}, { version: latest.version }), saved => onRemoved({ name: category.name, token: saved.undo_token }))}>Remove<span className="sr-only"> {category.name}</span></button>}
  </form>{feedback}</li>;
}

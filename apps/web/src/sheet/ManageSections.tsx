import { useId, useState } from 'react';
import type { ApiClient } from '../lib/api';
import { nextTone, sectionTone, toneNames } from '../lib/palette';
import { Dialog } from '../components/Dialog';
import type { Feedback, Perform, Section, Sheet } from './shared';

export function ManageSections({ sheet, disabled, perform, api, feedback, onClose }: { sheet: Sheet; disabled: boolean; perform: Perform; api: ApiClient; feedback: Feedback; onClose(): void }) {
  const id = useId();
  const [name, setName] = useState('');
  const [direction, setDirection] = useState<'in' | 'out'>('out');
  const tone = nextTone(sheet);
  return <Dialog title="Manage sections" onClose={onClose}>
    <div className="settings-group"><h3>Rename sections</h3>
      {(['in', 'out'] as const).map(side => <div className="section-side-list" key={side}><h4>Money {side}</h4>
        {sheet.sections.filter(section => section.direction === side).map(section => <SectionRename key={section.id} section={section} tone={sectionTone(sheet, section.id)} disabled={disabled} perform={perform} api={api} month={sheet.month} feedback={feedback(`section-${section.id}`)} />)}</div>)}
    </div>
    <form className="settings-group" onSubmit={async event => {
      event.preventDefault();
      if (await perform('section-add', latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/sections`, { name: name.trim(), direction }, { version: latest.version }))) setName('');
    }}><h3>Add a section</h3>
      <fieldset disabled={disabled} className="add-section">
        <div className="field"><label htmlFor={`${id}-name`}>Section name</label><input id={`${id}-name`} required value={name} onChange={event => setName(event.target.value)} /></div>
        <fieldset className="field"><legend>Money in or money out</legend><div className="segmented">{(['in', 'out'] as const).map(side => <label key={side}><input type="radio" name={`${id}-direction`} value={side} checked={direction === side} onChange={() => setDirection(side)} />Money {side}</label>)}</div></fieldset>
        <p className="hint tone-note"><i aria-hidden="true" className={`swatch tone-${tone}`} />It takes the next colour, {toneNames[tone]}.</p>
        <div className="form-buttons is-start"><button className="primary">Add section</button></div>
      </fieldset>{feedback('section-add')}
    </form>
    <div className="dialog-footer"><p className="dialog-footer-note">Renaming keeps every amount where it is.</p><button type="button" className="quiet" onClick={onClose}>Done</button></div>
  </Dialog>;
}

function SectionRename({ section, tone, disabled, perform, api, month, feedback }: { section: Section; tone: number; disabled: boolean; perform: Perform; api: ApiClient; month: string; feedback: React.ReactNode }) {
  const [name, setName] = useState(section.name);
  return <div><form className="section-rename" onSubmit={event => { event.preventDefault(); void perform(`section-${section.id}`, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${month}/sections/${section.id}`, { name }, { method: 'PUT', version: latest.version })); }}>
    <span className={`swatch tone-${tone}`} role="img" aria-label={`Tab colour: ${toneNames[tone]}`} />
    <input aria-label={`Name of ${section.name}`} value={name} onChange={event => setName(event.target.value)} required disabled={disabled} />{name !== section.name && <button className="primary" disabled={disabled}>Rename</button>}
  </form>{feedback}</div>;
}

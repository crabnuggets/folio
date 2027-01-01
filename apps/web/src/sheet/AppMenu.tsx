import { useEffect, useRef, useState } from 'react';
import { ThemeToggle } from '../components/ThemeToggle';
import { usePresence } from '../lib/motion';
import { setShowAllExplanations, useShowAllExplanations } from '../lib/preferences';
import { Categories, Chart, Devices, Download, Explain, Key, More, Sections, SignOut } from '../components/icons';

export function AppMenu({ signOutDisabled, sectionsDisabled, monthName, onSections, onCategories, onByCategory, onClaudeKey, onExport, onSignOutOthers, onLogout }: { signOutDisabled: boolean; sectionsDisabled: boolean; monthName: string; onSections(): void; onCategories(): void; onByCategory(): void; onClaudeKey?(): void; onExport(): void; onSignOutOthers?(): void; onLogout(): void }) {
  const [open, setOpen] = useState(false);
  const { mounted, closing } = usePresence(open);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  useEffect(() => { if (open) root.current?.querySelector<HTMLButtonElement>('.menu-list button:not(:disabled)')?.focus(); }, [open]);
  const { showAll } = useShowAllExplanations();
  const choose = (action: () => void) => () => { setOpen(false); trigger.current?.focus(); action(); };
  return <div className="app-menu" ref={root} onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => { if (event.key === 'Escape' && open) { setOpen(false); trigger.current?.focus(); } }}>
    <button type="button" ref={trigger} className={`icon-button${open ? ' is-active' : ''}`} aria-label="Menu" title="Menu" aria-expanded={open} onClick={() => setOpen(!open)}><More /></button>
    {mounted && <div className={`menu-list${closing ? ' is-closing' : ''}`} inert={closing}>
      <ThemeToggle showLabel />
      <label className="menu-item menu-switch"><Explain /><span className="menu-switch-text">Show all explanations<small id="explanations-switch-hint" aria-hidden="true">Folio remembers this.</small></span><input type="checkbox" role="switch" aria-describedby="explanations-switch-hint" checked={showAll} onChange={event => setShowAllExplanations(event.target.checked)} /></label>
      <hr />
      <button type="button" className="menu-item" disabled={sectionsDisabled} onClick={choose(onByCategory)}><Chart />{monthName} by category</button>
      <hr />
      <button type="button" className="menu-item" disabled={sectionsDisabled} onClick={choose(onSections)}><Sections />Manage sections</button>
      <button type="button" className="menu-item" disabled={sectionsDisabled} onClick={choose(onCategories)}><Categories />Categories</button>
      {onClaudeKey && <button type="button" className="menu-item" onClick={choose(onClaudeKey)}><Key />Claude API key</button>}
      <button type="button" className="menu-item" title="Downloads a JSON file of your monthly sheets and proposals" onClick={choose(onExport)}><Download />Export data</button>
      <hr />
      {onSignOutOthers && <button type="button" className="menu-item" onClick={choose(onSignOutOthers)}><Devices />Sign out other devices</button>}
      <button type="button" className="menu-item" disabled={signOutDisabled} title={signOutDisabled ? 'Save or discard your changes to sign out' : undefined} onClick={choose(onLogout)}><SignOut />Sign out</button>
    </div>}
  </div>;
}

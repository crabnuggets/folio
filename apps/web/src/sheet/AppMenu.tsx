import { useEffect, useRef, useState } from 'react';
import { ThemeToggle } from '../components/ThemeToggle';
import { usePresence } from '../lib/motion';
import { Download, More, Sections, SignOut } from '../components/icons';

export function AppMenu({ signOutDisabled, sectionsDisabled, onSections, onExport, onLogout }: { signOutDisabled: boolean; sectionsDisabled: boolean; onSections(): void; onExport(): void; onLogout(): void }) {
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
  const choose = (action: () => void) => () => { setOpen(false); trigger.current?.focus(); action(); };
  return <div className="app-menu" ref={root} onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => { if (event.key === 'Escape' && open) { setOpen(false); trigger.current?.focus(); } }}>
    <button type="button" ref={trigger} className={`icon-button${open ? ' is-active' : ''}`} aria-label="Menu" title="Menu" aria-expanded={open} onClick={() => setOpen(!open)}><More /></button>
    {mounted && <div className={`menu-list${closing ? ' is-closing' : ''}`} inert={closing}>
      <ThemeToggle showLabel />
      <hr />
      <button type="button" className="menu-item" disabled={sectionsDisabled} onClick={choose(onSections)}><Sections />Manage sections</button>
      <button type="button" className="menu-item" title="Downloads a JSON file of your monthly sheets and proposals" onClick={choose(onExport)}><Download />Export data</button>
      <hr />
      <button type="button" className="menu-item" disabled={signOutDisabled} title={signOutDisabled ? 'Save or discard your changes to sign out' : undefined} onClick={choose(onLogout)}><SignOut />Sign out</button>
    </div>}
  </div>;
}

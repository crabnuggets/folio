import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useClosing } from '../lib/motion';
import { Close } from './icons';

export function Dialog({ title, subtitle, children, onClose, locked = false, wide = false }: { title: string; subtitle?: ReactNode; children: ReactNode; onClose: () => void; locked?: boolean; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Inside a Presence, the dialog stays open while it fades out; it takes no input then.
  const closing = useClosing();
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    dialog?.showModal();
    // When one dialog replaces another, focus stays in the one that is open.
    return () => { dialog?.close(); if (previous?.isConnected && !document.querySelector('dialog[open]')) previous.focus(); };
  }, []);
  return <dialog ref={ref} className={[wide && 'is-wide', closing && 'is-closing'].filter(Boolean).join(' ') || undefined} inert={closing} aria-labelledby={id} onCancel={event => { event.preventDefault(); if (!locked && !closing) onClose(); }}>
    <div className="dialog-header"><div><h2 id={id}>{title}</h2>{subtitle && <p className="dialog-subtitle">{subtitle}</p>}</div>
      <button type="button" className="icon-button quiet" onClick={onClose} disabled={locked} aria-label="Close"><Close /></button></div>
    <div className="dialog-body">{children}</div>
  </dialog>;
}

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Close } from './icons';

export function Dialog({ title, subtitle, children, onClose, locked = false, wide = false }: { title: string; subtitle?: ReactNode; children: ReactNode; onClose: () => void; locked?: boolean; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={ref} className={wide ? 'is-wide' : undefined} aria-labelledby={id} onCancel={event => { event.preventDefault(); if (!locked) onClose(); }}>
    <div className="dialog-header"><div><h2 id={id}>{title}</h2>{subtitle && <p className="dialog-subtitle">{subtitle}</p>}</div>
      <button type="button" className="icon-button quiet" onClick={onClose} disabled={locked} aria-label="Close"><Close /></button></div>
    <div className="dialog-body">{children}</div>
  </dialog>;
}

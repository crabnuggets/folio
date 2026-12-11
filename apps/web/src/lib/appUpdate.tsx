import { useEffect, useState } from 'react';
import { Close } from '../components/icons';

/** Registers the service worker and offers a reload when a newer Folio has been fetched.
 * Folio never reloads by itself: unsaved edits and retry commands live in the page. */
export function UpdateNotice() {
  const [apply, setApply] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let disposed = false;
    let check = () => {};
    const visible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', visible);
    void navigator.serviceWorker.register('/sw.js').then(registration => {
      const offer = () => {
        const waiting = registration.waiting;
        // With no controller this is the first install, not an update.
        if (disposed || !waiting || !navigator.serviceWorker.controller) return;
        setApply(() => () => {
          // Another Folio window may have activated it already.
          if (waiting.state !== 'installed') { window.location.reload(); return; }
          navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
          waiting.postMessage('activate');
        });
      };
      const watch = (next: ServiceWorker | null) => next?.addEventListener('statechange', () => { if (next.state === 'installed') offer(); });
      // The browser may have started fetching an update before this ran.
      offer(); watch(registration.installing);
      registration.addEventListener('updatefound', () => watch(registration.installing));
      // An installed app can stay open for days, so look again each time it returns to the front.
      check = () => void registration.update().catch(() => {});
    }).catch(() => { /* Folio works without the worker; it only loses the cached shell. */ });
    return () => { disposed = true; document.removeEventListener('visibilitychange', visible); };
  }, []);
  if (!apply) return null;
  return <div className="update-notice"><div className="toast" role="status"><span className="toast-text">A new version of Folio is ready.</span>
    <button type="button" className="toast-action" onClick={apply}>Reload</button>
    <button type="button" className="toast-close" aria-label="Dismiss message" onClick={() => setApply(null)}><Close size={16} /></button></div></div>;
}

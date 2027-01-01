import { useState } from 'react';
import { Dialog } from '../components/Dialog';
import { errorMessage } from '../lib/api';

export function SignOutOthers({ signOutOthers, onDone, onClose }: { signOutOthers(): Promise<void>; onDone(): void; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  return <Dialog title="Sign out other devices?" subtitle="Folio stays signed in here and signs out everywhere else, including other tabs and the installed app." onClose={onClose} locked={busy}>
    <div className="settings-group"><p>This also disconnects Claude. Connect Folio again in Claude's settings to keep using it there.</p>
      {error != null && <p className="notice is-error" role="alert">{errorMessage(error)}</p>}</div>
    <div className="dialog-footer"><p className="dialog-footer-note">Folio that is already open somewhere else can keep working for up to an hour.</p>
      <button type="button" className="quiet" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="primary" disabled={busy} onClick={async () => {
        setBusy(true); setError(undefined);
        try { await signOutOthers(); onDone(); } catch (failure) { setError(failure); setBusy(false); }
      }}>{busy ? 'Signing out…' : 'Sign out others'}</button></div>
  </Dialog>;
}

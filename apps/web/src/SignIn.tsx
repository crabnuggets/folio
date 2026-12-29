import { useEffect, useRef } from 'react';
import { Mark } from './components/Brand';
import { Form, text } from './components/Form';
import { Alert } from './components/icons';
import { SignInFrame } from './components/SignInFrame';
import { ThemeToggle } from './components/ThemeToggle';
import { installed, type BrowserAuth } from './lib/googleAuth';
import { prefersMotion } from './lib/motion';

/** Opens the back sheet as the mouse moves away from the front one, and closes it as the mouse comes near. */
function useFan() {
  const leaves = useRef<HTMLElement>(null);
  useEffect(() => {
    const rest = () => leaves.current?.style.removeProperty('--fan');
    const follow = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !leaves.current) return;
      if (!prefersMotion()) { rest(); return; }
      const { left, right, top, bottom } = leaves.current.getBoundingClientRect();
      const away = Math.hypot(Math.max(left - event.clientX, 0, event.clientX - right), Math.max(top - event.clientY, 0, event.clientY - bottom));
      leaves.current.style.setProperty('--fan', `${3 + 9 * Math.min(1, away / 420)}deg`);
    };
    const page = document.documentElement;
    window.addEventListener('pointermove', follow); page.addEventListener('pointerleave', rest);
    return () => { window.removeEventListener('pointermove', follow); page.removeEventListener('pointerleave', rest); };
  }, []);
  return leaves;
}

/** The sign-in page at /sign-in. It also stands in for the sheet when a session ends.
 * `config` is null until the server answers; `google` is whether Google sign-in can start. */
export function SignIn({ config, google, busy, message, onGoogle, onToken }: {
  config: BrowserAuth | null; google: boolean; busy: boolean; message: string; onGoogle(): void; onToken(token: string): Promise<void>;
}) {
  const leaves = useFan();
  const development = config?.development_key === true;
  // What the page says for itself when the app has no message.
  const status = !config ? "Loading sign-in. If Folio's server was asleep, this can take a minute."
    : !google && !development ? 'Sign-in is not set up on this server. The person who runs this Folio needs to add a sign-in method.' : '';
  return <SignInFrame leaves={leaves} head={<header className="login-head">
    <a className="login-brand" href="/" aria-label="Folio home"><Mark size={36} />Folio</a>
    <div>{!installed() && <a href="/">About Folio</a>}<ThemeToggle /></div>
  </header>}>
    <h1 className="login-title">Sign in to Folio.</h1>
    {google ? <button type="button" className="primary google-sign-in" disabled={busy} onClick={onGoogle}><GoogleMark />{busy ? 'Signing in…' : 'Sign in with Google'}</button>
      // A blank, as on the sheet: nothing to press until the server says how to sign in.
      : !development && <div className="login-blank" aria-hidden="true" />}
    <p className="login-say" role="status">{message ? <><Alert />{message}</> : status}</p>
    {!message && !status && google && <p className="login-say is-quiet">Only this Folio's owner can sign in.</p>}
    {development && <div className="login-dev">
      <Form submit="Sign in" fields={[{ name: 'token', label: 'Access token', type: 'password', required: true }]} onSubmit={async values => {
        const token = text(values, 'token');
        if (!token || /\s/.test(token)) throw new Error('Enter an access token without spaces.');
        await onToken(token);
      }} />
      <p>Development sign-in. Your access token stays in this tab's memory and is never saved.</p>
    </div>}
  </SignInFrame>;
}

function GoogleMark() {
  return <svg className="google-mark" aria-hidden="true" width="20" height="20" viewBox="0 0 48 48">
    <path fill="#4285F4" d="M43.6 24.5c0-1.5-.1-2.9-.4-4.3H24v8.1h11a9.4 9.4 0 0 1-4.1 6.2v5.2h6.7c3.9-3.6 6-8.8 6-15.2Z" />
    <path fill="#34A853" d="M24 44c5.4 0 9.9-1.8 13.2-4.8l-6.7-5.2c-1.8 1.2-4.1 1.9-6.5 1.9-5.2 0-9.6-3.5-11.2-8.2H5.9v5.4A20 20 0 0 0 24 44Z" />
    <path fill="#FBBC05" d="M12.8 27.7a12 12 0 0 1 0-7.4v-5.4H5.9a20 20 0 0 0 0 18.2l6.9-5.4Z" />
    <path fill="#EA4335" d="M24 12.1c2.9 0 5.4 1 7.4 2.9l5.6-5.6A19.8 19.8 0 0 0 24 4 20 20 0 0 0 5.9 14.9l6.9 5.4c1.6-4.7 6-8.2 11.2-8.2Z" />
  </svg>;
}

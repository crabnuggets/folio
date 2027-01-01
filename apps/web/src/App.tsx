import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Session, GoTrueClient } from '@supabase/auth-js';
import { ApiClient, errorMessage, isUncertain } from './lib/api';
import { tokenExpiry } from './lib/session';
import { authStorage, authStorageKey, installed, loadBrowserAuth, signInWithGoogle, signOutOthers, type BrowserAuth } from './lib/googleAuth';
import { Brand } from './components/Brand';
import { SignInFrame } from './components/SignInFrame';
import { SignIn } from './SignIn';
import { Landing } from './landing/Landing';
import { MonthlySheet } from './MonthlySheet';
import { OAuthConsent } from './OAuthConsent';

const api = new ApiClient();
// The free host sleeps when idle and takes up to a minute to answer again.
const retryMs = 3000;
const waiting = () => navigator.onLine === false ? "You're offline. Folio continues when you reconnect." : "Folio's server is waking up. This can take a minute.";
const hasSavedSession = () => { try { return authStorage().getItem(authStorageKey) !== null; } catch { return false; } };
export function App() {
  // Chosen once: the address changes as you sign in and out, and the open sheet must survive that.
  const [view] = useState(() => {
    const path = window.location.pathname;
    if (path === '/auth/callback') return 'callback';
    // Apps installed before /sign-in existed still open at the root.
    return path === '/' && !installed() && !hasSavedSession() ? 'landing' : 'app';
  });
  return view === 'callback' ? <GoogleCallback /> : view === 'landing' ? <Landing /> : <SignedInApp />;
}

function GoogleCallback() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    window.history.replaceState(null, '', '/auth/callback');
    if (window.opener) {
      window.opener.postMessage({ type: 'folio-google-callback', code }, window.location.origin);
      window.close();
    }
  }, []);
  return <SignInFrame><Brand /><p>Return to your Folio tab to finish signing in.</p></SignInFrame>;
}

function SignedInApp() {
  const queryClient = useQueryClient();
  const [signedIn, setSignedIn] = useState(false);
  const [started, setStarted] = useState(false);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [config, setConfig] = useState<BrowserAuth | null>(null);
  const [client, setClient] = useState<GoTrueClient | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const hasEdits = useRef(false);
  const authorizedSubject = useRef<string | null>(null);
  const validation = useRef(0);
  const acceptSessions = useRef(true);
  const expire = (showMessage = true) => {
    validation.current++; authorizedSubject.current = null;
    api.setToken(null); void queryClient.cancelQueries(); queryClient.clear(); setSignedIn(false); setRestoring(false);
    if (showMessage) setMessage('Your session expired. Sign in again to continue. Your unsaved edits and retry commands remain in this tab.');
  };
  api.onUnauthorized = expire;
  useEffect(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    const accept = async (client: GoTrueClient, session: Session | null) => {
      if (disposed || !acceptSessions.current) return;
      if (!session) {
        expire(authorizedSubject.current !== null);
        return;
      }
      if (authorizedSubject.current === session.user.id) {
        api.refreshToken(session.access_token); setExpiresAt(session.expires_at ? session.expires_at * 1000 : null);
        return;
      }
      authorizedSubject.current = null; setSignedIn(false);
      const attempt = ++validation.current;
      api.setToken(session.access_token);
      setRestoring(true);
      try {
        // An installed Folio opens with a saved session while the server may still be asleep.
        for (;;) {
          try { await api.get<'Settings'>('/settings'); break; } catch (error) {
            if (disposed || attempt !== validation.current) return;
            if (!isUncertain(error)) { api.setToken(null); setSignedIn(false); setMessage(errorMessage(error)); void client.signOut({ scope: 'local' }); return; }
            setMessage(waiting());
            await new Promise(resolve => setTimeout(resolve, retryMs));
            if (disposed || attempt !== validation.current) return;
          }
        }
        if (disposed || attempt !== validation.current) return;
        authorizedSubject.current = session.user.id;
        setExpiresAt(session.expires_at ? session.expires_at * 1000 : null);
        setMessage(''); setStarted(true); setSignedIn(true);
      } finally { if (!disposed && attempt === validation.current) setRestoring(false); }
    };
    let retry: ReturnType<typeof setTimeout> | undefined;
    const start = () => void loadBrowserAuth().then(({ config, client }) => {
      if (disposed) return;
      setMessage(''); setConfig(config); setClient(client);
      if (!client) return;
      const { data } = client.onAuthStateChange((_event, session) => {
        // Defer API work until the auth client's event callback releases its lock.
        setTimeout(() => void accept(client, session), 0);
      });
      unsubscribe = () => data.subscription.unsubscribe();
      void client.getSession().then(({ error }) => {
        if (!disposed && error) setMessage('Your session could not be restored. Sign in again.');
      });
    }).catch(() => { if (!disposed) { setMessage(waiting()); retry = setTimeout(start, retryMs); } });
    start();
    return () => { disposed = true; clearTimeout(retry); unsubscribe?.(); validation.current++; };
  }, [queryClient]);
  // The sheet lives at the root and sign-in at /sign-in. Other paths, such as consent, keep their own.
  useEffect(() => {
    if (['/', '/sign-in'].includes(window.location.pathname)) window.history.replaceState(null, '', signedIn ? '/' : '/sign-in');
  }, [signedIn]);
  useEffect(() => {
    if (!signedIn || expiresAt == null) return;
    const timer = setTimeout(expire, Math.max(0, Math.min(expiresAt - Date.now(), 2147483647)));
    return () => clearTimeout(timer);
  }, [signedIn, expiresAt]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (hasEdits.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  const logout = () => {
      acceptSessions.current = false;
      validation.current++; authorizedSubject.current = null;
      api.setToken(null); void queryClient.cancelQueries(); queryClient.clear(); setStarted(false); setSignedIn(false); setRestoring(false); hasEdits.current = false;
      setMessage('Signed out. Financial data was cleared from this tab.');
      if (client) {
        setBusy(true);
        void client.signOut({ scope: 'local' }).then(({ error }) => {
          if (error) {
            client.stopAutoRefresh(); authStorage().removeItem(authStorageKey);
            setMessage('Signed out of this tab. The server could not revoke the session.');
          }
        }).finally(() => setBusy(false));
      }
    };
  return <>
    {!signedIn && <SignIn config={config} google={client !== null} busy={busy || restoring} message={message} onGoogle={() => {
      if (!client) return;
      acceptSessions.current = true; client.startAutoRefresh();
      setBusy(true); setMessage('');
      void signInWithGoogle(client).catch(error => setMessage(errorMessage(error))).finally(() => setBusy(false));
    }} onToken={async token => {
      api.setToken(token);
      try {
        await api.get<'Settings'>('/settings');
        setExpiresAt(tokenExpiry(token)); setMessage(''); setStarted(true); setSignedIn(true);
      } catch (error) { api.setToken(null); throw error; }
    }} />}
    {started && <div hidden={!signedIn}>{window.location.pathname === '/oauth/consent' && client
      // Mount consent only once signed in: it loads the request with this tab's session.
      ? signedIn && <OAuthConsent client={client} clientID={config?.mcp_client_id} onLogout={logout} />
      : <MonthlySheet api={api} signedIn={signedIn} onDirty={value => { hasEdits.current = value; }} onSignOutOthers={client ? () => signOutOthers(client) : undefined} onLogout={logout} />}</div>}
  </>;
}

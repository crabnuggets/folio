import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from '../src/App';
import type { S } from '../src/lib/api';

const session = { access_token: 'synthetic-saved-session-token', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: '11111111-1111-4111-8111-111111111111' } };
// An installed Folio starts with the session it saved on the device.
vi.mock('../src/lib/googleAuth', () => ({
  authStorageKey: 'folio-auth', authStorage: () => sessionStorage, installed: () => false, signInWithGoogle: async () => {},
  loadBrowserAuth: async () => ({ config: { development_key: false }, client: {
    onAuthStateChange: (listener: (event: string, saved: typeof session) => void) => { setTimeout(() => listener('INITIAL_SESSION', session), 0); return { data: { subscription: { unsubscribe() {} } } }; },
    getSession: async () => ({ data: { session }, error: null }), startAutoRefresh() {}, stopAutoRefresh() {},
  } }),
}));
beforeEach(() => { window.history.replaceState(null, '', '/'); sessionStorage.setItem('folio-auth', JSON.stringify(session)); });
afterEach(() => { sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); });
const settings: S['Settings'] = { currency: 'SGD', currency_exponent: 2, timezone: 'Asia/Singapore', version: 1 };
const emptySheet: S['MonthlySheet'] = { month: '2026-10', version: 1, currency: 'SGD', currency_exponent: 2, currency_locked: false, undo_token: null, money_in_minor: '0', money_out_minor: '0', remainder_minor: '0', missing_count: 0, categories: [], sections: [] };

it('keeps a saved session and tries again while the server wakes', async () => {
  let asleep = true;
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async input => {
    const url = String(input);
    if (url.endsWith('/settings')) { if (asleep) { asleep = false; throw new TypeError('Synthetic sleeping server'); } return Response.json(settings); }
    return url.includes('monthly-item-suggestions') ? new Response('{"items":[]}') : Response.json(emptySheet);
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })}><App /></QueryClientProvider>);
  await screen.findByText(/server is waking up/);
  // The owner is not asked to sign in again while Folio waits.
  expect(screen.getByRole('button', { name: 'Signing in…' })).toHaveProperty('disabled', true);
  await screen.findByRole('heading', { name: 'Monthly remainder' }, { timeout: 8000 });
  expect(screen.queryByText(/server is waking up/)).toBeNull();
}, 15000);

it('offers sign-in again when the server rejects the saved session', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json({ error: { code: 'UNAUTHENTICATED', message: 'Authentication is required' } }, { status: 401 })));
  render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>);
  await screen.findByText(/session expired/);
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toHaveProperty('disabled', false);
});

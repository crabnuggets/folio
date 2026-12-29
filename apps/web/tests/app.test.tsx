import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from '../src/App';
import { ApiClient, type S } from '../src/lib/api';
import { MonthlySheet } from '../src/MonthlySheet';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const settings: S['Settings'] = { currency: 'SGD', currency_exponent: 2, timezone: 'Asia/Singapore', version: 1 };
const emptySheet: S['MonthlySheet'] = { month: '2026-10', version: 1, currency: 'SGD', currency_exponent: 2, currency_locked: false, undo_token: null, money_in_minor: '0', money_out_minor: '0', remainder_minor: '0', missing_count: 0, categories: [], sections: [{ id: 'income', name: 'Income', direction: 'in', amount_label: 'Amount', total_minor: '0', missing_count: 0, items: [] }] };
function mount() { window.history.replaceState(null, '', '/sign-in'); render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })}><App /></QueryClientProvider>); }
function transport() { return vi.fn<typeof fetch>(async (input, init) => {
  const url = String(input); if (url.endsWith('/settings')) return new Response(JSON.stringify(settings));
  if (url === '/auth/config') return new Response('{"development_key":true}');
  if (url.endsWith('/open')) return new Response(JSON.stringify(emptySheet)); if (url.includes('monthly-item-suggestions')) return new Response('{"items":[]}');
  if (init?.method !== 'GET') throw new TypeError('Synthetic connection loss'); return new Response(JSON.stringify(emptySheet));
}); }
const selectedMonth = () => screen.getByRole('group', { name: 'Month' }).querySelector<HTMLButtonElement>('[aria-pressed="true"]');
async function signIn() { fireEvent.change(await screen.findByLabelText('Access token', { exact: false }), { target: { value: 'synthetic-test-only-bearer' } }); fireEvent.click(screen.getByRole('button', { name: 'Sign in' })); await screen.findByRole('heading', { name: 'Monthly remainder' }); }
it('keeps month controls disabled until the latest load finishes', async () => {
  let settingsReads = 0;
  let releaseOld = () => {};
  let releaseNew = () => {};
  const oldSettings = new Promise<void>(resolve => { releaseOld = resolve; });
  const newSettings = new Promise<void>(resolve => { releaseNew = resolve; });
  const opened: string[] = [];
  const api = new ApiClient(async input => {
    const path = String(input);
    if (path.endsWith('/settings')) {
      const read = ++settingsReads;
      if (read === 2) await oldSettings;
      if (read === 3) await newSettings;
      return new Response(JSON.stringify(settings));
    }
    const selectedMonth = path.match(/monthly-sheets\/(\d{4}-\d{2})\/open$/)?.[1];
    if (selectedMonth) {
      opened.push(selectedMonth);
      return new Response(JSON.stringify({ ...emptySheet, month: selectedMonth }));
    }
    return new Response(JSON.stringify({ available: false, connected: false, sharing: false, models: [], reason: '' }));
  });
  api.setToken('synthetic-test-only-bearer');
  render(<StrictMode><QueryClientProvider client={new QueryClient()}><MonthlySheet api={api} signedIn onDirty={() => {}} onLogout={() => {}} /></QueryClientProvider></StrictMode>);
  await waitFor(() => expect(settingsReads).toBe(2));
  await act(async () => {}); // Settle the earlier response while the latest stays blocked.
  const next = screen.getByRole('button', { name: 'Next year' });
  expect(next).toHaveProperty('disabled', true);
  await act(async () => { releaseOld(); });
  await screen.findByRole('heading', { name: 'Monthly remainder' });
  const nextMonth = `${Number(opened[0].slice(0, 4)) + 1}${opened[0].slice(4)}`;
  fireEvent.click(next);
  await waitFor(() => expect(settingsReads).toBe(3));
  expect(screen.getByRole('button', { name: 'Next year' })).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: 'Previous year' })).toHaveProperty('disabled', true);
  await act(async () => { releaseNew(); });
  expect(opened).toContain(nextMonth);
});
it('preserves add values and blocks month change after an uncertain write', async () => {
  vi.stubGlobal('fetch', transport()); mount(); await signIn(); fireEvent.click(screen.getByRole('button', { name: 'Add item to Income' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Name' }), { target: { value: 'Salary' } }); fireEvent.change(screen.getByLabelText('Amount', { exact: true }), { target: { value: '6400' } }); fireEvent.click(screen.getByRole('button', { name: 'Save item' }));
  await screen.findByRole('button', { name: 'Try again' }); expect(screen.getByLabelText('Amount', { exact: true })).toHaveProperty('value', '6400'); expect(selectedMonth()).toHaveProperty('disabled', true); expect(screen.getByRole('button', { name: 'Next year' })).toHaveProperty('disabled', true); fireEvent.click(screen.getByRole('button', { name: 'Menu' })); expect(screen.getByRole('button', { name: 'Sign out' })).toHaveProperty('disabled', true); expect(screen.queryByRole('navigation')).toBeNull();
});
it('clears private state on sign out and never persists the bearer', async () => {
  const storage = vi.spyOn(Storage.prototype, 'setItem'); vi.stubGlobal('fetch', transport()); mount(); await signIn();
  expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
  const header = screen.getByRole('banner'); expect(header.contains(screen.getByRole('button', { name: 'Export data' }))).toBe(true); expect(header.contains(screen.getByRole('button', { name: 'Sign out' }))).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await screen.findByRole('button', { name: 'Sign in' }); expect(screen.queryByRole('heading', { name: 'Monthly remainder' })).toBeNull(); expect(storage).not.toHaveBeenCalled(); storage.mockRestore();
});

it('ignores a delayed StrictMode startup load after changing the reporting month', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-01T04:00:00Z'));
  let changingMonth = false; let settingsCount = 0;
  let releasePrevious = () => {}; let releaseCurrent = () => {}; let currentStarted = () => {};
  const current = new Promise<void>(resolve => { currentStarted = resolve; });
  const api = new ApiClient(async input => {
    const url = String(input);
    if (url.endsWith('/settings')) {
      settingsCount++;
      if (changingMonth) await new Promise<void>(resolve => { releaseCurrent = resolve; currentStarted(); });
      else if (settingsCount === 1) await new Promise<void>(resolve => { releasePrevious = resolve; });
      return Response.json(settings);
    }
    return Response.json({ ...emptySheet, month: url.includes('/2026-10/') ? '2026-10' : '2026-11', remainder_minor: url.includes('/2026-10/') ? '10000' : '0' });
  });
  api.setToken('synthetic-test-only-bearer');
  render(<StrictMode><QueryClientProvider client={new QueryClient()}><MonthlySheet api={api} signedIn onDirty={() => {}} onLogout={() => {}} /></QueryClientProvider></StrictMode>);
  try {
    await screen.findByRole('heading', { name: 'Monthly remainder' }); changingMonth = true;
    fireEvent.click(screen.getByRole('button', { name: 'October 2026' }));
    await current;
    await act(async () => { releasePrevious(); });
    await act(async () => { releaseCurrent(); });
    await waitFor(() => expect(screen.getByRole('region', { name: 'Monthly summary' }).textContent).toContain('SGD 100.00'));
  } finally { releasePrevious(); releaseCurrent(); }
});
it('opens a year list from the year and keeps the month when a year is picked', async () => {
  const opened: string[] = [];
  const api = new ApiClient(async input => {
    const path = String(input);
    if (path.endsWith('/settings')) return new Response(JSON.stringify(settings));
    const month = path.match(/monthly-sheets\/(\d{4}-\d{2})\/open$/)?.[1];
    if (month) { opened.push(month); return new Response(JSON.stringify({ ...emptySheet, month })); }
    return new Response(JSON.stringify({ available: false, connected: false, sharing: false, models: [], reason: '' }));
  });
  api.setToken('synthetic-test-only-bearer');
  render(<QueryClientProvider client={new QueryClient()}><MonthlySheet api={api} signedIn onDirty={() => {}} onLogout={() => {}} /></QueryClientProvider>);
  await screen.findByRole('heading', { name: 'Monthly remainder' });
  const [year, month] = opened[0].split('-');
  const trigger = screen.getByRole('button', { name: `${year}, choose a year` });
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(trigger);
  const list = screen.getByRole('list', { name: 'Year' });
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  const options = Array.from(list.querySelectorAll('button')).map(option => option.textContent);
  expect(options).toEqual([-3, -2, -1, 0, 1].map(delta => `${Number(year) + delta}${delta === 0 ? 'This year' : ''}`));
  expect(document.activeElement?.textContent).toBe(`${year}This year`);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.queryByRole('list', { name: 'Year' })).toBeNull();
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: String(Number(year) - 2) }));
  expect(screen.queryByRole('list', { name: 'Year' })).toBeNull();
  await waitFor(() => expect(opened).toContain(`${Number(year) - 2}-${month}`));
  expect(selectedMonth()?.getAttribute('aria-label')).toMatch(new RegExp(`${Number(year) - 2}$`));
});

it('opens an app installed before the landing page on sign-in', async () => {
  window.history.replaceState(null, '', '/'); vi.stubGlobal('fetch', transport());
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(display-mode: standalone)', addEventListener() {}, removeEventListener() {} }));
  render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>);
  await screen.findByRole('heading', { name: 'Sign in to Folio.' }); expect(screen.queryByRole('link', { name: 'About Folio' })).toBeNull();
});
it('introduces Folio at the root and keeps the address in step with signing in and out', async () => {
  window.history.replaceState(null, '', '/'); const fetch = transport(); vi.stubGlobal('fetch', fetch);
  render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('sheet for each month.');
  for (const link of screen.getAllByRole('link', { name: 'Sign in' })) expect(link.getAttribute('href')).toBe('/sign-in');
  expect(screen.queryByLabelText('Access token', { exact: false })).toBeNull(); expect(fetch).not.toHaveBeenCalled();
  cleanup(); mount(); await signIn(); expect(window.location.pathname).toBe('/');
  fireEvent.click(screen.getByRole('button', { name: 'Menu' })); fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await screen.findByRole('button', { name: 'Sign in' }); expect(window.location.pathname).toBe('/sign-in');
});

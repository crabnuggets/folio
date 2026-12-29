import { randomUUID } from 'node:crypto';
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import type { components } from '../src/lib/schema';
type S = components['schemas'];
export const bearer = 'folio-browser-e2e-synthetic-bearer-only';
export const month = '2026-10';
export const sectionIds = { income: '00000000-0000-4000-8000-000000000001', otherIn: '00000000-0000-4000-8000-000000000002', recurring: '00000000-0000-4000-8000-000000000003', cards: '00000000-0000-4000-8000-000000000004', otherOut: '00000000-0000-4000-8000-000000000005' };
export class Backend {
  constructor(readonly request: APIRequestContext) {}
  async get<K extends keyof S>(path: string): Promise<S[K]> {
    const response = await this.request.get(`/api/v1${path}`);
    expect(response.status(), await response.text()).toBe(200); return response.json();
  }
  async post<K extends keyof S>(path: string, data: unknown, options: { status?: number; version?: number; key?: string; method?: 'POST' | 'PUT' } = {}): Promise<S[K]> {
    const response = await this.request.fetch(`/api/v1${path}`, { method: options.method ?? 'POST', data, headers: { 'Idempotency-Key': options.key ?? randomUUID(), ...(options.version == null ? {} : { 'If-Match': `"${options.version}"` }) } });
    expect(response.status(), await response.text()).toBe(options.status ?? 200); return response.json();
  }
  async open(selectedMonth = month) { return this.post<'MonthlySheet'>(`/monthly-sheets/${selectedMonth}/open`, {}); }
  async add(name: string, amount: string, section = sectionIds.income, prefs: { repeat_monthly?: boolean; usual_amount_minor?: string | null } = {}, selectedMonth = month) {
    const sheet = await this.open(selectedMonth);
    return this.post<'MonthlySheet'>(`/monthly-sheets/${selectedMonth}/items`, { name, amount_minor: amount, section_id: section, ...prefs }, { version: sheet.version });
  }
}
export const test = base.extend<{ backend: Backend }>({ backend: [async ({ playwright, baseURL }, use) => {
  const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${bearer}` } });
  const reset = await request.post('/__e2e/reset'); expect(reset.status()).toBe(204);
  await use(new Backend(request)); await request.dispose();
}, { auto: true }] });
export { expect };
export async function signIn(page: Page) {
  await page.goto('/sign-in'); await page.getByLabel('Access token', { exact: false }).fill(bearer);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add item to Income', exact: true })).toBeEnabled();
  await selectMonth(page, month);
  await expect(page.getByRole('button', { name: 'Add item to Income', exact: true })).toBeEnabled();
}
/** The selected month tab. It is disabled, like every month control, while changes are unsaved. */
export const selectedMonth = (page: Page) => page.getByRole('group', { name: 'Month', exact: true }).getByRole('button', { pressed: true });
const monthIndex = (label: string) => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat('en', { month: 'long' }).format(new Date(2020, i, 1))).indexOf(label.split(' ')[0]);
export async function selectMonth(page: Page, selectedMonthValue: string) {
  const monthName = new Intl.DateTimeFormat('en', { month: 'long' }).format(new Date(2020, Number(selectedMonthValue.slice(5)) - 1, 1));
  const target = Number(selectedMonthValue.slice(0, 4));
  const label = `${monthName} ${target}`;
  const group = page.getByRole('group', { name: 'Month', exact: true });
  for (let step = 0; step < 40; step++) {
    await expect(selectedMonth(page)).toBeEnabled();
    const current = (await selectedMonth(page).getAttribute('aria-label'))!;
    if (current === label) return;
    const year = Number(current.slice(-4));
    const tab = group.getByRole('button', { name: label, exact: true });
    if (await tab.count()) {
      const opened = page.waitForRequest(request => request.url().endsWith(`/monthly-sheets/${selectedMonthValue}/open`));
      await tab.click(); await (await opened).response();
    } else if (year !== target) {
      // The year stepper keeps the month and loads it in the next or previous year.
      await page.getByRole('button', { name: year < target ? 'Next year' : 'Previous year', exact: true }).click();
    } else {
      // A phone shows five months; walk towards the target from the nearest edge.
      const tabs = group.getByRole('button', { name: / \d{4}$/ });
      const later = year * 12 + monthIndex(current) < target * 12 + monthIndex(label);
      await (later ? tabs.last() : tabs.first()).click();
    }
  }
  await expect(selectedMonth(page)).toHaveAccessibleName(label);
  await expect(selectedMonth(page)).toBeEnabled();
}
export async function openMenu(page: Page) {
  await page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true }).click();
}
export async function addItem(page: Page, section: string, name: string, amount: string, repeat = false, usual = false) {
  const region = page.getByRole('region', { name: section, exact: true });
  await region.getByRole('button', { name: `Add item to ${section}`, exact: true }).click();
  const form = region.getByRole('form', { name: `Add item to ${section}` });
  await form.getByRole('combobox', { name: 'Name', exact: true }).fill(name);
  await form.getByLabel(section === 'Credit cards' ? 'Bill amount' : 'Amount', { exact: true }).fill(amount);
  if (repeat) await form.getByRole('switch', { name: 'Repeat monthly' }).check();
  if (usual) await form.getByLabel('Suggest this amount each month').check();
  await form.getByRole('button', { name: 'Save item', exact: true }).click();
  await expect(form).toHaveCount(0);
}
export async function noHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  expect(dimensions.document, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport + 1);
  expect(dimensions.body, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport + 1);
}

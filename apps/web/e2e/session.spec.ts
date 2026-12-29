import { test, expect, bearer, signIn, selectMonth, openMenu, noHorizontalOverflow } from './fixtures';

test('compiled app boots under Go CSP and preserves API/health routing', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const response = await page.goto('/monthly/sheet'); expect(response?.status()).toBe(200);
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'");
  await expect(page.getByLabel('Access token', { exact: false })).toBeVisible(); await noHorizontalOverflow(page); expect(errors).toEqual([]);
  for (const path of ['/healthz', '/readyz']) { const health = await request.get(path); expect(health.status()).toBe(200); expect(health.headers()['content-type']).toContain('application/json'); }
  expect((await request.get('/api/v1/settings')).status()).toBe(401);
});

test('invalid bearer is recoverable; sign out clears financial UI and token persistence', async ({ page }) => {
  await page.goto('/sign-in'); const token = page.getByLabel('Access token', { exact: false });
  await token.fill('invalid-synthetic-bearer-only'); await token.press('Enter'); await expect(page.getByRole('alert')).toContainText('valid bearer access token');
  await token.fill(bearer); await token.press('Enter'); await expect(page.getByRole('region', { name: 'Monthly summary' })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(bearer);
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
  await openMenu(page); await page.getByRole('banner').getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Access token', { exact: false })).toHaveValue(''); await expect(page.getByRole('region', { name: 'Monthly summary' })).toHaveCount(0);
  await page.reload(); await expect(page.getByLabel('Access token', { exact: false })).toBeVisible();
});

test('offline and failed read states preserve the sheet and recover without invented success', async ({ page, context }) => {
  await signIn(page); await context.setOffline(true); await expect(page.getByRole('status').filter({ hasText: 'Offline' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add item to Income', exact: true })).toBeDisabled(); await context.setOffline(false);
  await expect(page.getByRole('button', { name: 'Add item to Income', exact: true })).toBeEnabled();
  await page.route('**/api/v1/monthly-sheets/2026-11/open', route => route.abort('connectionfailed'));
  await selectMonth(page, '2026-11'); await expect(page.getByRole('button', { name: 'Retry loading' })).toBeVisible();
  await page.unroute('**/api/v1/monthly-sheets/2026-11/open'); await page.getByRole('button', { name: 'Retry loading' }).click();
  await expect(page.getByRole('region', { name: 'Income', exact: true })).toBeVisible();
});

test('320 CSS pixel reflow and keyboard controls preserve labelled card entry and focus', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 }); await signIn(page); await noHorizontalOverflow(page);
  // Month names fit inside their tabs, so neighbours never overlap.
  expect(await page.locator('.month-tab').evaluateAll(tabs => tabs.filter(tab => tab.scrollWidth > tab.clientWidth).map(tab => tab.textContent))).toEqual([]);
  const trigger = page.getByRole('button', { name: 'Add item to Credit cards' }); await trigger.focus(); await page.keyboard.press('Enter');
  const form = page.getByRole('form', { name: 'Add item to Credit cards' }); await expect(form.getByRole('combobox', { name: 'Name' })).toBeFocused();
  await expect(form.getByLabel('Bill amount', { exact: true })).toBeVisible(); await noHorizontalOverflow(page);
  await form.getByRole('combobox', { name: 'Name' }).fill('Phone card'); await page.keyboard.press('Tab');
  // History is empty, so the next input is the monthly bill amount.
  await expect(form.getByLabel('Bill amount', { exact: true })).toBeFocused(); await page.keyboard.type('12.34');
  await form.getByRole('button', { name: 'Save item' }).click();
  await expect(page.getByLabel('Bill amount for Phone card', { exact: true })).toBeFocused(); await noHorizontalOverflow(page);
});

test('the landing page introduces Folio and leads to sign-in', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await expect(page.getByRole('heading', { level: 1 })).toContainText('sheet for each month.'); await noHorizontalOverflow(page);
  await page.getByLabel('Rent amount').first().fill('1,000'); await expect(page.locator('.landing-figure')).toHaveText('2,027.55');
  await page.getByRole('link', { name: 'Sign in', exact: true }).first().click(); await expect(page).toHaveURL('/sign-in');
  const token = page.getByLabel('Access token', { exact: false }); await token.fill(bearer); await token.press('Enter');
  await expect(page.getByRole('region', { name: 'Monthly summary' })).toBeVisible(); await expect(page).toHaveURL('/'); expect(errors).toEqual([]);
});

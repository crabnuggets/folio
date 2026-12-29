import { test, expect, bearer } from './fixtures';

// Every other browser test runs without the service worker (see playwright.config.ts).
test.use({ serviceWorkers: 'allow' });

test('installable shell opens from its cache while the server is unreachable and caches no API response', async ({ page, context, request }) => {
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.headers()['cache-control']).toBe('no-cache');
  const { display, start_url, icons } = await manifest.json() as { display: string; start_url: string; icons: { src: string }[] };
  expect({ display, start_url }).toEqual({ display: 'standalone', start_url: '/sign-in' });
  for (const icon of icons) expect((await request.get(icon.src)).headers()['content-type']).toBe('image/png');
  expect((await request.get('/sw.js')).headers()['cache-control']).toBe('no-cache');

  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/sign-in'); await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const token = page.getByLabel('Access token', { exact: false });
  await token.fill(bearer); await token.press('Enter'); await expect(page.getByRole('region', { name: 'Monthly summary' })).toBeVisible();
  const cached = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const name of await caches.keys()) for (const entry of await (await caches.open(name)).keys()) paths.push(new URL(entry.url).pathname);
    return paths;
  });
  expect(cached).toContain('/index.html');
  expect(cached.filter(path => !/^\/(index\.html|assets\/[^/]+|[^/]+\.(js|ico|svg|webmanifest))$/.test(path))).toEqual([]);

  // A sleeping or unreachable server: the shell still paints, says why it waits, and recovers by itself.
  await context.setOffline(true); await page.goto('/sign-in');
  await expect(page.getByRole('status').filter({ hasText: "You're offline" })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Monthly summary' })).toHaveCount(0);
  await context.setOffline(false);
  await expect(token).toBeVisible(); await expect(page.getByRole('status').filter({ hasText: "You're offline" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

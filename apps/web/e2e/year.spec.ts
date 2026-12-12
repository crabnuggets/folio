import { test, expect, signIn, sectionIds, noHorizontalOverflow, selectedMonth } from './fixtures';

test('the year view shows a year read-only and opens the month behind an amount', async ({ page, backend }) => {
  const add = (month: string, name: string, amount: string | null, section: string, repeat = false) => backend.open(month).then(sheet =>
    backend.post<'MonthlySheet'>(`/monthly-sheets/${month}/items`, { name, amount_minor: amount, section_id: section, repeat_monthly: repeat }, { version: sheet.version }));
  for (const [month, card] of [['2026-08', '200000'], ['2026-09', '700000'], ['2026-10', '150000'], ['2026-11', '180000']] as const) {
    // Salary repeats from October, so it recurs into November blank.
    if (month !== '2026-11') await add(month, 'Salary', '620000', sectionIds.income, month === '2026-10');
    await add(month, 'Synthetic card', card, sectionIds.cards);
  }
  await add('2026-10', 'Bonus', '300000', sectionIds.income);
  // The gym sat in one section in August and in another from September.
  await add('2026-08', 'Gym', '10000', sectionIds.otherOut);
  await add('2026-09', 'Gym', '10000', sectionIds.recurring);
  await add('2026-10', 'Gym', '10000', sectionIds.recurring);
  await page.clock.setFixedTime(new Date('2026-11-15T04:00:00Z'));
  await signIn(page);

  const year = page.getByRole('button', { name: '2026, whole year', exact: true });
  await expect(year).toHaveAttribute('aria-pressed', 'false');
  await year.click();
  await expect(year).toHaveAttribute('aria-pressed', 'true');
  await expect(selectedMonth(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { name: '2026 remainder, January to November', exact: true })).toBeVisible();
  // Money in 21,600 minus money out 12,600. November's salary recurs in blank and is left out.
  const band = page.getByRole('region', { name: '2026 summary', exact: true });
  await expect(band.getByRole('status')).toContainText('9,000.00');
  await expect(band).toContainText('1 amount is still blank and left out');
  const notes = page.getByRole('region', { name: 'Worth a look', exact: true });
  await expect(notes).toContainText('September, by 900');
  await expect(notes).toContainText('October, 7,600');
  await expect(notes.getByRole('button', { name: 'Open November 2026, 1 blank', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open September 2026. Money in 6,200.00, money out 7,100.00, remainder −900.00', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open December 2026. No amounts yet', exact: true })).toBeVisible();

  // On a phone a section shows its subtotal and folds its items away.
  const recurring = page.getByRole('region', { name: 'Recurring expenses', exact: true });
  const fold = recurring.getByRole('button', { name: 'Show 1 item', exact: true });
  if (await fold.isVisible()) await fold.click();
  await expect(recurring).toContainText('In Other money out until August');
  await recurring.getByRole('button', { name: 'Show each month of Gym', exact: true }).click();
  await expect(recurring.getByRole('button', { name: 'September: 100.00. Open September 2026', exact: true })).toBeVisible();
  await noHorizontalOverflow(page);

  await page.getByRole('radio', { name: 'By category', exact: true }).check();
  await expect(page.getByRole('region', { name: 'Money out by category', exact: true })).toContainText('No category');
  await noHorizontalOverflow(page);

  // Reading the year opened no month.
  const summary = await backend.get<'MonthlySummary'>('/monthly-summary?from=2026-01&to=2026-12');
  expect(summary.months.filter(entry => entry.opened).map(entry => entry.month)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11']);

  // Another year is read without opening one of its months.
  await page.getByRole('button', { name: 'Previous year', exact: true }).click();
  await expect(page.getByRole('region', { name: '2025 summary', exact: true })).toContainText('No amounts yet');
  expect((await backend.get<'MonthlySummary'>('/monthly-summary?from=2025-01&to=2025-12')).months.some(entry => entry.opened)).toBe(false);
  await page.getByRole('button', { name: 'Next year', exact: true }).click();

  // The table has every amount with its cents, and an amount opens its month with that amount focused.
  await page.getByRole('button', { name: 'Table of every amount', exact: true }).click();
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Synthetic card, September: 7,000.00. Open September 2026', exact: true }).click();
  await expect(selectedMonth(page)).toHaveAccessibleName('September 2026');
  await expect(year).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByLabel('Bill amount for Synthetic card', { exact: true })).toBeFocused();
});

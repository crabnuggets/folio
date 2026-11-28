import { test, expect, signIn, sectionIds, month } from './fixtures';

test('a long row note stops cleanly above the explanations', async ({ page, backend }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone-chromium', 'Notes wrap to two lines only on phones.');
  const note = 'Everyday card statement for the month, with a refund and a cash rebate taken off the travel booking before the total';
  const added = await backend.add('Everyday card', '120000', sectionIds.cards);
  const item = added.sections.flatMap(section => section.items).find(entry => entry.name === 'Everyday card')!;
  await backend.post<'MonthlySheet'>(`/monthly-sheets/${month}/items/${item.id}`, {
    name: item.name, section_id: item.section_id, amount_minor: item.amount_minor, repeat_monthly: false, usual_amount_minor: null, note,
    explanations: [{ name: 'Travel booking, less a refund and a cash rebate taken off the total', amount_minor: '40000' }, { name: 'Groceries', amount_minor: '20000' }],
  }, { method: 'PUT', version: added.version });
  await signIn(page);
  const noteBox = page.locator('.sheet-row').filter({ has: page.getByLabel('Bill amount for Everyday card', { exact: true }) }).locator('.item-note');
  await expect(noteBox).toBeVisible();
  const geometry = await noteBox.evaluate(element => {
    const box = element.getBoundingClientRect();
    const list = element.closest('.sheet-row')!.querySelector('.explanation-list')!.getBoundingClientRect();
    return { height: box.height, bottom: box.bottom, lineHeight: parseFloat(getComputedStyle(element).lineHeight), listTop: list.top, clipped: element.scrollHeight > element.clientHeight };
  });
  // The clipping box holds two whole lines only: any extra height exposes the top of the next line.
  expect(geometry.clipped, JSON.stringify(geometry)).toBe(true);
  expect(geometry.height, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.lineHeight * 2 + 1);
  expect(geometry.bottom, JSON.stringify(geometry)).toBeLessThan(geometry.listTop);
});

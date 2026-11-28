import { test, expect, signIn, sectionIds, month } from './fixtures';

test('a long row note stops cleanly above the explanations', async ({ page, backend }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone-chromium', 'Notes wrap to two lines only on phones.');
  const note = 'Citi Cash Back+ Mastercard statement dated 19 Nov 2026, card ending 1234, with a refund and cash rebates applied';
  const added = await backend.add('Citi Cash Back+ card', '139003', sectionIds.cards);
  const item = added.sections.flatMap(section => section.items).find(entry => entry.name === 'Citi Cash Back+ card')!;
  await backend.post<'MonthlySheet'>(`/monthly-sheets/${month}/items/${item.id}`, {
    name: item.name, section_id: item.section_id, amount_minor: item.amount_minor, repeat_monthly: false, usual_amount_minor: null, note,
    explanations: [{ name: 'DCL Ship Adventure S$1,232.93, less S$591.69 refund and S$200 cash rebates', amount_minor: '44124' }, { name: 'MyProtein', amount_minor: '25004' }],
  }, { method: 'PUT', version: added.version });
  await signIn(page);
  const row = page.locator('.sheet-row').filter({ has: page.getByLabel('Bill amount for Citi Cash Back+ card', { exact: true }) });
  const noteBox = row.locator('.item-note');
  await expect(noteBox).toBeVisible();
  await row.screenshot({ path: testInfo.outputPath('row.png') });
  const geometry = await noteBox.evaluate(element => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const list = element.closest('.sheet-row')!.querySelector('.explanation-list')!.getBoundingClientRect();
    return { height: box.height, bottom: box.bottom, lineHeight: parseFloat(style.lineHeight), paddingTop: parseFloat(style.paddingTop), paddingBottom: parseFloat(style.paddingBottom), listTop: list.top, clipped: element.scrollHeight > element.clientHeight };
  });
  // A clamped note shows whole lines only: any bottom padding inside the clipping box exposes the top of the next line.
  expect(geometry.clipped, JSON.stringify(geometry)).toBe(true);
  expect(geometry.height - geometry.paddingTop - geometry.paddingBottom, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.lineHeight * 2 + 1);
  expect(geometry.paddingBottom, JSON.stringify(geometry)).toBe(0);
  expect(geometry.bottom, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.listTop);
});

import { test, expect, signIn, sectionIds, noHorizontalOverflow, month } from './fixtures';

const groceries = '00000000-0000-4000-8000-000000000107';
const travel = '00000000-0000-4000-8000-000000000118';

test('an amount that differs from its recent average says so on its row and in the summary', async ({ page, backend }) => {
  const bill = async (selectedMonth: string, amount: string, travelPart: string) => {
    const added = await backend.add('Synthetic Visa', amount, sectionIds.cards, {}, selectedMonth);
    const card = added.sections.flatMap(section => section.items).find(entry => entry.name === 'Synthetic Visa')!;
    await backend.post<'MonthlySheet'>(`/monthly-sheets/${selectedMonth}/items/${card.id}`, {
      name: card.name, section_id: card.section_id, amount_minor: amount, repeat_monthly: false, usual_amount_minor: null, note: '',
      explanations: [{ name: 'Supermarket', amount_minor: '60000', category_id: groceries }, { name: 'Flights', amount_minor: travelPart, category_id: travel }],
    }, { method: 'PUT', version: added.version });
  };
  for (const earlier of ['2026-07', '2026-08', '2026-09']) await bill(earlier, '100000', '10000');
  await bill(month, '140000', '50000');
  await backend.add('Salary', '300000');
  await signIn(page);

  const row = page.locator('.sheet-row', { hasText: 'Synthetic Visa' });
  await expect(row).toContainText('40% above its recent average of 1,000.00, mostly Travel.');
  const summary = page.getByRole('region', { name: 'Amounts that differ', exact: true });
  await expect(summary).toContainText('1 amount differs from its recent average');
  await expect(summary).toContainText('40% above');
  await expect(page.locator('.item-difference')).toHaveCount(1);
  await noHorizontalOverflow(page);

  // The summary entry goes to the amount, and an amount back near the average says nothing.
  await summary.getByRole('button', { name: 'Synthetic Visa', exact: true }).click();
  const amount = page.getByLabel('Bill amount for Synthetic Visa', { exact: true });
  await expect(amount).toBeFocused();
  await amount.fill('1150');
  await amount.press('Enter');
  await expect(summary).toHaveCount(0);
  await expect(row).not.toContainText('recent average');
});

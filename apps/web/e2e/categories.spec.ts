import { test, expect, signIn, sectionIds, noHorizontalOverflow, month, openMenu } from './fixtures';

test('categories are chosen on items and explanations, counted once by category, and managed', async ({ page, backend }) => {
  await backend.add('Salary', '300000');
  const added = await backend.add('Synthetic Visa', '50000', sectionIds.cards);
  const card = added.sections.flatMap(section => section.items).find(entry => entry.name === 'Synthetic Visa')!;
  await backend.post<'MonthlySheet'>(`/monthly-sheets/${month}/items/${card.id}`, {
    name: card.name, section_id: card.section_id, amount_minor: card.amount_minor, repeat_monthly: false, usual_amount_minor: null, note: '',
    explanations: [{ name: 'Lunch', amount_minor: '2000' }, { name: 'Shoes', amount_minor: '10000' }],
  }, { method: 'PUT', version: added.version });
  const items = async () => (await backend.get<'MonthlySheet'>(`/monthly-sheets/${month}`)).sections.flatMap(section => section.items);
  await signIn(page);

  // An item takes a category in its details.
  await page.getByRole('button', { name: 'Salary', exact: true }).click();
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Salary' });
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(page.getByLabel('Category', { exact: true })).toHaveCount(0);
  // An explanation takes one where it is listed, and saves at once.
  await page.getByLabel('Category for Lunch', { exact: true }).selectOption({ label: 'Food and drink' });
  await expect(page.getByLabel('Category for Lunch', { exact: true })).toHaveValue(/.+/);
  await expect.poll(async () => (await items()).find(item => item.name === 'Synthetic Visa')?.explanations?.[0].category_id).toBeTruthy();
  expect((await items()).find(item => item.name === 'Salary')?.category_id).toBeTruthy();

  // The month by category counts every amount once, and says what has no category.
  await openMenu(page);
  await page.getByRole('button', { name: 'October by category', exact: true }).click();
  const out = page.getByRole('region', { name: 'Money out by category', exact: true });
  await expect(out.getByRole('button', { name: /No category/ })).toContainText('480.00');
  await expect(out.getByRole('button', { name: /Food and drink/ })).toContainText('20.00');
  await expect(page.getByRole('region', { name: 'Money in by category', exact: true }).getByRole('button', { name: /Salary/ })).toContainText('3,000.00');
  await expect(page.getByText('2 amounts, 480.00 in total, have no category.')).toBeVisible();
  await out.getByRole('button', { name: /No category/ }).click();
  await expect(out.getByText('Unexplained part')).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();

  // Add, rename and remove. Removing leaves the amounts and can be undone.
  await openMenu(page);
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  await page.getByLabel('New category', { exact: true }).fill('Gifts');
  await page.getByRole('button', { name: 'Add category', exact: true }).click();
  await expect(page.getByLabel('Name of Gifts', { exact: true })).toBeVisible();
  await page.getByLabel('Name of Food and drink', { exact: true }).fill('Eating out');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByLabel('Name of Eating out', { exact: true })).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Remove Eating out', exact: true }).click();
  await expect(page.getByLabel('Name of Eating out', { exact: true })).toHaveCount(0);
  expect((await items()).find(item => item.name === 'Synthetic Visa')?.explanations?.[0].category_id).toBeFalsy();
  // The dialog covers the page, so Undo is offered inside it.
  await page.getByRole('dialog').getByRole('button', { name: 'Undo remove', exact: true }).click();
  await expect(page.getByLabel('Name of Eating out', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByLabel('Category for Lunch', { exact: true }).locator('option:checked')).toHaveText('Eating out');
  const sheet = await backend.get<'MonthlySheet'>(`/monthly-sheets/${month}`);
  expect(sheet.categories.map(category => category.name)).toEqual(expect.arrayContaining(['Eating out', 'Gifts']));
  expect(sheet.money_out_minor).toBe('50000');
});

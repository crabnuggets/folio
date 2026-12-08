import { test, expect, selectedMonth, signIn, sectionIds, noHorizontalOverflow, month, openMenu } from './fixtures';

import type { Locator } from '@playwright/test';
/** The amount beside one explanation. A row also holds its category list, so the row's text is more than a name and an amount. */
const amountOf = (list: Locator, name: string) => list.locator('dt').filter({ hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[last()]');

test('explanations stay within the parent, support partial amounts, removal and Undo', async ({ page, backend }) => {
  await backend.add('Maybank XL Cashback', '128000', sectionIds.cards);
  await signIn(page);
  const parent = page.getByRole('button', { name: 'Maybank XL Cashback', exact: true });
  const summary = page.getByLabel('Explanations for Maybank XL Cashback', { exact: true });
  const bill = page.getByLabel('Bill amount for Maybank XL Cashback', { exact: true });
  await expect(page.getByText('Unexplained', { exact: true })).toHaveCount(0);
  await parent.click();
  for (const [name, value] of [['Groceries', '342.80'], ['Dining', '185.50']]) {
    await page.getByRole('button', { name: 'Add explanation', exact: true }).click();
    const row = page.locator('.explanation-fields').last();
    await expect(row.getByRole('textbox').first()).toBeFocused();
    await row.getByRole('textbox').first().fill(name);
    await row.getByRole('textbox').last().fill(value);
  }
  await expect(selectedMonth(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(summary).toContainText('Groceries');
  await expect(summary).toContainText('751.70');
  await expect(summary.getByRole('button')).toHaveCount(0);
  await expect(page.getByLabel('Credit cards subtotal')).toHaveText('1,280.00');
  await bill.fill('500'); await bill.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Explanations cannot exceed');
  await page.getByRole('button', { name: 'Discard edit', exact: true }).click();
  await parent.click();
  await expect(page.getByRole('button', { name: 'Clear amount', exact: true })).toBeDisabled();
  await page.locator('.explanation-fields').last().getByRole('textbox').last().fill('1,000');
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Explanations cannot exceed');
  await page.locator('.explanation-fields').last().getByRole('textbox').last().fill('937.20');
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(summary).toBeVisible();
  await expect(page.getByText('Unexplained', { exact: true })).toHaveCount(0);
  await parent.click();
  await page.getByRole('button', { name: 'Remove explanation 1', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Explanation 1', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Remove explanation 1', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Add explanation', exact: true })).toBeFocused();
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(summary).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(summary).toContainText('Groceries');
  const sheet = await backend.get<'MonthlySheet'>('/monthly-sheets/2026-10');
  expect(sheet.money_out_minor).toBe('128000');
  await page.setViewportSize({ width: 320, height: 800 });
  await parent.click();
  await noHorizontalOverflow(page);
});

test('credits are negative explanations that net against the charges, even on a zero bill', async ({ page, backend }) => {
  await backend.add('Synthetic Visa', '128668', sectionIds.cards);
  await backend.add('Synthetic Mastercard', '0', sectionIds.cards);
  await signIn(page);
  const parent = page.getByRole('button', { name: 'Synthetic Visa', exact: true });
  const summary = page.getByLabel('Explanations for Synthetic Visa', { exact: true });
  const fill = async (entries: string[][]) => {
    for (const [name, value] of entries) {
      await page.getByRole('button', { name: 'Add explanation', exact: true }).click();
      const row = page.locator('.explanation-fields').last();
      await row.getByRole('textbox').first().fill(name);
      await row.getByRole('textbox').last().fill(value);
    }
  };
  await parent.click();
  await expect(page.getByText('Enter a refund or cashback as a negative amount.')).toBeVisible();
  // A decimal keypad has no minus key on iOS, so credits need the full keyboard.
  await page.getByRole('button', { name: 'Add explanation', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Explanation 1 amount', exact: true })).not.toHaveAttribute('inputmode', /.+/);
  await page.getByRole('button', { name: 'Remove explanation 1', exact: true }).click();
  // Credits listed first must not be refused before the charges they offset.
  await fill([['Hotel refund', '-679.83'], ['Cashback', '-33.49'], ['Hotel', '2,000']]);
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(amountOf(summary, 'Hotel refund')).toHaveText('−679.83');
  await expect(amountOf(summary, 'Hotel')).toHaveText('2,000.00');
  await expect(page.getByText('Unexplained', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Credit cards subtotal')).toHaveText('1,286.68');
  await parent.click();
  await page.locator('.explanation-fields').last().getByRole('textbox').last().fill('2,000.01');
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Explanations cannot exceed');
  await page.locator('.explanation-fields').last().getByRole('textbox').last().fill('0');
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('other than zero');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Synthetic Mastercard', exact: true }).click();
  await fill([['Shoes', '120'], ['Shoes return', '-120']]);
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(amountOf(page.getByLabel('Explanations for Synthetic Mastercard', { exact: true }), 'Shoes return')).toHaveText('−120.00');
  const sheet = await backend.get<'MonthlySheet'>('/monthly-sheets/2026-10');
  const items = sheet.sections.flatMap(section => section.items);
  expect(items.find(item => item.name === 'Synthetic Visa')?.explanations?.map(entry => entry.amount_minor)).toEqual(['-67983', '-3349', '200000']);
  expect(sheet.money_out_minor).toBe('128668');
});

test('a long list shows its top three charges until opened, and the sheet-wide switch is remembered', async ({ page, backend }) => {
  const added = await backend.add('Synthetic Amex', '86064', sectionIds.cards);
  const item = added.sections.flatMap(section => section.items).find(entry => entry.name === 'Synthetic Amex')!;
  const charges = Array.from({ length: 30 }, (_, index) => ({ name: `Small charge ${index + 1}`, amount_minor: '100' }));
  await backend.post<'MonthlySheet'>(`/monthly-sheets/${month}/items/${item.id}`, {
    name: item.name, section_id: item.section_id, amount_minor: item.amount_minor, repeat_monthly: false, usual_amount_minor: null, note: '',
    explanations: [{ name: 'Shop', amount_minor: '45648' }, { name: 'Refund', amount_minor: '-5068' }, { name: 'Phone', amount_minor: '21190' }, { name: 'Cashback', amount_minor: '-8122' }, { name: 'Books', amount_minor: '16900' }, ...charges],
  }, { method: 'PUT', version: added.version });
  // Rows below the card, so the page is long enough to scroll past it.
  for (let index = 1; index <= 14; index++) await backend.add(`Synthetic expense ${index}`, '1000', sectionIds.otherOut);
  await signIn(page);
  const summary = page.getByLabel('Explanations for Synthetic Amex', { exact: true });
  const toggle = page.getByRole('button', { name: 'Show all 35', exact: true });
  const close = page.getByRole('button', { name: 'Show top 3', exact: true });
  const shortList = async () => {
    await expect(summary.locator('dt')).toHaveText(['Shop', 'Phone', 'Books', '30 smaller charges', '2 credits', 'Unexplained']);
    await expect(summary.locator('dd.explanation-amount')).toHaveText(['456.48', '211.90', '169.00', '30.00', '−131.90', '125.16']);
  };
  await shortList();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(summary.locator('dt')).toHaveCount(36);
  await expect(summary.locator('dt').nth(34)).toHaveText('Refund');
  await expect(close).toHaveAttribute('aria-expanded', 'true');
  // Closing from the foot of a long list keeps the button and the card's name on screen,
  // also where the browser does not anchor scrolling itself.
  await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
  await close.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 200);
  await close.click();
  await shortList();
  await expect(toggle).toBeFocused();
  await expect(toggle).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Synthetic Amex', exact: true })).toBeInViewport();
  await noHorizontalOverflow(page);

  // Using the switch ends a card's own choice, even when the switch goes back to where it was.
  await toggle.click();
  await openMenu(page);
  const all = page.getByRole('switch', { name: 'Show all explanations', exact: true });
  await expect(all).toHaveAccessibleDescription('Folio remembers this.');
  await all.check();
  await expect(summary.locator('dt')).toHaveCount(36);
  await all.uncheck();
  await shortList();
  await all.check();
  await expect(summary.locator('dt')).toHaveCount(36);
  // A card closed by hand opens again on the next visit, because only the switch is remembered.
  await page.keyboard.press('Escape');
  await close.click();
  await shortList();
  await signIn(page);
  await expect(summary.locator('dt')).toHaveCount(36);
  await openMenu(page);
  await expect(all).toBeChecked();
  await all.uncheck();
  await shortList();
  await signIn(page);
  await shortList();
});

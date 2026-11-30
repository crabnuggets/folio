import { test, expect, selectedMonth, signIn, addItem, openMenu } from './fixtures';

if (process.env.FOLIO_CAPTURE_DIR) test.use({ video: 'on' });

test('clear and remove offer Undo, details preserve notes and rename, custom sections stay simple', async ({ page, backend }, testInfo) => {
  await signIn(page); await addItem(page, 'Credit cards', 'Everyday card', '120.25');
  const row = page.getByLabel('Bill amount for Everyday card', { exact: true });
  await page.getByRole('button', { name: 'Everyday card', exact: true }).click();
  await page.getByLabel('Note', { exact: true }).fill('Includes the refund already.');
  await page.getByLabel('Name', { exact: true }).fill('Daily card');
  await page.getByRole('button', { name: 'Save details' }).click();
  const renamed = page.getByLabel('Bill amount for Daily card', { exact: true }); await expect(renamed).toHaveValue('120.25');
  await page.getByRole('button', { name: 'Daily card', exact: true }).click(); await expect(page.getByLabel('Note', { exact: true })).toHaveValue('Includes the refund already.');
  await page.getByRole('button', { name: 'Clear amount', exact: true }).click(); await expect(renamed).toHaveValue('');
  await page.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(renamed).toHaveValue('120.25');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(renamed).toHaveValue('120.25');
  await page.getByRole('button', { name: 'Daily card', exact: true }).click(); await page.getByRole('button', { name: 'Remove from October' }).click(); await expect(renamed).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(renamed).toHaveValue('120.25');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(renamed).toHaveValue('120.25');
  await openMenu(page); await page.getByRole('button', { name: 'Manage sections', exact: true }).click();
  await page.getByRole('textbox', { name: 'Section name' }).fill('Family'); await page.getByRole('radio', { name: 'Money out' }).check();
  await page.getByRole('button', { name: 'Add section', exact: true }).click(); await expect(page.getByRole('textbox', { name: 'Name of Family', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Section name' })).toHaveValue('');
  await page.getByRole('textbox', { name: 'Name of Credit cards', exact: true }).fill('Card bills');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Name of Card bills', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Family', exact: true })).toBeVisible(); await expect(page.getByRole('region', { name: 'Card bills', exact: true })).toBeVisible();
  await expect(page.getByLabel('Bill amount for Daily card', { exact: true })).toBeVisible(); await expect(row).toHaveCount(0);
  if (process.env.FOLIO_CAPTURE_DIR) await page.evaluate(() => window.scrollTo(0, 0));
  if (process.env.FOLIO_CAPTURE_DIR) await page.screenshot({ path: process.env.FOLIO_CAPTURE_DIR + '/' + testInfo.project.name + '.png', fullPage: true });
  const sheet = await backend.get<'MonthlySheet'>('/monthly-sheets/2026-10'); expect(sheet.sections.flatMap(section => section.items)[0].note).toBe('Includes the refund already.');
});

test('an untouched add form blocks nothing, and unsaved details hold Clear and Skip', async ({ page, backend }) => {
  await backend.add('Salary', '10000'); await signIn(page);
  const month = selectedMonth(page);
  await page.getByRole('button', { name: 'Add item to Income', exact: true }).click();
  await expect(month).toBeEnabled();
  await page.getByRole('button', { name: 'Add item to Other money in', exact: true }).click();
  await expect(page.getByRole('form', { name: 'Add item to Income' })).toHaveCount(0);
  const form = page.getByRole('form', { name: 'Add item to Other money in' });
  await form.getByRole('combobox', { name: 'Name', exact: true }).fill('Refund');
  await expect(month).toBeDisabled(); await expect(page.getByRole('button', { name: 'Add item to Income', exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Cancel', exact: true }).click(); await expect(month).toBeEnabled();
  await page.getByRole('button', { name: 'Salary', exact: true }).click();
  const clear = page.getByRole('button', { name: 'Clear amount', exact: true }); const skip = page.getByRole('button', { name: 'Remove from October', exact: true });
  await expect(clear).toBeEnabled(); await expect(skip).toBeEnabled();
  await page.getByLabel('Note', { exact: true }).fill('Draft note');
  await expect(clear).toBeDisabled(); await expect(skip).toBeDisabled();
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect(page.getByText('Draft note', { exact: true })).toBeVisible();
});

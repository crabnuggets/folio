import { test, expect, signIn, noHorizontalOverflow, month, openMenu } from './fixtures';

// The test server sends imports to a stand-in Claude API. The note picks its answer.
// No test uses a real key or calls the real API.
const key = 'sk-ant-synthetic-test-key-0000000000-abcd';
const statement = { name: 'Synthetic statement.png', mimeType: 'image/png', buffer: Buffer.from('synthetic image') };

test('the owner adds a Claude API key, imports a statement and accepts the proposal', async ({ page, backend }) => {
  await signIn(page);
  await page.getByRole('banner').getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog');
  // An import needs the owner's key first.
  await dialog.getByRole('button', { name: 'Add Claude API key', exact: true }).click();
  await dialog.getByLabel('API key', { exact: true }).fill('not a key');
  await dialog.getByRole('button', { name: 'Save key', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('It starts with sk-ant-');
  await dialog.getByLabel('API key', { exact: true }).fill(key);
  await dialog.getByRole('button', { name: 'Save key', exact: true }).click();
  await expect(dialog.getByText('Uses your Claude API key ending abcd.')).toBeVisible();
  // The key is stored, and no response shows it again.
  expect(JSON.stringify(await backend.get<'ImportStatus'>('/import'))).not.toContain('sk-ant-');
  expect(JSON.stringify(await backend.get<'Export'>('/exports'))).not.toContain('sk-ant-');

  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
  await dialog.getByLabel('Files to import', { exact: true }).first().setInputFiles([statement, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
  await expect(dialog.getByRole('alert')).toContainText('notes.txt is not a PDF or an image');
  await expect(dialog.getByRole('list', { name: 'Files to import' }).getByRole('listitem')).toHaveCount(1);
  // A pasted screenshot is taken wherever focus is in the dialog.
  await dialog.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.evaluate(() => { const data = new DataTransfer(); data.items.add(new File(['synthetic'], 'Pasted.png', { type: 'image/png' })); document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); });
  await expect(dialog.getByRole('list', { name: 'Files to import' }).getByRole('listitem')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Remove Pasted.png', exact: true }).click();
  await dialog.getByLabel('Note for Claude (optional)', { exact: true }).fill('slow');
  await noHorizontalOverflow(page);
  await dialog.getByRole('button', { name: 'Import 1 file', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Reading 1 file', exact: true })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '1 proposal waiting', exact: true })).toBeVisible();
  await expect(dialog.getByText('Proposed one draft for the Synthetic Cashback Card statement.')).toBeVisible();
  await expect(dialog.getByText('642.18')).toBeVisible();
  await noHorizontalOverflow(page);
  // Importing changes nothing on the sheet.
  expect((await backend.get<'MonthlySheet'>(`/monthly-sheets/${month}`)).money_out_minor).toBe('0');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();

  // The proposal waits with the others, and is reviewed and accepted as usual.
  const pending = page.getByRole('region', { name: 'Pending proposals', exact: true });
  await pending.getByRole('button', { name: 'Review Synthetic Cashback Card', exact: true }).click();
  await expect(dialog.getByText('Synthetic Bank statement dated 21 Nov 2026.', { exact: false })).toBeVisible();
  await expect(dialog.getByText('FairPrice')).toBeVisible();
  // Each explanation's name, category and amount share a line, and on a wide screen the categories share a column.
  const rows = await dialog.locator('.explanation-list > div:has(select)').evaluateAll(list => list.map(row => {
    const [name, category, amount] = ['dt', 'select', '.explanation-amount'].map(part => row.querySelector(part)!.getBoundingClientRect());
    const middle = (box: DOMRect) => (box.top + box.bottom) / 2;
    return { left: category.left, category: middle(category) - middle(name), amount: middle(amount) - middle(name) };
  }));
  expect(rows).toHaveLength(3);
  for (const row of rows) {
    expect(Math.abs(row.amount)).toBeLessThan(2);
    if (test.info().project.name !== 'desktop-chromium') continue;
    expect(Math.abs(row.category)).toBeLessThan(2);
    expect(Math.abs(row.left - rows[0].left)).toBeLessThan(1);
  }
  await dialog.getByRole('button', { name: 'Accept proposal', exact: true }).click();
  await expect.poll(async () => (await backend.get<'MonthlySheet'>(`/monthly-sheets/${month}`)).money_out_minor).toBe('64218');
  const card = (await backend.get<'MonthlySheet'>(`/monthly-sheets/${month}`)).sections.flatMap(section => section.items).find(item => item.name === 'Synthetic Cashback Card')!;
  expect(card.explanations?.map(part => part.amount_minor)).toEqual(['30140', '14890', '-1500']);

  // The same statement again adds nothing.
  await page.getByRole('banner').getByRole('button', { name: 'Import', exact: true }).click();
  await dialog.getByLabel('Files to import', { exact: true }).first().setInputFiles(statement);
  await dialog.getByRole('button', { name: 'Import 1 file', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Already imported', exact: true })).toBeVisible();
  await expect(dialog.getByText('You accepted this proposal before. Folio added nothing.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(pending.getByRole('button', { name: /^Review/ })).toHaveCount(0);
});

test('a failed import says what to do, and the key can be replaced or removed', async ({ page, backend }) => {
  await backend.post<'ImportStatus'>('/import/key', { api_key: key }, { method: 'PUT' });
  await signIn(page);
  await page.getByRole('banner').getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Files to import', { exact: true }).first().setInputFiles(statement);
  const note = dialog.getByLabel('Note for Claude (optional)', { exact: true });
  await note.fill('declined');
  await dialog.getByRole('button', { name: 'Import 1 file', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Claude declined this request. Nothing changed.');
  // The files and the note stay, so the owner can try again.
  await expect(dialog.getByRole('list', { name: 'Files to import' }).getByRole('listitem')).toHaveCount(1);
  await note.fill('nothing');
  await dialog.getByRole('button', { name: 'Import 1 file', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Nothing to propose', exact: true })).toBeVisible();
  await expect(dialog.getByText('The entered items already cover this statement', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();

  await page.getByRole('banner').getByRole('button', { name: 'Import', exact: true }).click();
  await dialog.getByLabel('Files to import', { exact: true }).first().setInputFiles(statement);
  await dialog.getByLabel('Note for Claude (optional)', { exact: true }).fill('rejected');
  await dialog.getByRole('button', { name: 'Import 1 file', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Claude did not accept your API key.');
  await dialog.getByRole('button', { name: 'Replace key', exact: true }).click();
  await expect(dialog.getByText('Ends in abcd')).toBeVisible();
  await dialog.getByRole('button', { name: 'Replace key', exact: true }).click();
  // Leaving the form drops what was typed and any message.
  await dialog.getByLabel('API key', { exact: true }).fill('not a key');
  await dialog.getByRole('button', { name: 'Save key', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Replace key', exact: true }).click();
  await expect(dialog.getByLabel('API key', { exact: true })).toHaveValue('');
  await dialog.getByLabel('API key', { exact: true }).fill('sk-ant-synthetic-test-key-0000000000-wxyz');
  await dialog.getByRole('button', { name: 'Save key', exact: true }).click();
  await expect(dialog.getByText('Uses your Claude API key ending wxyz.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

  await openMenu(page);
  await page.getByRole('button', { name: 'Claude API key', exact: true }).click();
  await expect(dialog.getByText('Ends in wxyz')).toBeVisible();
  await noHorizontalOverflow(page);
  await dialog.getByRole('button', { name: 'Remove key', exact: true }).click();
  await expect(dialog.getByLabel('API key', { exact: true })).toBeVisible();
  expect((await backend.get<'ImportStatus'>('/import')).key).toBeNull();
});

test('the owner replies after an import, and again later about a waiting proposal', async ({ page, backend }) => {
  await backend.post<'ImportStatus'>('/import/key', { api_key: key }, { method: 'PUT' });
  await signIn(page);
  await page.getByRole('banner').getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Files to import', { exact: true }).first().setInputFiles(statement);
  await dialog.getByRole('button', { name: 'Import 1 file', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: '1 proposal waiting', exact: true })).toBeVisible();

  // The first reply takes the imported file along and changes the waiting proposal at once.
  const box = dialog.getByRole('textbox');
  const changed = dialog.getByRole('list', { name: 'Changed proposals', exact: true });
  await expect(dialog.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await box.fill('slow: split the gift out');
  await noHorizontalOverflow(page);
  const sent = page.waitForRequest(request => request.url().endsWith('/proposals/reply'));
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  expect((await sent).postDataJSON()).toMatchObject({ files: [{ name: 'Synthetic statement.png' }], conversation: [{ from: 'owner' }, { from: 'claude' }] });
  await expect(dialog.getByText('Working on it.', { exact: false })).toBeVisible();
  await expect(changed.getByRole('listitem')).toHaveCount(2);
  await expect(changed.getByRole('listitem').first()).toContainText('Updated, was SGD 642.18, 1 explanation changed');
  await expect(changed.getByRole('listitem').nth(1)).toContainText('New proposal');
  await expect(box).toHaveValue('');
  await noHorizontalOverflow(page);
  expect((await backend.get<'MonthlyDraftPage'>(`/monthly-drafts?month=${month}`)).items).toHaveLength(2);
  expect((await backend.get<'MonthlySheet'>(`/monthly-sheets/${month}`)).money_out_minor).toBe('0');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();

  // After a reload the files and the conversation are gone, and the proposals can still be changed.
  await signIn(page);
  const pending = page.getByRole('region', { name: 'Pending proposals', exact: true });
  await pending.getByRole('button', { name: 'Review Gifts', exact: true }).click();
  await dialog.getByRole('button', { name: 'Tell Claude what to change', exact: true }).click();
  await expect(dialog.getByRole('list', { name: 'Files Claude can see' })).toHaveCount(0);
  await box.fill('impossible');
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('could not be saved, so nothing changed.');
  // A failed message stays, so the owner can change it and send it again.
  await expect(box).toHaveValue('impossible');
  await box.fill('drop this one');
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(changed.getByRole('listitem')).toContainText('Withdrawn');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(pending.getByRole('button', { name: /^Review/ })).toHaveCount(1);

  // From the panel the conversation goes on, about all of the month's proposals.
  await pending.getByRole('button', { name: 'Tell Claude what to change', exact: true }).click();
  await expect(dialog.getByRole('log')).toContainText('You, about Gifts');
  await box.fill('what is this?');
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(dialog.getByRole('log')).toContainText('No proposal changed.');
});

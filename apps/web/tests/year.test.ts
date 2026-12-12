import { expect, it } from 'vitest';
import type { S } from '../src/lib/api';
import { axisTop, whole, yearModel } from '../src/year/model';

const months = Array.from({ length: 12 }, (_, index) => `2026-${String(index + 1).padStart(2, '0')}`);
const month = (key: string, moneyIn: string, moneyOut: string, missing = 0): S['MonthlySummaryMonth'] => ({ month: key, opened: true, money_in_minor: moneyIn, money_out_minor: moneyOut, remainder_minor: String(Number(moneyIn) - Number(moneyOut)), missing_count: missing, pending_drafts: 0 });
const item = (id: string, name: string, direction: 'in' | 'out', section: string, amounts: Record<string, string | null>, category: string | null = null): S['MonthlySummaryItem'] => ({
  id, name, direction, section_id: section, category_id: category, amounts, blank_months: Object.values(amounts).filter(value => value == null).length,
  total_minor: String(Object.values(amounts).reduce((total, value) => total + Number(value ?? 0), 0)),
});
const flat = (amount: string) => Object.fromEntries(months.map(key => [key, amount]));
// January to March are entered. Salary recurs in blank from April to December; the gym moved section in March.
const summary: S['MonthlySummary'] = {
  from: '2026-01', to: '2026-12', version: 3, currency: 'SGD', currency_exponent: 2,
  sections: [{ id: 'income', name: 'Income', direction: 'in', amount_label: 'Amount' }, { id: 'recurring', name: 'Recurring expenses', direction: 'out', amount_label: 'Amount' }, { id: 'cards', name: 'Credit cards', direction: 'out', amount_label: 'Bill amount' }, { id: 'other', name: 'Other money out', direction: 'out', amount_label: 'Amount' }],
  categories: [{ id: 'cashback', name: 'Cashback' }, { id: 'health', name: 'Health' }],
  months: months.map((key, index) => index === 0 ? month(key, '500000', '110000') : index === 1 ? month(key, '500000', '600050') : index === 2 ? month(key, '500000', '10000') : month(key, '0', '0', 1)),
  total: { money_in_minor: '1500000', money_out_minor: '720050', remainder_minor: '779950', missing_count: 9 },
  items: [
    item('salary', 'Salary', 'in', 'income', { ...flat('500000'), ...Object.fromEntries(months.slice(3).map(key => [key, null])) }),
    item('card', 'Card', 'out', 'cards', { '2026-01': '100000', '2026-02': '590050', '2026-03': '0' }),
    item('gym', 'Gym', 'out', 'other', { '2026-01': '10000', '2026-02': '10000' }, 'health'),
    item('gym', 'Gym', 'out', 'recurring', { '2026-03': '10000' }, 'health'),
  ],
  by_section: [
    { section_id: 'income', amounts: { ...flat('0'), '2026-01': '500000', '2026-02': '500000', '2026-03': '500000' }, total_minor: '1500000' },
    { section_id: 'recurring', amounts: { ...flat('0'), '2026-03': '10000' }, total_minor: '10000' },
    { section_id: 'cards', amounts: { ...flat('0'), '2026-01': '100000', '2026-02': '590050' }, total_minor: '690050' },
    { section_id: 'other', amounts: { ...flat('0'), '2026-01': '10000', '2026-02': '10000' }, total_minor: '20000' },
  ],
  by_category: [
    { direction: 'in', category_id: null, name: 'No category', amounts: { '2026-01': '500000', '2026-02': '500000', '2026-03': '500000' }, total_minor: '1500000' },
    { direction: 'out', category_id: null, name: 'No category', amounts: { '2026-01': '105000', '2026-02': '590050' }, total_minor: '695050' },
    { direction: 'out', category_id: 'health', name: 'Health', amounts: { '2026-01': '10000', '2026-02': '10000', '2026-03': '10000' }, total_minor: '30000' },
    { direction: 'out', category_id: 'cashback', name: 'Cashback', amounts: { '2026-01': '-5000' }, total_minor: '-5000' },
  ],
};

it('tells an amount, a blank and a month the item is not on apart, and zero from blank', () => {
  const model = yearModel(summary, '2026-05');
  const card = model.sections.find(section => section.id === 'cards')!.rows[0];
  expect(card.cells.slice(0, 4)).toEqual([{ minor: 100000n }, { minor: 590050n }, { minor: 0n }, 'absent']);
  const salary = model.sections[0].rows[0];
  expect(salary.cells[3]).toBe('blank');
  expect(salary.note).toBe('5,000 each month, January to March · 2 blank');
});

it('counts blanks only up to the current month and marks the totals that leave one out', () => {
  const model = yearModel(summary, '2026-05');
  expect(model.blanks).toBe(2);
  expect(model.months.map(entry => entry.blanks)).toEqual([0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0]);
  expect(model.span).toBe('January to May');
  expect(model.sections[0].subtotal.soFar).toBe(true);
  expect(model.sections.find(section => section.id === 'cards')!.subtotal.soFar).toBe(false);
  // A year that is over has no span, and every blank in it counts.
  expect(yearModel(summary, '2027-02')).toMatchObject({ blanks: 9, span: '', current: -1, lastReached: 11 });
  // A year that has not started has nothing to fill in yet.
  expect(yearModel(summary, '2025-12')).toMatchObject({ blanks: 0, lastReached: -1, divider: -1 });
  expect(yearModel(summary, '2026-01').span).toBe('January');
});

it('gives a moved item a row in each section, saying where else it sat', () => {
  const model = yearModel(summary, '2026-05');
  const row = (section: string) => model.sections.find(entry => entry.id === section)!.rows[0];
  expect(row('other')).toMatchObject({ note: '100 each month, January to February · In Recurring expenses from March', total: 20000n });
  expect(row('recurring')).toMatchObject({ note: 'Once, in March · In Other money out until February', total: 10000n });
});

it('compares only finished months, and names the section behind the extreme', () => {
  const model = yearModel(summary, '2026-05');
  expect([model.largest?.name, model.smallest?.name]).toEqual(['March', 'February']);
  expect(model.smallest?.remainder).toBe(-100050n);
  expect(model.peak('2026-02', 'out')).toEqual({ name: 'Credit cards', minor: 590050n });
  // Other money out was the same in January and February, so neither is alone at the top.
  expect(model.peak('2026-01', 'out')).toBeUndefined();
});

it('keeps credits and amounts with no category at the foot of the categories', () => {
  const model = yearModel(summary, '2026-05');
  expect(model.categories.out.map(line => [line.name, line.credit, line.none])).toEqual([['Health', false, false], ['No category', false, true], ['Cashback', true, false]]);
  // Salary has no category and is blank in April, so money in with no category waits on it.
  expect(model.categories.in[0].soFar).toBe(true);
});

it('rounds to whole units and picks a round axis', () => {
  expect([whole(123449n, 2), whole(123450n, 2), whole(-100050n, 2), whole(-49n, 2), whole(5n, 0)]).toEqual(['1,234', '1,235', '−1,001', '0', '5']);
  expect([axisTop(0), axisTop(9288), axisTop(10000), axisTop(180), axisTop(2400)]).toEqual([1, 10000, 10000, 200, 2500]);
});

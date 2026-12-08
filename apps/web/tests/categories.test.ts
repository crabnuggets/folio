import { expect, it } from 'vitest';
import type { S } from '../src/lib/api';
import { categoryUse, summarizeCategories } from '../src/sheet/categories';

const family = 'c-family', transport = 'c-transport', food = 'c-food', cashback = 'c-cashback', salary = 'c-salary';
const item = (id: string, name: string, amount: string | null, category: string | null, explanations?: S['MonthlyExplanation'][], unexplained?: string): S['MonthlyItem'] => ({
  id, name, section_id: 's', amount_minor: amount, note: '', repeat_monthly: false, usual_amount_minor: null, recurrence_since: null, category_id: category,
  ...(explanations ? { explanations } : {}), ...(unexplained ? { unexplained_minor: unexplained } : {}),
});
const section = (name: string, direction: 'in' | 'out', items: S['MonthlyItem'][]): S['MonthlySection'] => ({ id: name, name, direction, amount_label: 'Amount', total_minor: '0', missing_count: 0, items });
const sheet: S['MonthlySheet'] = {
  month: '2026-11', version: 1, currency: 'SGD', currency_exponent: 2, currency_locked: false, undo_token: null, money_in_minor: '445000', money_out_minor: '84352', remainder_minor: '360648', missing_count: 1,
  categories: [{ id: cashback, name: 'Cashback and rebates' }, { id: family, name: 'Family' }, { id: food, name: 'Food and drink' }, { id: salary, name: 'Salary' }, { id: transport, name: 'Transport' }],
  sections: [
    section('Income', 'in', [item('i1', 'Salary', '445000', salary)]),
    section('Recurring expenses', 'out', [item('o1', 'Allowance for Mum', '20000', family), item('o2', 'Petrol', '31352', transport), item('o3', 'Gym', null, 'c-health'), item('o4', 'Parking', '3000', 'c-removed')]),
    section('Credit cards', 'out', [item('o5', 'Card', '30000', null, [
      { name: 'Grab', amount_minor: '8900', category_id: transport }, { name: 'Dinner', amount_minor: '7794', category_id: food },
      { name: 'Think', amount_minor: '5710' }, { name: 'Cash rebate', amount_minor: '-2000', category_id: cashback },
    ], '9596')]),
  ],
};

it('counts each entered amount once under its own category, or its item\'s', () => {
  const summary = summarizeCategories(sheet);
  expect(summary.in.map(line => [line.name, line.minor])).toEqual([['Salary', 445000n]]);
  expect(summary.out.map(line => [line.name, line.minor])).toEqual([['Transport', 40252n], ['Family', 20000n], ['No category', 18306n], ['Food and drink', 7794n], ['Cashback and rebates', -2000n]]);
  expect(summary.out.reduce((total, line) => total + line.minor, 0n)).toBe(84352n);
  // An item and a card charge count together, the item first because it is larger.
  expect(summary.out[0].parts).toEqual([{ name: 'Petrol', from: 'Item in Recurring expenses', minor: 31352n }, { name: 'Grab', from: 'Explanation on Card', minor: 8900n }]);
  // No category takes the explanation without one, the unexplained part, and an item whose category was removed.
  expect(summary.out[2].parts.map(part => [part.name, part.from])).toEqual([['Card', 'Unexplained part'], ['Think', 'Explanation on Card'], ['Parking', 'Item in Recurring expenses']]);
  expect(summary.uncategorised).toEqual({ count: 3, minor: 18306n });
});

it('lets an explanation without a category count under its item\'s category', () => {
  const card = { ...sheet.sections[2].items[0], category_id: food };
  const summary = summarizeCategories({ ...sheet, sections: [section('Credit cards', 'out', [card])] });
  expect(summary.out.map(line => [line.name, line.minor])).toEqual([['Food and drink', 23100n], ['Transport', 8900n], ['Cashback and rebates', -2000n]]);
  expect(summary.uncategorised.count).toBe(0);
});

it('counts how often this month uses each category', () => {
  expect(Object.fromEntries(categoryUse(sheet))).toMatchObject({ [transport]: 2, [family]: 1, [food]: 1, [cashback]: 1, [salary]: 1 });
});

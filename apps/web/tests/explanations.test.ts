import { expect, it } from 'vitest';
import { summarizeExplanations } from '../src/sheet/Explanations';

const parts = (...entries: [string, string][]) => entries.map(([name, amount_minor]) => ({ name, amount_minor }));
const shape = (rows: ReturnType<typeof summarizeExplanations>['rows']) => rows.map(row => [row.name, row.minor.toString()]);
const card = parts(['Cafe', '1290'], ['Shop', '45648'], ['Refund', '-5068'], ['Phone', '21190'], ['Cashback', '-8122'], ['Books', '16900'], ['Bus', '256'], ['Hotel', '13970']);

it('keeps the top three charges and rolls the rest and the credits into lines that still add up', () => {
  const { rows, collapsible } = summarizeExplanations(card, '86064', '0', false);
  expect(collapsible).toBe(true);
  expect(shape(rows)).toEqual([['Shop', '45648'], ['Phone', '21190'], ['Books', '16900'], ['3 smaller charges', '15516'], ['2 credits', '-13190']]);
  expect(rows.reduce((total, row) => total + row.minor, 0n)).toBe(86064n);
  expect(rows.map(row => row.share)).toEqual([53, 24.6, 19.6, undefined, undefined]);
});

it('opens to every charge, largest first, then every credit', () => {
  const { rows } = summarizeExplanations(card, '86064', '0', true);
  expect(rows.map(row => row.name)).toEqual(['Shop', 'Phone', 'Books', 'Hotel', 'Cafe', 'Bus', 'Cashback', 'Refund']);
  expect(rows.filter(row => row.swaps).map(row => row.name)).toEqual(['Hotel', 'Cafe', 'Bus', 'Cashback', 'Refund']);
});

it('shows an unexplained amount as its own line in both views', () => {
  for (const open of [false, true]) expect(summarizeExplanations(card, '90000', '3936', open).rows.at(-1)).toMatchObject({ name: 'Unexplained', minor: 3936n });
});

it('does not hide anything when three charges or fewer would be shown anyway', () => {
  const short = summarizeExplanations(parts(['Hotel refund', '-67983'], ['Cashback', '-3349'], ['Hotel', '200000']), '128668', '0', false);
  expect(short.collapsible).toBe(false);
  expect(shape(short.rows)).toEqual([['Hotel', '200000'], ['Hotel refund', '-67983'], ['Cashback', '-3349']]);
  const four = summarizeExplanations(parts(['A', '400'], ['B', '300'], ['C', '200'], ['D', '100'], ['E', '-50']), '950', '0', false);
  expect(four.collapsible).toBe(false);
  expect(four.rows).toHaveLength(5);
});

it('draws no share bars on a zero bill', () => {
  expect(summarizeExplanations(parts(['Shoes', '12000'], ['Shoes return', '-12000']), '0', '0', false).rows.map(row => row.share)).toEqual([undefined, undefined]);
});

it('keeps the lines still without a category in view once a bill has categories', () => {
  const tagged = card.map((part, index) => index === 0 || index === 6 ? part : { ...part, category_id: 'c' });
  for (const open of [false, true]) {
    const { rows } = summarizeExplanations(tagged, '86064', '0', open);
    expect(rows.slice(-2).map(row => [row.name, row.heading, row.index])).toEqual([['Cafe', true, 0], ['Bus', false, 6]]);
    expect(rows.reduce((total, row) => total + row.minor, 0n)).toBe(86064n);
  }
  // The top three and the roll-ups come from the lines that have a category.
  expect(shape(summarizeExplanations(tagged, '86064', '0', false).rows)).toEqual([['Shop', '45648'], ['Phone', '21190'], ['Books', '16900'], ['Hotel', '13970'], ['2 credits', '-13190'], ['Cafe', '1290'], ['Bus', '256']]);
  // A bill with no categories at all lists nothing separately.
  expect(summarizeExplanations(card, '86064', '0', false).rows.some(row => row.heading)).toBe(false);
});

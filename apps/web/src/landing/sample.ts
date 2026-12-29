// The landing page's made-up year. Nobody's real figures.
import { monthNames } from '../lib/money';

/** The sample year's current month: December. */
export const thisMonth = 11;

export type Part = { name: string; cents: number };
export type Item = { id: string; name: string; cents: number | null; usual?: number; monthly?: boolean; parts?: Part[]; average?: number };
export type Section = { id: string; name: string; tone: number; direction: 'in' | 'out'; items: Item[] };

const cashback = [131020, 118845, 150210, 127500, 142085, 169930, 134015, 128890, 145560, 139025, 151270, 148235];
const travel = [22000, 8550, 64000, 12040, 9500, 183075, 31020, 15000, 9860, 41035, 18090, 64010];
const utilities = [16240, 15510, 14980, 14125, 15030, 15890, 16675, 17020, 16105, 15260, 14790, null];
const freelance = [null, 45000, null, null, 30000, null, null, 62000, null, 45000, null, 45000];
const billParts: Part[] = [
  { name: 'Groceries', cents: 41280 }, { name: 'Flight to Penang', cents: 35600 }, { name: 'Dining', cents: 26840 },
  { name: 'Transport', cents: 12115 }, { name: 'Streaming', cents: 3198 }, { name: 'Cashback', cents: -2210 },
];

/** One sample monthly sheet. December still has a blank, so the demos can fill it. */
export function sheetFor(month: number): Section[] {
  const income: Item[] = [{ id: 'salary', name: 'Salary', cents: 620000, monthly: true, usual: 620000 }];
  const extra = freelance[month];
  if (extra != null) income.push({ id: 'freelance', name: 'Freelance', cents: extra });
  return [
    { id: 'income', name: 'Income', tone: 0, direction: 'in', items: income },
    { id: 'cards', name: 'Cards', tone: 1, direction: 'out', items: [
      { id: 'cashback', name: 'Cashback card bill', cents: cashback[month]!, monthly: true, parts: month === thisMonth ? billParts : undefined },
      { id: 'travel', name: 'Travel card bill', cents: travel[month]!, monthly: true, average: month === thisMonth ? 49680 : undefined },
    ] },
    { id: 'home', name: 'Home', tone: 2, direction: 'out', items: [
      { id: 'rent', name: 'Rent', cents: 190000, monthly: true, usual: 190000 },
      { id: 'utilities', name: 'Utilities', cents: utilities[month]!, monthly: true, usual: 14860 },
    ] },
    { id: 'savings', name: 'Savings', tone: 3, direction: 'out', items: [
      { id: 'house', name: 'House savings', cents: 100000, monthly: true, usual: 100000 },
      { id: 'fund', name: 'Index fund', cents: 50000, monthly: true, usual: 50000 },
    ] },
  ];
}

export function totals(sections: Section[]) {
  let moneyIn = 0, moneyOut = 0, blanks = 0;
  for (const section of sections) for (const item of section.items) {
    if (item.cents == null) { blanks++; continue; }
    if (section.direction === 'in') moneyIn += item.cents; else moneyOut += item.cents;
  }
  return { moneyIn, moneyOut, remainder: moneyIn - moneyOut, blanks };
}
export const subtotal = (section: Section) => section.items.reduce((sum, item) => sum + (item.cents ?? 0), 0);
export const withAmount = (sections: Section[], id: string, cents: number | null): Section[] =>
  sections.map(section => ({ ...section, items: section.items.map(item => item.id === id ? { ...item, cents } : item) }));
export const year = monthNames.map((_, month) => totals(sheetFor(month)));

export const blankNote = (blanks: number) => blanks === 0 ? 'Every item has an amount.' : `${blanks} ${blanks === 1 ? 'item is' : 'items are'} still blank.`;

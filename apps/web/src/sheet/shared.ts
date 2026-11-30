import type { Command, S } from '../lib/api';
import { parseMoney } from '../lib/money';

export type Sheet = S['MonthlySheet'];
export type Item = S['MonthlyItem'];
export type Section = S['MonthlySection'];
export type Job = { key: string; build(sheet: Sheet): Command<Sheet>; command?: Command<Sheet>; status: 'queued' | 'saving' | 'failed' | 'saved'; savedAt?: number; error?: unknown; uncertain?: boolean; done?(sheet: Sheet): void; resolve?(ok: boolean): void };
export type Perform = (key: string, build: Job['build'], done?: Job['done']) => Promise<boolean>;
export type Toast = { text: string; undo?: string; sticky?: boolean };
/** Renders a write's failure notice, or for writes outside a row, its progress too. */
export type Feedback = (key: string, detail?: React.ReactNode) => React.ReactNode;

export const normalize = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
export const findItem = (sheet: Sheet, id: string) => sheet.sections.flatMap(section => section.items).find(item => item.id === id)!;
export const updateInput = (item: Item): S['MonthlyItemUpdate'] => ({ section_id: item.section_id, name: item.name, amount_minor: item.amount_minor, note: item.note, repeat_monthly: item.repeat_monthly, usual_amount_minor: item.usual_amount_minor });

export function amount(value: string, exponent: number) {
  const result = parseMoney(value, exponent);
  if (BigInt(result) < 0n) throw new Error('Enter zero or a positive amount.');
  return result;
}

export function validateExplanations(parent: string | null, explanations: S['MonthlyExplanation'][]) {
  if (!explanations.length) return;
  if (parent == null) throw new Error('Enter the parent amount before adding explanations.');
  // Negative explanations are credits, so only the net total is limited by the parent.
  let remaining = BigInt(parent);
  for (const explanation of explanations) {
    if (BigInt(explanation.amount_minor) === 0n) throw new Error('Enter an amount other than zero for each explanation.');
    remaining -= BigInt(explanation.amount_minor);
  }
  if (remaining < 0n) throw new Error('Explanations cannot exceed the parent amount. Reduce or remove explanations first.');
}

export function currentMonth() {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find(p => p.type === 'year')!.value}-${parts.find(p => p.type === 'month')!.value}`;
}

import type { S } from '../lib/api';
import { monthNames } from '../lib/money';

export type Summary = S['MonthlySummary'];
/** One month of one row: an amount, a blank, or not on that month's sheet. */
export type Cell = { minor: bigint } | 'blank' | 'absent';
export type Row = { key: string; id?: string; name: string; note: string; cells: Cell[]; total: bigint; soFar: boolean; partial: boolean[] };
export type SectionRows = { id: string; name: string; direction: 'in' | 'out'; tone: number; billAmounts: boolean; rows: Row[]; subtotal: Row };
export type Year = ReturnType<typeof yearModel>;

/** Whole currency units, rounded half away from zero, with a true minus sign. */
export function whole(minor: bigint, exponent: number) {
  const unit = 10n ** BigInt(exponent);
  const size = minor < 0n ? -minor : minor;
  const rounded = (size + unit / 2n) / unit;
  return `${minor < 0n && rounded > 0n ? '−' : ''}${new Intl.NumberFormat('en-SG').format(rounded)}`;
}

export const percent = (part: bigint, of: bigint) => of > 0n ? Math.round(Number(part * 1000n / of) / 10) : 0;

/** A round number at or above a value, for the top of an axis. */
export function axisTop(value: number) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map(step => step * power).find(step => step >= value)!;
}

const amountOf = (cell: Cell) => typeof cell === 'object' ? cell.minor : undefined;

/** A short account of a row's year, such as "1,500 each month" or "974 to 1,887". */
function shape(cells: Cell[], reached: boolean[], exponent: number) {
  const months = cells.flatMap((cell, index) => typeof cell === 'object' ? [index] : []);
  const values = months.map(index => amountOf(cells[index])!);
  const blanks = cells.filter((cell, index) => cell === 'blank' && reached[index]).length;
  const tail = blanks ? ` · ${blanks} blank` : '';
  if (!values.length) return `No amounts yet${tail}`;
  if (values.length === 1) return `Once, in ${monthNames[months[0]]}${tail}`;
  const low = values.reduce((a, b) => b < a ? b : a), high = values.reduce((a, b) => b > a ? b : a);
  const run = months.length < 11 && months[months.length - 1] - months[0] === months.length - 1 ? `, ${monthNames[months[0]]} to ${monthNames[months[months.length - 1]]}` : '';
  if (low === high) return `${whole(low, exponent)} each month${run}${tail}`;
  return `${whole(low, exponent)} to ${whole(high, exponent)}${months.length < 11 ? ` in ${months.length} months` : ''}${tail}`;
}

/** Everything the year view shows, worked out from one read across months. Sums come from the server;
 * this only arranges them and compares months. `now` is the current month. */
export function yearModel(summary: Summary, now: string) {
  const exponent = summary.currency_exponent;
  const keys = summary.months.map(month => month.month);
  const reached = keys.map(key => key <= now);
  const entered = keys.map(key => summary.items.some(item => item.amounts[key] != null));
  const months = summary.months.map((month, index) => ({
    key: month.month, name: monthNames[index], reached: reached[index], entered: entered[index],
    moneyIn: BigInt(month.money_in_minor), moneyOut: BigInt(month.money_out_minor), remainder: BigInt(month.remainder_minor),
    // Blanks in a month that has not come yet are not something to fill in.
    blanks: reached[index] ? month.missing_count : 0,
  }));
  const blanks = months.reduce((count, month) => count + month.blanks, 0);
  const cells = (amounts: Record<string, string | null>): Cell[] => keys.map(key => !(key in amounts) ? 'absent' : amounts[key] == null ? 'blank' : { minor: BigInt(amounts[key]!) });
  const soFar = (partial: boolean[]) => partial.some((value, index) => value && reached[index]);

  const sectionName = (id: string) => summary.sections.find(section => section.id === id)?.name ?? '';
  const sections: SectionRows[] = summary.sections.map((section, tone) => {
    const rows = summary.items.filter(item => item.section_id === section.id).map(item => {
      const own = cells(item.amounts);
      const partial = own.map(cell => cell === 'blank');
      const first = (amounts: Record<string, unknown>) => keys.findIndex(key => key in amounts);
      const last = (amounts: Record<string, unknown>) => keys.reduce((at, key, index) => key in amounts ? index : at, -1);
      // An item that moved has a row in each section it sat in.
      const moved = summary.items.filter(other => other.id === item.id && other.section_id !== item.section_id).map(other =>
        first(other.amounts) > last(item.amounts) ? `In ${sectionName(other.section_id)} from ${monthNames[first(other.amounts)]}` : `In ${sectionName(other.section_id)} until ${monthNames[last(other.amounts)]}`);
      return { key: `${section.id}-${item.id}`, id: item.id, name: item.name, note: [shape(own, reached, exponent), ...moved].join(' · '), cells: own, total: BigInt(item.total_minor), soFar: soFar(partial), partial };
    });
    const totals = summary.by_section.find(line => line.section_id === section.id);
    const partial = keys.map((_, index) => rows.some(row => row.partial[index]));
    const subtotal: Row = { key: section.id, name: 'Subtotal', note: '', cells: cells(totals?.amounts ?? {}), total: BigInt(totals?.total_minor ?? '0'), soFar: soFar(partial), partial };
    return { id: section.id, name: section.name, direction: section.direction, tone: tone % 10, billAmounts: section.amount_label === 'Bill amount', rows, subtotal };
  }).filter(section => section.rows.length > 0);

  const categories = (direction: 'in' | 'out') => summary.by_category.filter(line => line.direction === direction).map(line => {
    // A category waits on a blank item that carries it.
    const partial = keys.map(key => summary.items.some(item => item.direction === direction && (item.category_id ?? null) === (line.category_id ?? null) && key in item.amounts && item.amounts[key] == null));
    const total = BigInt(line.total_minor);
    return { key: `${direction}-${line.category_id ?? 'none'}`, name: line.name, note: total < 0n ? 'Credits, taken off the total' : line.category_id == null ? 'Amounts with no category' : '', cells: cells(line.amounts), total, soFar: soFar(partial), partial, none: line.category_id == null, credit: total < 0n };
  // Credits and amounts with no category stay at the foot of the list.
  }).sort((a, b) => Number(a.credit || a.none) - Number(b.credit || b.none));

  const complete = months.filter(month => month.reached && month.entered && month.blanks === 0);
  const largest = complete.length > 1 ? complete.reduce((best, month) => month.remainder > best.remainder ? month : best) : undefined;
  const smallest = complete.length > 1 ? complete.reduce((best, month) => month.remainder < best.remainder ? month : best) : undefined;
  /** The section on one side that was alone at its highest of the year in a month. */
  const peak = (key: string, direction: 'in' | 'out') => sections.filter(section => section.direction === direction).flatMap(section => {
    const values = section.subtotal.cells.map(cell => amountOf(cell) ?? 0n);
    const top = values.reduce((a, b) => b > a ? b : a, 0n);
    return top > 0n && values[keys.indexOf(key)] === top && values.filter(value => value === top).length === 1 ? [{ name: section.name, minor: top }] : [];
  }).sort((a, b) => a.minor > b.minor ? -1 : 1)[0];

  const last = reached.lastIndexOf(true);
  return {
    year: keys[0].slice(0, 4), currency: summary.currency, exponent, months, sections, blanks,
    categories: { in: categories('in'), out: categories('out') },
    moneyIn: BigInt(summary.total.money_in_minor), moneyOut: BigInt(summary.total.money_out_minor), remainder: BigInt(summary.total.remainder_minor),
    hasAmounts: entered.some(Boolean),
    // "January to November" while the year is under way.
    span: last < 0 || last === keys.length - 1 ? '' : last === 0 ? monthNames[0] : `${monthNames[0]} to ${monthNames[last]}`,
    // `divider` is the first month not reached yet, where a rule is drawn, when the year is under way.
    current: keys.indexOf(now), lastReached: last, divider: last >= 0 ? last + 1 : -1,
    largest: largest && smallest && largest.key !== smallest.key ? largest : undefined,
    smallest: largest && smallest && largest.key !== smallest.key ? smallest : undefined,
    peak,
  };
}

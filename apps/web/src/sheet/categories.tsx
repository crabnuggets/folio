import type { S } from '../lib/api';
import type { Sheet } from './shared';

export type Category = S['MonthlyCategory'];

/** One line of a month by category, with the items and explanations counted in it. */
export type CategoryLine = { id: string | null; name: string; minor: bigint; parts: { name: string; from: string; minor: bigint }[] };

export const categoryName = (categories: Category[], id: string | null | undefined) => categories.find(category => category.id === id)?.name;

/** Counts every entered amount once. An explanation counts under its own category, or its item's when it has none.
 * An item without explanations, and whatever its explanations leave unexplained, counts under the item's category. */
export function summarizeCategories(sheet: Sheet) {
  const lines = { in: new Map<string | null, CategoryLine>(), out: new Map<string | null, CategoryLine>() };
  const add = (direction: 'in' | 'out', id: string | null | undefined, name: string, from: string, minor: bigint) => {
    const known = categoryName(sheet.categories, id);
    const key = known ? id! : null;
    const line = lines[direction].get(key) ?? { id: key, name: known ?? 'No category', minor: 0n, parts: [] };
    line.minor += minor; line.parts.push({ name, from, minor });
    lines[direction].set(key, line);
  };
  for (const section of sheet.sections) for (const item of section.items) {
    if (item.amount_minor == null) continue;
    if (!item.explanations?.length) { add(section.direction, item.category_id, item.name, `Item in ${section.name}`, BigInt(item.amount_minor)); continue; }
    for (const part of item.explanations) add(section.direction, part.category_id ?? item.category_id, part.name, `Explanation on ${item.name}`, BigInt(part.amount_minor));
    if (item.unexplained_minor != null) add(section.direction, item.category_id, item.name, 'Unexplained part', BigInt(item.unexplained_minor));
  }
  // Largest first, so credits such as cashback come last.
  const sorted = (direction: 'in' | 'out') => [...lines[direction].values()]
    .map(line => ({ ...line, parts: line.parts.sort((a, b) => a.minor > b.minor ? -1 : a.minor < b.minor ? 1 : 0) }))
    .sort((a, b) => a.minor > b.minor ? -1 : a.minor < b.minor ? 1 : a.name.localeCompare(b.name));
  const groups = { in: sorted('in'), out: sorted('out') };
  const loose = [...groups.in, ...groups.out].filter(line => line.id == null);
  return { ...groups, uncategorised: { count: loose.reduce((count, line) => count + line.parts.length, 0), minor: loose.reduce((total, line) => total + line.minor, 0n) } };
}

/** How many items and explanations on this sheet use each category. */
export function categoryUse(sheet: Sheet) {
  const use = new Map<string, number>();
  const count = (id: string | null | undefined) => { if (id) use.set(id, (use.get(id) ?? 0) + 1); };
  for (const item of sheet.sections.flatMap(section => section.items)) {
    count(item.category_id);
    item.explanations?.forEach(part => count(part.category_id));
  }
  return use;
}

/** A native list keeps the keyboard, screen reader and phone behaviour people already know. */
export function CategorySelect({ id, label, labelledBy, value, categories, suggested = [], disabled, blank, onChange }: {
  id?: string; label?: string; labelledBy?: string; value: string; categories: Category[]; suggested?: Category[]; disabled?: boolean; blank?: string; onChange(value: string): void;
}) {
  return <select id={id} className={`category-select${value ? '' : ' is-blank'}`} aria-label={label} aria-labelledby={labelledBy} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
    <option value="">{value ? blank ?? 'No category' : 'Choose category'}</option>
    {suggested.map(category => <option key={category.id} value={category.id}>{category.name} (new)</option>)}
    {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
  </select>;
}

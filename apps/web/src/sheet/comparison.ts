import { groupAmount, moneyInput } from '../lib/money';
import { categoryName } from './categories';
import type { Item, Sheet } from './shared';

/** An item's difference from its recent average, in words. The API decides which differences are worth saying. */
export function comparisonText(item: Item, sheet: Sheet) {
  const comparison = item.comparison;
  if (!comparison) return undefined;
  const below = comparison.difference_minor.startsWith('-');
  const money = (minor: string) => groupAmount(moneyInput(minor, sheet.currency_exponent));
  // With a recent average of zero there is no percentage, so the amount itself is the difference.
  const size = comparison.percent != null ? `${comparison.percent}%` : money(below ? comparison.difference_minor.slice(1) : comparison.difference_minor);
  const short = `${size} ${below ? 'below' : 'above'}`;
  const category = categoryName(sheet.categories, comparison.category_id);
  return { short, full: `${short} its recent average of ${money(comparison.average_minor)}${category ? `, mostly ${category}` : ''}.` };
}

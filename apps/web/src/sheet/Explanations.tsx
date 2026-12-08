import { useEffect, useId, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { S } from '../lib/api';
import { groupAmount, moneyInput } from '../lib/money';
import { prefersMotion } from '../lib/motion';
import { useShowAllExplanations } from '../lib/preferences';
import { ChevronRight } from '../components/icons';
import { CategorySelect, type Category } from './categories';

export type ExplanationRow = {
  key: string; name: string; minor: bigint; kind: 'part' | 'rollup' | 'unexplained';
  /** Percent of the item's amount, drawn as a bar under the top three charges. */
  share?: number;
  /** Shown in only one of the two views, so it fades in when the list opens or closes. */
  swaps: boolean;
  /** Position among the item's explanations, for a line that is one explanation. */
  index?: number;
  categoryId?: string;
  /** First of the charges still without a category, which stay in view below the rest. */
  heading?: boolean;
};

/** A card's choice to show its full list or its top three, made since the sheet-wide switch last changed. */
export type ExplanationChoice = { revision: number; open: boolean };

const topCount = 3;
const descending = (a: { minor: bigint }, b: { minor: bigint }) => a.minor > b.minor ? -1 : a.minor < b.minor ? 1 : 0;

/** The full list sorts charges largest first, then credits. The short list keeps the top three
 * charges and rolls the rest and the credits into one line each, so it still adds up to the same amount. */
export function summarizeExplanations(parts: S['MonthlyExplanation'][], amountMinor: string | null | undefined, unexplainedMinor: string | null | undefined, open: boolean) {
  const entries = parts.map((part, index) => ({ key: `part-${index}`, index, name: part.name, minor: BigInt(part.amount_minor), categoryId: part.category_id }));
  // Once some of a bill has categories, the lines still without one stay in view until they have one.
  const pull = entries.some(entry => entry.categoryId) && entries.some(entry => !entry.categoryId);
  const loose = pull ? entries.filter(entry => !entry.categoryId).sort(descending) : [];
  const listed = pull ? entries.filter(entry => entry.categoryId) : entries;
  const charges = listed.filter(entry => entry.minor >= 0n).sort(descending);
  const credits = listed.filter(entry => entry.minor < 0n).sort((a, b) => descending(b, a));
  const amount = amountMinor == null ? 0n : BigInt(amountMinor);
  const share = (minor: bigint) => amount > 0n ? Math.min(100, Number(minor * 1000n / amount) / 10) : undefined;
  const rest = charges.slice(topCount);
  const rollRest = rest.length > 1, rollCredits = credits.length > 1;
  const collapsible = rest.length > 0 && (rollRest || rollCredits);
  const part = (entry: typeof entries[number], index: number, swaps: boolean): ExplanationRow => ({ ...entry, kind: 'part', share: index < topCount ? share(entry.minor) : undefined, swaps });
  const sum = (list: typeof entries) => list.reduce((total, entry) => total + entry.minor, 0n);
  const rows: ExplanationRow[] = charges.slice(0, topCount).map((entry, index) => part(entry, index, false));
  if (open || !collapsible) {
    rows.push(...rest.map((entry, index) => part(entry, index + topCount, collapsible && rollRest)));
    rows.push(...credits.map(entry => part(entry, topCount, collapsible && rollCredits)));
  } else {
    if (rollRest) rows.push({ key: 'rest', name: `${rest.length} smaller charges`, minor: sum(rest), kind: 'rollup', swaps: true });
    else rows.push(...rest.map(entry => part(entry, topCount, false)));
    if (rollCredits) rows.push({ key: 'credits', name: `${credits.length} credits`, minor: sum(credits), kind: 'rollup', swaps: true });
    else rows.push(...credits.map(entry => part(entry, topCount, false)));
  }
  rows.push(...loose.map((entry, index): ExplanationRow => ({ ...entry, kind: 'part', swaps: false, heading: index === 0 })));
  if (unexplainedMinor != null && BigInt(unexplainedMinor) > 0n) rows.push({ key: 'unexplained', name: 'Unexplained', minor: BigInt(unexplainedMinor), kind: 'unexplained', swaps: false });
  return { rows, collapsible };
}

/** Holds the toggle where it was pressed while the list above it folds away, then makes sure the item's name is in view. */
function keepInPlace(toggle: HTMLElement, top: number, ms: number) {
  const end = performance.now() + ms;
  let frame = 0;
  const step = (now: number) => {
    if (!toggle.isConnected) return;
    const drift = toggle.getBoundingClientRect().top - top;
    if (Math.abs(drift) >= 1) window.scrollBy(0, drift);
    if (now < end) { frame = requestAnimationFrame(step); return; }
    toggle.closest('.sheet-row')?.querySelector('.item-cell')?.scrollIntoView({ block: 'nearest' });
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

export function Explanations({ label, parts, amountMinor, unexplainedMinor, exponent, choice, onChoice, categories, disabled = false, onCategory }: {
  label: string; parts: S['MonthlyExplanation'][]; amountMinor: string | null | undefined; unexplainedMinor: string | null | undefined; exponent: number; choice: ExplanationChoice | null; onChoice(choice: ExplanationChoice): void;
  categories: Category[]; disabled?: boolean; onCategory(index: number, categoryId: string): void;
}) {
  const { showAll, revision } = useShowAllExplanations();
  // A card's own choice lasts until the sheet-wide switch changes or the page reloads.
  const open = choice?.revision === revision ? choice.open : showAll;
  const { rows, collapsible } = summarizeExplanations(parts, amountMinor, unexplainedMinor, open);
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const shown = useRef<boolean>(undefined);
  const height = useRef<number>(undefined);
  const motion = useRef<Animation>(undefined);
  const stopPinning = useRef<() => void>(undefined);
  useEffect(() => () => stopPinning.current?.(), []);
  // Rows that appear after the first render fade in; the list as first drawn does not.
  const settled = useRef(false);
  if (shown.current !== undefined && shown.current !== open) settled.current = true;
  // The box grows or folds from its last drawn height to its new one.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    if (shown.current !== undefined && shown.current !== open) {
      const from = motion.current?.playState === 'running' ? element.getBoundingClientRect().height : height.current;
      motion.current?.cancel();
      const to = element.getBoundingClientRect().height;
      height.current = to;
      if (from != null && Math.abs(from - to) >= 1 && prefersMotion() && element.animate) {
        const animation = element.animate([{ height: `${from}px` }, { height: `${to}px` }], open ? { duration: 380, easing: 'cubic-bezier(.22, 1, .36, 1)' } : { duration: 220, easing: 'ease-in' });
        element.classList.add('is-moving');
        animation.onfinish = () => {
          if (motion.current !== animation) return;
          motion.current = undefined; element.classList.remove('is-moving'); height.current = element.getBoundingClientRect().height;
        };
        motion.current = animation;
      } else { motion.current = undefined; element.classList.remove('is-moving'); }
    } else if (motion.current?.playState !== 'running') height.current = element.getBoundingClientRect().height;
    shown.current = open;
  });
  const swapping = rows.filter(row => row.swaps).length;
  // However many rows arrive, the last one starts within 200ms.
  const step = swapping ? Math.min(24, 200 / swapping) : 0;
  let order = 0;
  const value = (minor: bigint) => groupAmount(moneyInput(minor.toString(), exponent));
  return <div ref={box} className="explanations">
    <dl id={listId} className="explanation-list" aria-label={label}>
      {rows.map(row => {
        const entering = settled.current && row.swaps;
        const style = entering ? { '--delay': `${Math.round(order++ * step)}ms` } as CSSProperties : undefined;
        const className = [row.kind === 'rollup' && 'is-rollup', row.kind === 'unexplained' && 'unexplained', entering && 'is-entering', row.heading && 'has-heading'].filter(Boolean).join(' ') || undefined;
        return <div key={row.key} className={className} style={style}>
          <dt>{row.name}{row.share != null && <span className="share-bar" aria-hidden="true" style={{ '--share': `${row.share}%` } as CSSProperties} />}</dt>
          {row.index != null && (categories.length > 0 || row.categoryId) && <dd className="explanation-category"><CategorySelect label={`Category for ${row.name}`} value={row.categoryId ?? ''} categories={categories} disabled={disabled} onChange={id => onCategory(row.index!, id)} /></dd>}
          <dd className="explanation-amount">{value(row.minor)}</dd>
        </div>;
      })}
    </dl>
    {collapsible && <button type="button" ref={toggle} className="explanation-toggle" aria-expanded={open} aria-controls={listId} onClick={() => {
      const top = toggle.current?.getBoundingClientRect().top;
      stopPinning.current?.(); stopPinning.current = undefined;
      onChoice({ revision, open: !open });
      if (open && toggle.current && top != null) stopPinning.current = keepInPlace(toggle.current, top, prefersMotion() ? 260 : 0);
    }}><ChevronRight size={16} />{open ? `Show top ${topCount}` : `Show all ${parts.length}`}</button>}
  </div>;
}

import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { monthNames } from '../lib/money';
import { ChevronLeft, ChevronRight } from './icons';

const value = (year: number, month: number) => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
const shift = (year: number, month: number, delta: number) => { const index = year * 12 + month - 1 + delta; return { year: Math.floor(index / 12), month: index % 12 + 1 }; };

const phoneQuery = '(max-width: 640px)';
const subscribe = (onChange: () => void) => {
  const query = window.matchMedia?.(phoneQuery);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
};
const isPhone = () => Boolean(window.matchMedia?.(phoneQuery).matches);

/** Month tabs and a year stepper. The selected tab joins the month sheet below it.
 * Wide screens show the selected year's twelve months. Phones show five months centred on
 * the selected one, crossing into the next or previous year where needed. */
export function MonthTabs({ month, current, disabled, reason, onChange }: { month: string; current: string; disabled: boolean; reason?: string; onChange(value: string): void }) {
  const year = Number(month.slice(0, 4));
  const selected = Number(month.slice(5));
  const phone = useSyncExternalStore(subscribe, isPhone, () => false);
  const strip = useRef<HTMLDivElement>(null);
  // The strip scrolls rather than the page; keep the selected tab in view.
  useLayoutEffect(() => {
    const tab = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (tab && strip.current) strip.current.scrollLeft = tab.offsetLeft - strip.current.offsetLeft - (strip.current.clientWidth - tab.offsetWidth) / 2;
  }, [month, phone]);
  const tab = (tabYear: number, tabMonth: number) => {
    const target = value(tabYear, tabMonth);
    const pressed = target === month;
    const name = monthNames[tabMonth - 1];
    const label = pressed ? name : tabYear === year ? name.slice(0, 3) : `${name.slice(0, 3)} ’${String(tabYear).slice(-2)}`;
    return <button type="button" key={target} className={`month-tab${target === current ? ' is-current' : ''}`} aria-label={`${name} ${tabYear}`} aria-pressed={pressed} aria-current={target === current ? 'date' : undefined}
      disabled={disabled || tabYear < 1900 || tabYear > 9999} onClick={() => { if (!pressed) onChange(target); }}>{label}</button>;
  };
  return <div className="month-tabs" role="group" aria-label="Month" title={reason}>
    <div className="year-stepper">
      <button type="button" className="icon-button quiet" aria-label="Previous year" title="Previous year" disabled={disabled || year <= 1900} onClick={() => onChange(value(year - 1, selected))}><ChevronLeft /></button>
      <span className="year-label">{year}</span>
      <button type="button" className="icon-button quiet" aria-label="Next year" title="Next year" disabled={disabled || year >= 9999} onClick={() => onChange(value(year + 1, selected))}><ChevronRight /></button>
    </div>
    <div className="month-strip" ref={strip}>{phone
      ? [-2, -1, 0, 1, 2].map(delta => { const at = shift(year, selected, delta); return tab(at.year, at.month); })
      : monthNames.map((_, index) => tab(year, index + 1))}</div>
  </div>;
}

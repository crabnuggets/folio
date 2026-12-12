import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { monthNames } from '../lib/money';
import { usePresence } from '../lib/motion';
import { ChevronLeft, ChevronRight, YearGrid } from './icons';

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
 * the selected one, crossing into the next or previous year where needed.
 * Year opens the year view. While `yearView` is set no month is selected, and the stepper changes that year only. */
export function MonthTabs({ month, yearView, current, disabled, reason, onChange, onYear }: { month: string; yearView?: number; current: string; disabled: boolean; reason?: string; onChange(value: string): void; onYear(year: number): void }) {
  const year = yearView ?? Number(month.slice(0, 4));
  const step = (to: number) => yearView == null ? onChange(value(to, selected)) : onYear(to);
  const selected = Number(month.slice(5));
  const phone = useSyncExternalStore(subscribe, isPhone, () => false);
  const strip = useRef<HTMLDivElement>(null);
  // The strip scrolls rather than the page; keep the selected tab in view.
  useLayoutEffect(() => {
    const tab = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (tab && strip.current) strip.current.scrollLeft = tab.offsetLeft - strip.current.offsetLeft - (strip.current.clientWidth - tab.offsetWidth) / 2;
  }, [month, phone, yearView]);
  const tab = (tabYear: number, tabMonth: number) => {
    const target = value(tabYear, tabMonth);
    const pressed = yearView == null && target === month;
    const name = monthNames[tabMonth - 1];
    const label = pressed ? name : tabYear === year ? name.slice(0, 3) : `${name.slice(0, 3)} ’${String(tabYear).slice(-2)}`;
    return <button type="button" key={target} className={`month-tab${target === current ? ' is-current' : ''}`} aria-label={`${name} ${tabYear}`} aria-pressed={pressed} aria-current={target === current ? 'date' : undefined}
      disabled={disabled || tabYear < 1900 || tabYear > 9999} onClick={() => { if (!pressed) onChange(target); }}>{label}</button>;
  };
  return <div className="month-tabs" role="group" aria-label="Month" title={reason}>
    <div className="year-stepper">
      <button type="button" className="icon-button quiet" aria-label="Previous year" title="Previous year" disabled={disabled || year <= 1900} onClick={() => step(year - 1)}><ChevronLeft /></button>
      <YearPicker year={year} thisYear={Number(current.slice(0, 4))} disabled={disabled} onPick={step} />
      <button type="button" className="icon-button quiet" aria-label="Next year" title="Next year" disabled={disabled || year >= 9999} onClick={() => step(year + 1)}><ChevronRight /></button>
    </div>
    <button type="button" className="year-tab" aria-pressed={yearView != null} aria-label={`${year}, whole year`} disabled={disabled} onClick={() => { if (yearView == null) onYear(year); }}><YearGrid />Year</button>
    <div className="month-strip" ref={strip}>{phone
      ? [-2, -1, 0, 1, 2].map(delta => { const at = shift(year, selected, delta); return tab(at.year, at.month); })
      : monthNames.map((_, index) => tab(year, index + 1))}</div>
  </div>;
}

/** The year opens a short list of nearby years. Picking one keeps the month. */
function YearPicker({ year, thisYear, disabled, onPick }: { year: number; thisYear: number; disabled: boolean; onPick(year: number): void }) {
  const [open, setOpen] = useState(false);
  const { mounted, closing } = usePresence(open && !disabled);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // A disabled picker closes for good rather than reopening when it is enabled again.
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  const years = Array.from({ length: 5 }, (_, index) => thisYear - 3 + index);
  if (!years.includes(year)) { years.push(year); years.sort((a, b) => a - b); }
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    root.current?.querySelector<HTMLButtonElement>('.year-option[aria-current="true"]')?.focus();
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  return <div className="year-picker" ref={root} onBlur={event => { if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => {
    if (!open) return;
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const options = Array.from(root.current?.querySelectorAll<HTMLButtonElement>('.year-option') ?? []);
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : at < 0 ? (event.key === 'ArrowDown' ? 0 : options.length - 1) : (at + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options[next]?.focus();
  }}>
    <button type="button" ref={trigger} className={`year-button${open ? ' is-active' : ''}`} aria-expanded={open && !disabled} disabled={disabled} aria-label={`${year}, choose a year`} title="Choose a year" onClick={() => setOpen(!open)}><span className="year-label">{year}</span></button>
    {mounted && <ul className={`year-menu${closing ? ' is-closing' : ''}`} aria-label="Year" inert={closing}>
      {years.map(option => <li key={option}><button type="button" className="year-option" aria-current={option === year ? 'true' : undefined} disabled={option < 1900 || option > 9999} onClick={() => { close(); if (option !== year) onPick(option); }}>
        <span>{option}</span>{option === thisYear && <span className="year-note">This year</span>}</button></li>)}
    </ul>}
  </div>;
}

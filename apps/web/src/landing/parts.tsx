import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Mark } from '../components/Brand';
import { ArrowRight, Check, Repeat } from '../components/icons';
import { groupAmount, monthNames, moneyInput, parseMoney } from '../lib/money';
import { useCountUp } from '../lib/motion';
import { blankNote, subtotal, totals, year, type Item, type Section } from './sample';

const money = (cents: number) => groupAmount(moneyInput(String(cents), 2));

/** Blank is null. Text that is not an amount yet is undefined, and changes nothing. */
function parseAmount(text: string): number | null | undefined {
  if (!text.trim()) return null;
  try {
    const cents = Number(parseMoney(text, 2));
    return cents >= 0 ? cents : undefined;
  } catch { return undefined; }
}

export const vars = (values: Record<string, string | number>) => values as CSSProperties;

/** A figure that counts to its new value. */
export function CountUp({ cents }: { cents: number }) {
  return <>{money(Number(useCountUp(String(cents))))}</>;
}

export function SignInLink({ light }: { light?: boolean }) {
  return <a className={`lp-cta${light ? ' is-light' : ''}`} href="/sign-in">Sign in<ArrowRight /></a>;
}

export function Head({ links }: { links: [label: string, href: string][] }) {
  return <header className="lp-head">
    <a className="lp-brand" href="#top" aria-label="Folio"><Mark size={36} />Folio</a>
    <nav className="lp-nav" aria-label="Page">
      {links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
      <a className="lp-signin" href="/sign-in">Sign in</a>
    </nav>
  </header>;
}

/** The mark's two sheets and dot without its tile, for use as a graphic. */
export function Leaves({ className }: { className?: string }) {
  return <svg className={`lp-leaves ${className ?? ''}`} viewBox="6 0 46 48" aria-hidden="true">
    <rect className="lp-leaf-back" x="12" y="9" width="30" height="34" rx="6" />
    <rect className="lp-leaf-front" x="12" y="9" width="30" height="34" rx="6" />
    <circle className="lp-leaf-dot" cx="35" cy="36" r="6.2" />
  </svg>;
}

function AmountField({ item, onChange }: { item: Item; onChange(cents: number | null): void }) {
  const format = (cents: number | null) => cents == null ? '' : money(cents);
  const [text, setText] = useState(format(item.cents));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(format(item.cents)); }, [item.cents]);
  return <input className="lp-amount" inputMode="decimal" maxLength={12} autoComplete="off" aria-label={`${item.name} amount`} placeholder="Blank" value={text}
    onFocus={() => { focused.current = true; }}
    onBlur={() => { focused.current = false; setText(format(item.cents)); }}
    onChange={event => {
      setText(event.target.value);
      const cents = parseAmount(event.target.value);
      if (cents !== undefined) onChange(cents);
    }} />;
}

function difference(item: Item): string | null {
  if (item.average == null || item.cents == null) return null;
  const percent = Math.round((item.cents - item.average) / item.average * 100);
  return Math.abs(percent) < 20 ? null : `${Math.abs(percent)}% ${percent > 0 ? 'above' : 'below'} its recent average of ${money(item.average)}`;
}

/** A card bill's explanations: each charge with its share, credits negative, and what is left unexplained. */
function Parts({ item }: { item: Item }) {
  if (!item.parts || item.cents == null) return null;
  const explained = item.parts.reduce((sum, part) => sum + part.cents, 0);
  const total = item.cents;
  return <dl className="lp-parts">
    {item.parts.map(part => <div key={part.name}>
      <dt>{part.name}{part.cents > 0 && <i className="lp-share" style={vars({ '--share': `${Math.min(100, part.cents / total * 100)}%` })} />}</dt>
      <dd>{money(part.cents)}</dd>
    </div>)}
    {explained < total && <div className="lp-unexplained"><dt>Not explained</dt><dd>{money(total - explained)}</dd></div>}
  </dl>;
}

/** A section as the app draws it: a colour tab joined to a sheet of rows, with the sum at the foot. */
export function SectionCard({ section, onAmount, open }: { section: Section; onAmount?(id: string, cents: number | null): void; open?: string }) {
  return <section className={`lp-section tone-${section.tone}`} data-section={section.id}>
    <h3 className="lp-tab">{section.name}</h3>
    <div className="lp-body">
      <ul>{section.items.map(item => {
        const differs = difference(item);
        return <li key={item.id} className="lp-row">
          <div className="lp-item">
            <span className="lp-name">{item.name}</span>
            {item.cents == null && item.usual != null && onAmount
              ? <button type="button" className="lp-link" onClick={() => onAmount(item.id, item.usual!)}>Use usual {money(item.usual)}</button>
              : differs ? <span className="lp-meta is-strong">{differs}</span>
              : item.monthly && <span className="lp-meta"><Repeat />Monthly</span>}
          </div>
          {onAmount ? <AmountField item={item} onChange={cents => onAmount(item.id, cents)} />
            : <output className={`lp-amount${item.cents == null ? ' is-blank' : ''}`}>{item.cents == null ? 'Blank' : money(item.cents)}</output>}
          {open === item.id && <Parts item={item} />}
        </li>;
      })}</ul>
      <p className="lp-foot">Subtotal <output>{money(subtotal(section))}</output></p>
    </div>
  </section>;
}

/** Money in and money out on one scale, split by section. The striped rest of the bar is the remainder. */
export function Bars({ sections }: { sections: Section[] }) {
  const { moneyIn, moneyOut } = totals(sections);
  const scale = Math.max(moneyIn, moneyOut);
  const bar = (direction: 'in' | 'out') => <div className="lp-bar" aria-hidden="true">{sections.filter(section => section.direction === direction).map(section =>
    <i key={section.id} className={`tone-${section.tone}`} style={{ width: `${scale ? subtotal(section) / scale * 100 : 0}%` }} />)}</div>;
  return <div className="lp-bars">
    <p className="lp-bar-head"><span>Money in</span><strong>{money(moneyIn)}</strong></p>{bar('in')}
    <p className="lp-bar-head"><span>Money out</span><strong>{money(moneyOut)}</strong></p>{bar('out')}
    <ul className="lp-key" aria-label="Subtotals by section">{sections.map(section =>
      <li key={section.id}><i aria-hidden="true" className={`tone-${section.tone}`} />{section.name}<strong>{money(subtotal(section))}</strong></li>)}</ul>
  </div>;
}

const proposals = [
  { id: 'cashback', name: 'Cashback card bill', cents: 148235, source: 'Statement dated 18 December, 5 charges and 1 credit' },
  { id: 'travel', name: 'Travel card bill', cents: 64010, source: 'Statement dated 20 December' },
  { id: 'utilities', name: 'Utilities', cents: 15120, source: 'Bill dated 12 December' },
];

/** Proposals from Claude. Each one waits until it is accepted, and only then counts. */
export function Proposals() {
  const [accepted, setAccepted] = useState<string[]>([]);
  const counted = proposals.filter(proposal => accepted.includes(proposal.id)).reduce((sum, proposal) => sum + proposal.cents, 0);
  return <div className="lp-proposals">
    <h3>Pending proposals</h3>
    <ul>{proposals.map(proposal => <li key={proposal.id}>
      <div><span className="lp-name">{proposal.name}</span><span className="lp-meta">{proposal.source}</span></div>
      <strong>{money(proposal.cents)}</strong>
      {accepted.includes(proposal.id)
        ? <span className="lp-done"><Check />On the sheet</span>
        : <button type="button" onClick={() => setAccepted([...accepted, proposal.id])}>Accept</button>}
    </li>)}</ul>
    <p className="lp-foot">Counted in money out <output><CountUp cents={counted} /></output></p>
  </div>;
}

/** The year: money in and money out for each month on one scale. A month with a blank is marked. */
export function YearChart({ active, onPick }: { active: number; onPick(month: number): void }) {
  const scale = Math.max(...year.map(month => Math.max(month.moneyIn, month.moneyOut)));
  const month = year[active]!;
  return <div className="lp-year">
    <div className="lp-year-months">{year.map((totals, index) => <button type="button" key={index} aria-pressed={index === active}
      aria-label={monthNames[index]} onClick={() => onPick(index)} onMouseEnter={() => onPick(index)} onFocus={() => onPick(index)}>
      <span className="lp-cols" aria-hidden="true">
        <i className="is-in" style={vars({ '--h': `${totals.moneyIn / scale * 100}%` })} />
        <i className={`is-out${totals.blanks ? ' has-blank' : ''}`} style={vars({ '--h': `${totals.moneyOut / scale * 100}%` })} />
      </span>
      <span>{monthNames[index]![0]}<span className="lp-rest">{monthNames[index]!.slice(1, 3)}</span></span>
    </button>)}</div>
    <p className="lp-year-read" aria-live="polite">
      <strong>{monthNames[active]}</strong>
      <span>In {money(month.moneyIn)}</span><span>Out {money(month.moneyOut)}</span><span>Remainder {money(month.remainder)}</span>
      {month.blanks > 0 && <span>{blankNote(month.blanks)}</span>}
    </p>
  </div>;
}

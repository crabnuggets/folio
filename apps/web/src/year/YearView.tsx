import { useState, type CSSProperties, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, errorMessage, type ApiClient } from '../lib/api';
import { groupAmount, monthNames, moneyInput } from '../lib/money';
import { ArrowLeft, ArrowRight, ChevronDown, Table } from '../components/icons';
import { axisTop, percent, whole, yearModel, type Cell, type Row, type Year } from './model';

type Open = (month: string, itemId?: string) => void;
const vars = (values: Record<string, string | number>) => values as CSSProperties;
const short = (index: number) => monthNames[index].slice(0, 3);

/** A whole year, read-only: the remainder, each month, and every item or category through the year.
 * Amounts are entered on a monthly sheet; everything here opens one. */
export function YearView({ api, signedIn, year, now, version, onOpen }: { api: ApiClient; signedIn: boolean; year: number; now: string; version?: number; onOpen: Open }) {
  const id = String(year).padStart(4, '0');
  // The sheet's version is part of the key, so a change made on a month is read again.
  const query = useQuery({ queryKey: ['monthly-summary', id, version], enabled: signedIn, staleTime: 0, queryFn: () => api.get<'MonthlySummary'>(`/monthly-summary?from=${id}-01&to=${id}-12`) });
  const [by, setBy] = useState<'section' | 'category'>('section');
  const [table, setTable] = useState(false);
  if (query.error) return <div className="yv-body"><div className="notice is-error" role="alert"><p>{query.error instanceof ApiError && query.error.status < 500 ? errorMessage(query.error) : `Couldn't load ${year}. Check your connection and try again.`}</p><button type="button" className="primary" onClick={() => void query.refetch()}>Retry loading</button></div></div>;
  if (!query.data) return <div className="yv-body"><p className="page-status is-loading" role="status">Loading {year}. The server may take a moment to wake up.</p></div>;
  const model = yearModel(query.data, now);
  if (!model.hasAmounts) return <>
    <section className="yv-band" aria-label={`${year} summary`}><div className="yv-band-figure"><h1>{year} remainder</h1><output className="yv-remainder is-empty">No amounts yet</output>
      <p className="yv-band-note">Open a month to enter its amounts. The year fills in from the monthly sheets.</p></div></section>
    <div className="yv-body"><p className="yv-foot-note">Read-only: open a month to enter amounts.</p></div>
  </>;
  if (table) return <YearTable model={model} onOpen={onOpen} onBack={() => setTable(false)} />;
  return <>
    <Band model={model} />
    <div className="yv-body">
      <Notes model={model} onOpen={onOpen} />
      <MonthChart model={model} onOpen={onOpen} />
      <section className="yv-through" aria-label="Through the year">
        <div className="yv-head"><h2>Through the year</h2>
          <div className="segmented yv-switch" role="group" aria-label="Rows">{(['section', 'category'] as const).map(value => <label key={value}><input type="radio" name="year-rows" checked={by === value} onChange={() => setBy(value)} />By {value}</label>)}</div></div>
        <MarksKey model={model} category={by === 'category'} />
        {(by === 'section' ? ['in', 'out'] as const : ['out', 'in'] as const).map(direction => <Direction key={direction} model={model} direction={direction} by={by} onOpen={onOpen} />)}
        {by === 'category' && <p className="yv-foot-note">Every entered amount, counted once. A card charge counts in the month of its bill, not the day you paid. Credits and amounts with no category are kept at the foot of each list.</p>}
      </section>
      <div className="yv-foot"><p className="yv-foot-note">Read-only: open a month to enter amounts. Amounts are rounded to the whole {model.currency === 'SGD' ? 'dollar' : 'unit'}; open a row or the table for the exact amounts. All amounts in {model.currency}.</p>
        <button type="button" className="quiet" onClick={() => setTable(true)}><Table />Table of every amount</button></div>
    </div>
  </>;
}

const cents = (model: Year, minor: bigint) => groupAmount(moneyInput(minor.toString(), model.exponent));

/** A figure that leaves out a blank is underlined with dashes, and says so. */
function SoFar({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <span className="yv-sofar" title="So far: a blank is left out">{children}<span className="sr-only"> so far, a blank is left out</span></span> : <>{children}</>;
}

function Band({ model }: { model: Year }) {
  const w = (minor: bigint) => whole(minor, model.exponent);
  const out = model.sections.filter(section => section.direction === 'out');
  const sideSoFar = (direction: 'in' | 'out') => model.sections.some(section => section.direction === direction && section.subtotal.soFar);
  // Money in splits into what went out, by section, and what was left over.
  const splits = model.moneyIn > 0n && model.remainder >= 0n;
  const parts = [...out.map(section => ({ name: section.name, tone: `tone-${section.tone}`, minor: section.subtotal.total, soFar: section.subtotal.soFar })),
    ...(splits ? [{ name: 'Remainder', tone: 'is-remainder', minor: model.remainder, soFar: model.blanks > 0 }] : [])];
  const share = (minor: bigint) => percent(minor, model.moneyIn);
  return <section className="yv-band" aria-label={`${model.year} summary`}>
    <div className="yv-band-figure">
      <h1>{model.year} remainder{model.span && `, ${model.span}`}</h1>
      <output className="yv-remainder"><SoFar on={model.blanks > 0}>{cents(model, model.remainder)}</SoFar></output>
      <p className="yv-band-sum">Money in <SoFar on={sideSoFar('in')}>{w(model.moneyIn)}</SoFar> <em>minus</em> money out <SoFar on={sideSoFar('out')}>{w(model.moneyOut)}</SoFar></p>
      <p className="yv-band-note">{model.remainder < 0n ? 'More went out than came in. ' : splits ? `${share(model.remainder)}% of money in was left over. ` : ''}
        {model.blanks > 0 && `${model.blanks} ${model.blanks === 1 ? 'amount is' : 'amounts are'} still blank and left out, so underlined figures will change. `}Not a bank balance.</p>
    </div>
    {parts.length > 0 && <div className="yv-split">
      <h2>{splits ? `Where the ${w(model.moneyIn)} that came in went` : 'Money out by section'}</h2>
      {splits && <div className="yv-split-bar" role="img" aria-label={`${parts.map(part => `${part.name} ${share(part.minor)}%`).join(', ')} of money in`}>{parts.filter(part => part.minor > 0n).map(part =>
        <i key={part.name} className={part.tone} style={{ flexGrow: Number(part.minor) }}>{share(part.minor) >= 8 ? `${share(part.minor)}%` : ''}</i>)}</div>}
      <ul className="yv-split-key">{parts.map(part => <li key={part.name}><i aria-hidden="true" className={part.tone} /><span>{part.name}</span><strong><SoFar on={part.soFar}>{w(part.minor)}</SoFar></strong>{splits && <small>{share(part.minor)}%</small>}</li>)}</ul>
    </div>}
  </section>;
}

function Notes({ model, onOpen }: { model: Year; onOpen: Open }) {
  const w = (minor: bigint) => whole(minor, model.exponent);
  const unfinished = model.months.filter(month => month.blanks > 0);
  const names = unfinished.map(month => month.name);
  const cause = (key: string, direction: 'in' | 'out') => { const peak = model.peak(key, direction); return peak ? ` Highest month of the year for ${peak.name}, at ${w(peak.minor)}.` : ''; };
  const { largest, smallest } = model;
  if (!unfinished.length && !largest) return null;
  return <section aria-label="Worth a look"><ul className="yv-notes">
    {unfinished.length > 0 && <li><h3>Still to fill in</h3><p className="yv-note-head">{model.blanks} blank {model.blanks === 1 ? 'amount' : 'amounts'}</p>
      <p>{names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} are` : `${names[0]} is`} not finished. {names.length > 1 ? 'Their remainders' : 'Its remainder'} may change once {model.blanks === 1 ? 'this is' : 'these are'} entered, so {names.length > 1 ? 'they are' : 'it is'} left out of the comparisons here.</p>
      <div className="yv-chips">{unfinished.map(month => <button type="button" key={month.key} className="yv-chip" aria-label={`Open ${month.name} ${model.year}, ${month.blanks} blank`} onClick={() => onOpen(month.key)}>{month.name.slice(0, 3)} · {month.blanks} blank<ArrowRight /></button>)}</div></li>}
    {largest && <li><h3>Largest remainder</h3><p className="yv-note-head">{largest.name}, {w(largest.remainder)}</p><p>Money in was {w(largest.moneyIn)}.{cause(largest.key, 'in')}</p></li>}
    {smallest && <li><h3>{smallest.remainder < 0n ? 'More went out than came in' : 'Smallest remainder'}</h3><p className="yv-note-head">{smallest.name}, {smallest.remainder < 0n ? `by ${w(-smallest.remainder)}` : w(smallest.remainder)}</p><p>Money out was {w(smallest.moneyOut)}.{cause(smallest.key, 'out')}</p></li>}
  </ul></section>;
}

/** Money in and money out for each month on one scale from zero, with the remainder drawn from its own zero line.
 * The same list is columns on a wide screen and rows on a phone. */
function MonthChart({ model, onOpen }: { model: Year; onOpen: Open }) {
  const unit = 10 ** model.exponent;
  const top = axisTop(Math.max(...model.months.map(month => Math.max(Number(month.moneyIn), Number(month.moneyOut)))) / unit);
  const reach = Math.max(1, ...model.months.filter(month => month.entered).map(month => Math.abs(Number(month.remainder))));
  const tick = (value: number) => new Intl.NumberFormat('en-SG').format(value);
  return <section className="yv-chart" aria-label="Month by month">
    <div className="yv-head"><h2>Month by month</h2>
      <ul className="yv-key" aria-label="Key"><li><i className="yv-swatch is-in" />Money in</li><li><i className="yv-swatch is-out" />Money out</li><li><i className="yv-swatch is-rem" />Remainder</li><li><i className="yv-swatch is-blank" />Has blank amounts, totals will change</li></ul></div>
    <div className="yv-plot">
      <div className="yv-axis" aria-hidden="true">{[0, 0.25, 0.5, 0.75, 1].map(step => <span key={step} style={vars({ '--at': step })}>{tick(top * step)}</span>)}</div>
      <ul className="yv-months">{model.months.map((month, index) => {
        const tag = month.blanks ? '' : month.key === model.largest?.key ? 'Largest' : month.key === model.smallest?.key ? month.remainder < 0n ? 'More out' : 'Smallest' : '';
        const exact = `Money in ${cents(model, month.moneyIn)}, money out ${cents(model, month.moneyOut)}, remainder ${cents(model, month.remainder)}${month.blanks ? ` so far, ${month.blanks} blank` : ''}`;
        return <li key={month.key}><button type="button" className={`yv-month${month.blanks ? ' is-partial' : ''}${month.entered ? '' : ' is-empty'}${index === model.current ? ' is-current' : ''}`} title={month.entered ? exact : undefined}
          aria-label={`Open ${month.name} ${model.year}. ${month.entered ? exact : 'No amounts yet'}`} onClick={() => onOpen(month.key)}
          style={vars({ '--in': Number(month.moneyIn) / unit / top, '--out': Number(month.moneyOut) / unit / top, '--rem': Math.abs(Number(month.remainder)) / reach })}>
          <span className="yv-month-name">{short(index)}</span>
          <span className="yv-bars" aria-hidden="true">{month.entered && <><i className="yv-in" /><i className="yv-out" /></>}</span>
          <span className="yv-rem" aria-hidden="true">{month.entered && <i className={month.remainder < 0n ? 'is-below' : undefined} />}</span>
          <span className="yv-month-figure">{month.entered ? whole(month.remainder, model.exponent) : '–'}</span>
          <span className="yv-month-tag">{month.blanks ? <b>{month.blanks} blank</b> : tag}</span>
        </button></li>;
      })}</ul>
    </div>
  </section>;
}

/** One row's year as twelve marks. Each row is drawn to its own scale. A total has no blank of its own:
 * an empty month is drawn by why it is empty. */
function Marks({ row, model, side, total = false, credit = false }: { row: Row; model: Year; side: 'in' | 'out'; total?: boolean; credit?: boolean }) {
  const sizes = row.cells.map(cell => typeof cell === 'object' ? Math.abs(Number(cell.minor)) : 0);
  const largest = Math.max(1, ...sizes);
  const mark = (cell: Cell, index: number) => {
    const later = index > model.lastReached;
    if (typeof cell === 'object' && cell.minor !== 0n) return <i className={`yv-bar${row.partial[index] ? ' is-partial' : ''}`} style={vars({ '--size': sizes[index] / largest })} />;
    if (typeof cell === 'object' && !total) return <b className="yv-zero">0</b>;
    if (total && later) return <span className="yv-dash">–</span>;
    if (cell === 'blank' || total && row.partial[index]) return <i className={`yv-blank${later ? ' is-later' : ''}`} />;
    return <i className="yv-dot" />;
  };
  const said = (cell: Cell, index: number) => typeof cell === 'object' && (cell.minor !== 0n || !total) ? `${cents(model, cell.minor)}${row.partial[index] ? ' so far, a blank is left out' : ''}`
    : total && index > model.lastReached ? 'not reached yet' : cell === 'blank' || total && row.partial[index] ? index > model.lastReached ? 'blank, month not reached' : 'blank' : total ? 'nothing' : 'not on that month’s sheet';
  return <span className={`yv-marks is-${side}${credit ? ' is-credit' : ''}`} role="img" aria-label={row.cells.map((cell, index) => `${short(index)} ${said(cell, index)}`).join(', ')}>
    {row.cells.map((cell, index) => <span key={index} className={index === model.divider ? 'is-after' : undefined}>{mark(cell, index)}</span>)}
  </span>;
}

const Initials = ({ model }: { model: Year }) => <span className="yv-initials" aria-hidden="true">{monthNames.map((name, index) => <span key={name} className={`${index === model.current ? 'is-current' : ''}${index === model.divider ? ' is-after' : ''}`}>{name[0]}</span>)}</span>;

function MarksKey({ model, category }: { model: Year; category: boolean }) {
  const current = model.current >= 0 ? ` The line after ${monthNames[model.current][0]} marks the current month, ${monthNames[model.current]}.` : '';
  return <div className="yv-marks-key">
    <p>Each row is drawn to its own scale: the tallest bar is that row’s largest month.{current}<span className="yv-wide"> The long bar beside each total compares {category ? 'categories' : 'items'} within money in, and within money out.</span></p>
    <ul className="yv-key" aria-label="Key">
      <li><i className="yv-sample is-in" />Money in</li><li><i className="yv-sample is-out" />Money out</li><li><i className="yv-blank" />Blank</li>
      {!category && <li><i className="yv-blank is-later" />Blank, month not reached</li>}
      <li><i className="yv-sample is-out is-partial" /><span className="yv-sofar">1,500</span>Total so far, a blank is left out</li>
      {category ? <li><span className="yv-marks is-out is-credit"><span><i className="yv-bar" style={vars({ '--size': 0.6 })} /></span></span>Credit, drawn below the line</li> : <li><b className="yv-zero">0</b>Entered as zero</li>}
      <li><i className="yv-dot" />{category ? 'Nothing that month' : 'Not on that month’s sheet'}</li>
      <li><span className="yv-dash">–</span>Month not reached yet</li>
    </ul>
  </div>;
}

/** The exact amounts of one row, month by month. Each opens its month. */
function Months({ row, model, onOpen }: { row: Row; model: Year; onOpen: Open }) {
  return <ul className="yv-drawer" aria-label={`${row.name}, each month`}>{row.cells.map((cell, index) => {
    const month = model.months[index];
    const later = index > model.lastReached;
    const label = <span className={index === model.current ? 'is-current' : undefined}>{short(index)}</span>;
    // A category has no blank of its own: it waits on a blank item that carries it.
    const waits = !row.id && row.partial[index] && !later;
    return <li key={month.key}>{typeof cell === 'object' ? <button type="button" aria-label={`${month.name}: ${cents(model, cell.minor)}${waits ? ' so far, a blank is left out' : ''}. Open ${month.name} ${model.year}`} onClick={() => onOpen(month.key, row.id)}>{label}<strong className={waits ? 'yv-sofar' : undefined}>{cents(model, cell.minor)}</strong></button>
      : cell === 'blank' || waits ? <button type="button" className={`is-blank${later ? ' is-later' : ''}`} aria-label={`${month.name}: blank${later ? ', month not reached' : ''}. Open ${month.name} ${model.year}`} onClick={() => onOpen(month.key, row.id)}>{label}<em>{later ? 'Not yet' : 'Blank'}</em></button>
      : <span className="yv-absent">{label}<i className="yv-dot" aria-hidden="true" /><span className="sr-only">{month.name}: {row.id ? 'not on that month’s sheet' : 'nothing'}</span></span>}</li>;
  })}</ul>;
}

function Direction({ model, direction, by, onOpen }: { model: Year; direction: 'in' | 'out'; by: 'section' | 'category'; onOpen: Open }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) => setOpen(previous => { const next = new Set(previous); if (!next.delete(key)) next.add(key); return next; });
  const w = (minor: bigint) => whole(minor, model.exponent);
  const sections = model.sections.filter(section => section.direction === direction);
  const total = direction === 'in' ? model.moneyIn : model.moneyOut;
  const lines = by === 'section' ? sections.flatMap(section => section.rows) : model.categories[direction];
  if (!lines.length) return null;
  const longest = lines.reduce((top, line) => line.total > top ? line.total : top, 1n);
  const row = (line: Row & { credit?: boolean; none?: boolean }, tint: boolean) => {
    const shown = open.has(line.key);
    return <li key={line.key} className={`yv-row${line.credit || line.none ? ' is-foot' : ''}`}>
      <div className="yv-row-main">
        <div className="yv-row-name"><p>{line.name}</p>{line.note && <small>{line.note}</small>}</div>
        <Marks row={line} model={model} side={direction} total={by === 'category'} credit={line.credit} />
        <span className={`yv-size is-${direction}${line.none ? ' is-none' : ''}`} aria-hidden="true">{line.total > 0n && <i style={vars({ '--size': Number(line.total) / Number(longest) })} />}</span>
        <span className="yv-row-total"><SoFar on={line.soFar}>{w(line.total)}</SoFar>{by === 'category' && !line.credit && <small>{percent(line.total, total)}%</small>}</span>
        <button type="button" className={`icon-button yv-toggle${tint && shown ? ' tint-button' : ''}`} aria-expanded={shown} aria-label={`${shown ? 'Hide' : 'Show'} each month of ${line.name}`} onClick={() => toggle(line.key)}><ChevronDown /></button>
      </div>
      {shown && <Months row={line} model={model} onOpen={onOpen} />}
    </li>;
  };
  return <>
    <h3 className="yv-direction">Money {direction}<span><SoFar on={sections.some(section => section.subtotal.soFar)}>{w(total)}</SoFar> in {model.year}</span></h3>
    {by === 'category' ? <section className="yv-card" aria-label={`Money ${direction} by category`}>
      <div className="yv-row-main yv-row-head"><span>Largest first</span><Initials model={model} /><span /><span>{model.year} · share</span><span /></div>
      <ul className="yv-rows">{model.categories[direction].map(line => row(line, false))}</ul>
    </section> : sections.map(section => {
      const shown = open.has(section.id);
      return <section key={section.id} className={`section yv-section tone-${section.tone}${shown ? ' is-open' : ''}`} aria-label={section.name}>
        <h4 className="section-tab">{section.name}{section.billAmounts && <span className="section-tab-meta">bill amounts</span>}</h4>
        <div className="section-body">
          <div className="yv-row-main yv-row-head"><span /><Initials model={model} /><span /><span>{model.year}</span><span /></div>
          <button type="button" className="text-button yv-fold" aria-expanded={shown} onClick={() => toggle(section.id)}>{shown ? 'Hide' : 'Show'} {section.rows.length} {section.rows.length === 1 ? 'item' : 'items'}<ChevronDown /></button>
          <ul className="yv-rows">{section.rows.map(line => row(line, true))}</ul>
          <div className="yv-row-main yv-subtotal"><span className="yv-row-name">Subtotal</span><Marks row={section.subtotal} model={model} side={direction} total /><span /><span className="yv-row-total"><SoFar on={section.subtotal.soFar}>{w(section.subtotal.total)}</SoFar></span><span /></div>
        </div>
      </section>;
    })}
  </>;
}

/** Every amount of the year with its cents, as a grid. The fallback for anything the overview rounds or draws. */
function YearTable({ model, onOpen, onBack }: { model: Year; onOpen: Open; onBack(): void }) {
  const amount = (minor: bigint) => cents(model, minor);
  const cell = (row: Row, value: Cell, index: number) => {
    const month = model.months[index];
    if (typeof value === 'object') return <button type="button" className="yv-cell" aria-label={`${row.name}, ${month.name}: ${amount(value.minor)}. Open ${month.name} ${model.year}`} onClick={() => onOpen(month.key, row.id)}>{amount(value.minor)}</button>;
    if (value === 'blank') return <button type="button" className={`yv-cell is-blank${index > model.lastReached ? ' is-later' : ''}`} aria-label={`${row.name}, ${month.name}: blank. Open ${month.name} ${model.year}`} onClick={() => onOpen(month.key, row.id)} />;
    return <><i className="yv-dot" aria-hidden="true" /><span className="sr-only">Not on that month’s sheet</span></>;
  };
  /** A total in a month: nothing to show before the month is reached, and marked when a blank is left out. */
  const sum = (minor: bigint, index: number, partial: boolean, empty: boolean) => index > model.lastReached && minor === 0n ? <span className="yv-dash" aria-label="Month not reached yet">–</span>
    : empty ? <><i className="yv-dot" aria-hidden="true" /><span className="sr-only">Nothing on that month’s sheet</span></> : <SoFar on={partial && index <= model.lastReached}>{amount(minor)}</SoFar>;
  // Money in and money out are marked by their own side's blanks; the remainder by either side's.
  const side = (direction?: 'in' | 'out') => model.sections.filter(section => !direction || section.direction === direction);
  const totals = ([name, direction, pick, total]: [string, 'in' | 'out' | undefined, (month: Year['months'][number]) => bigint, bigint]) => <tr key={name}><th scope="row">{name}</th>
    {model.months.map((month, index) => <td key={month.key} className={index === model.divider ? 'is-after' : undefined}>{sum(pick(month), index, side(direction).some(section => section.subtotal.partial[index]), side(direction).every(section => section.rows.every(row => row.cells[index] === 'absent')))}</td>)}
    <td><SoFar on={side(direction).some(section => section.subtotal.soFar)}>{amount(total)}</SoFar></td></tr>;
  return <>
    <section className="yv-band is-slim" aria-label={`${model.year} summary`}>
      <div><button type="button" className="yv-back" onClick={onBack}><ArrowLeft />Overview</button><h1>Table of every amount</h1></div>
      <p>{model.year} remainder <strong className={model.blanks > 0 ? 'yv-sofar' : undefined}>{amount(model.remainder)}</strong>{model.blanks > 0 && ` so far, ${model.blanks} blank left out`}</p>
    </section>
    <div className="yv-body">
      <ul className="yv-key" aria-label="Key"><li><i className="yv-blank" />Blank: no amount entered</li><li><i className="yv-blank is-later" />Blank, month not reached</li><li><i className="yv-dot" />Not on that month’s sheet, or nothing on it</li><li><span className="yv-sofar">1,500.00</span>Total so far, a blank is left out</li><li><span className="yv-dash">–</span>Month not reached yet</li></ul>
      <div className="yv-table-scroll"><table className="yv-table">
        <thead><tr><th scope="col">Item</th>{model.months.map((month, index) => <th scope="col" key={month.key} className={index === model.divider ? 'is-after' : undefined}>
          <button type="button" className={`text-button${index === model.current ? ' is-current' : ''}`} aria-label={`Open ${month.name} ${model.year}${month.blanks ? `, ${month.blanks} blank` : ''}`} onClick={() => onOpen(month.key)}>{short(index)}</button>{month.blanks > 0 && <small>{month.blanks} blank</small>}</th>)}<th scope="col">{model.year}</th></tr></thead>
        {(['in', 'out'] as const).map(direction => <tbody key={direction}>
          <tr className="yv-table-direction"><th scope="colgroup" colSpan={14}>Money {direction}</th></tr>
          {model.sections.filter(section => section.direction === direction).map(section => [
            <tr key={section.id} className={`yv-table-section tone-${section.tone}`}><th scope="colgroup" colSpan={14}><span>{section.name}</span></th></tr>,
            ...section.rows.map(row => <tr key={row.key}><th scope="row">{row.name}</th>{row.cells.map((value, index) => <td key={index} className={index === model.divider ? 'is-after' : undefined}>{cell(row, value, index)}</td>)}<td><SoFar on={row.soFar}>{amount(row.total)}</SoFar></td></tr>),
            <tr key={`${section.id}-subtotal`} className="yv-table-subtotal"><th scope="row">Subtotal</th>{section.subtotal.cells.map((value, index) => <td key={index} className={index === model.divider ? 'is-after' : undefined}>{sum(typeof value === 'object' ? value.minor : 0n, index, section.subtotal.partial[index], section.rows.every(row => row.cells[index] === 'absent'))}</td>)}<td><SoFar on={section.subtotal.soFar}>{amount(section.subtotal.total)}</SoFar></td></tr>,
          ])}
        </tbody>)}
        <tfoot>{([['Money in', 'in', month => month.moneyIn, model.moneyIn], ['Money out', 'out', month => month.moneyOut, model.moneyOut], ['Monthly remainder', undefined, month => month.remainder, model.remainder]] as Parameters<typeof totals>[0][]).map(totals)}</tfoot>
      </table></div>
      <p className="yv-foot-note">Read-only: select an amount to open its month and enter amounts there. Totals leave blank amounts out. All amounts in {model.currency}.</p>
    </div>
  </>;
}

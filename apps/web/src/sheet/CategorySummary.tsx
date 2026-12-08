import { useState, type CSSProperties } from 'react';
import { groupAmount, monthNames, moneyInput } from '../lib/money';
import { Dialog } from '../components/Dialog';
import { ChevronRight } from '../components/icons';
import { summarizeCategories, type CategoryLine } from './categories';
import type { Sheet } from './shared';

/** Every entered amount on the sheet, counted once under what it was for. Sections stay as they are. */
export function CategorySummary({ sheet, onChoose, onClose }: { sheet: Sheet; onChoose(): void; onClose(): void }) {
  const summary = summarizeCategories(sheet);
  const [open, setOpen] = useState<string>();
  const month = monthNames[Number(sheet.month.slice(5)) - 1];
  const amount = (minor: bigint) => groupAmount(moneyInput(minor.toString(), sheet.currency_exponent));
  const group = (direction: 'in' | 'out', lines: CategoryLine[], total: string) => {
    const largest = lines.reduce((max, line) => line.minor > max ? line.minor : max, 0n);
    return <section className="category-group" aria-label={`Money ${direction} by category`}>
      <div className="category-group-head"><h3>Money {direction}</h3><p>{lines.length ? groupAmount(moneyInput(total, sheet.currency_exponent)) : 'None yet'}</p></div>
      {lines.length === 0 ? <p className="hint">No amounts entered.</p> : <ul>{lines.map(line => {
        const key = `${direction}-${line.id ?? 'none'}`;
        const share = largest > 0n && line.minor > 0n ? Math.max(1, Number(line.minor * 1000n / largest) / 10) : 0;
        return <li key={key}>
          <button type="button" className="category-line" aria-expanded={open === key} onClick={() => setOpen(open === key ? undefined : key)}>
            <span className="category-line-name"><ChevronRight size={16} />{line.name}</span>
            <span className={`category-bar${line.id == null ? ' is-none' : ''}`} aria-hidden="true"><i style={{ '--share': `${share}%` } as CSSProperties} /></span>
            <span className="category-line-amount">{amount(line.minor)}</span>
          </button>
          {open === key && <dl className="category-parts">{line.parts.map((part, index) => <div key={index}><dt>{part.name}<small>{part.from}</small></dt><dd>{amount(part.minor)}</dd></div>)}</dl>}
        </li>;
      })}</ul>}
    </section>;
  };
  const loose = summary.uncategorised;
  return <Dialog wide title={`${month} by category`} subtitle="Every amount on the sheet, counted once. Sections stay as they are." onClose={onClose}>
    <div className="category-summary">
      {group('out', summary.out, sheet.money_out_minor)}
      {group('in', summary.in, sheet.money_in_minor)}
    </div>
    <div className="dialog-footer"><p className="dialog-footer-note">{loose.count > 0 ? `${loose.count} ${loose.count === 1 ? 'amount' : 'amounts'}, ${amount(loose.minor)} in total, ${loose.count === 1 ? 'has' : 'have'} no category. ` : ''}A card charge counts in the month of its bill, not the day you paid.</p>
      {loose.count > 0 && <button type="button" className="quiet" onClick={onChoose}>Choose categories</button>}
      <button type="button" className="primary" onClick={onClose}>Done</button></div>
  </Dialog>;
}

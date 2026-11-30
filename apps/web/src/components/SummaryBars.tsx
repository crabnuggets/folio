import type { S } from '../lib/api';
import { groupAmount, moneyInput } from '../lib/money';
import { sectionTone } from '../lib/palette';

/** Money in and money out as two stacked bars on one scale, split by section. The striped rest of the money out bar is the remainder. */
export function SummaryBars({ sheet, hasAmounts }: { sheet: S['MonthlySheet']; hasAmounts: boolean }) {
  const moneyIn = BigInt(sheet.money_in_minor);
  const moneyOut = BigInt(sheet.money_out_minor);
  const scale = moneyIn > moneyOut ? moneyIn : moneyOut;
  const amount = (minor: string) => groupAmount(moneyInput(minor, sheet.currency_exponent));
  const entered = sheet.sections.filter(section => section.items.some(item => item.amount_minor != null));
  const bar = (direction: 'in' | 'out') => <div className="bar" aria-hidden="true">{scale > 0n && entered.filter(section => section.direction === direction).map(section => {
    const width = Number(BigInt(section.total_minor) * 10000n / scale) / 100;
    return width > 0 && <i key={section.id} className={`tone-${sectionTone(sheet, section.id)}`} style={{ width: `${width}%` }} />;
  })}</div>;
  const total = (minor: string, direction: 'in' | 'out') => hasAmounts && sheet.sections.some(section => section.direction === direction && section.items.some(item => item.amount_minor != null)) ? amount(minor) : 'None yet';
  return <div className="summary-bars">
    <div className="bars">
      <p className="bar-head"><span>Money in</span><strong>{total(sheet.money_in_minor, 'in')}</strong></p>{bar('in')}
      <p className="bar-head"><span>Money out</span><strong>{total(sheet.money_out_minor, 'out')}</strong></p>{bar('out')}
    </div>
    {entered.length > 0 && <ul className="bar-key" aria-label="Subtotals by section">{entered.map(section => <li key={section.id}><i aria-hidden="true" className={`tone-${sectionTone(sheet, section.id)}`} />{section.name}<strong>{amount(section.total_minor)}</strong></li>)}</ul>}
  </div>;
}

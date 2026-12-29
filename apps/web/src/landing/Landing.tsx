import { useEffect, useRef, useState } from 'react';
import { monthNames } from '../lib/money';
import { Bars, CountUp, Head, Leaves, Proposals, SectionCard, SignInLink, vars, YearChart } from './parts';
import { blankNote, sheetFor, thisMonth, totals, withAmount } from './sample';
import './landing.css';

/** What a signed-out visitor sees at the root: what Folio is and how it works, on a sample sheet they can change. */
export function Landing() {
  const [month, setMonth] = useState(thisMonth);
  const [sheets, setSheets] = useState(() => monthNames.map((_, index) => sheetFor(index)));
  const [blankDemo, setBlankDemo] = useState(() => sheetFor(thisMonth));
  const [yearMonth, setYearMonth] = useState(thisMonth);
  const sections = sheets[month]!;
  const sum = totals(sections);
  const demoSum = totals(blankDemo);
  const strip = useRef<HTMLDivElement>(null);
  // The strip scrolls on a narrow screen; keep the selected month in view.
  useEffect(() => {
    const tab = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (tab && strip.current) strip.current.scrollLeft = tab.offsetLeft - (strip.current.clientWidth - tab.offsetWidth) / 2;
  }, [month]);
  const setAmount = (id: string, cents: number | null) => setSheets(all => all.map((sheet, index) => index === month ? withAmount(sheet, id, cents) : sheet));
  const column = (direction: 'in' | 'out') => <div className="landing-col">
    <p className="lp-sm lp-muted">{direction === 'in' ? 'Money in' : 'Money out'}</p>
    {sections.filter(section => section.direction === direction).map(section => <SectionCard key={section.id} section={section} onAmount={setAmount} />)}
  </div>;
  return <div className="lp" id="top">
    <Head links={[['Monthly sheet', '#landing-sheet'], ['Card bills', '#landing-bills'], ['Claude', '#landing-claude'], ['Year view', '#landing-year']]} />
    <main>
      <section className="landing-hero">
        <h1>
          <span className="lp-rise">One</span> <Leaves className="landing-token" /> {'sheet for each month.'.split(' ').map((word, index) =>
            <span key={word}><span className="lp-rise" style={vars({ '--i': index + 1 })}>{word}</span> </span>)}
        </h1>
        <p className="lp-rise" style={vars({ '--i': 6 })}>Enter what comes in and what goes out. Folio adds it up and shows what remains.</p>
        <div className="lp-rise" style={vars({ '--i': 7 })}><SignInLink /></div>
        <div className="landing-stage" id="landing-sheet">
          <div className="landing-months" role="group" aria-label="Month" ref={strip}>{monthNames.map((name, index) =>
            <button type="button" key={name} aria-pressed={index === month} aria-label={`${name} 2026`} onClick={() => setMonth(index)}>{index === month ? name : name.slice(0, 3)}</button>)}</div>
          <div className="landing-sheet">
            <div className="landing-summary">
              <div className="landing-remainder">
                <p className="lp-sm lp-muted">Remainder for {monthNames[month]}</p>
                <strong className="landing-figure"><CountUp cents={sum.remainder} /></strong>
                <p className="lp-sm lp-muted">{blankNote(sum.blanks)} These are sample figures. Change any amount and the remainder follows.</p>
              </div>
              <Bars sections={sections} />
            </div>
            <div className="landing-cols">{column('in')}{column('out')}</div>
          </div>
        </div>
      </section>

      <section className="landing-band">
        <div className="landing-split">
          <div className="landing-copy lp-reveal">
            <h2>Know what you have not entered yet.</h2>
            <p>Items you mark as monthly come back on every new sheet with a blank amount. A blank means unknown, not zero, and Folio counts how many are left.</p>
            <p>Give an item a usual amount and one tap fills it in when the bill matches.</p>
          </div>
          <div className="landing-demo lp-reveal">
            <div>
              <p className="lp-sm lp-muted">Remainder for December</p>
              <strong className="lp-figure"><CountUp cents={demoSum.remainder} /></strong>
              <p className="lp-sm lp-muted">{blankNote(demoSum.blanks)}</p>
            </div>
            <SectionCard section={blankDemo[2]!} onAmount={(id, cents) => setBlankDemo(withAmount(blankDemo, id, cents))} />
          </div>
        </div>
      </section>

      <section className="landing-band is-sky tone-1" id="landing-bills">
        <div className="landing-split is-flipped">
          <div className="landing-copy lp-reveal">
            <h2>See what a card bill was made of.</h2>
            <p>A card bill is one amount for the month. Add explanations for the charges that matter and Folio shows the share each one took.</p>
            <p>Explanations never change a total, so they can stop wherever you like. When an amount is well off its recent average, the row says so.</p>
          </div>
          <div className="lp-reveal"><SectionCard section={sheetFor(thisMonth)[1]!} open="cashback" /></div>
        </div>
      </section>

      <section className="landing-band is-centred" id="landing-claude">
        <div className="landing-copy lp-reveal">
          <h2>Let Claude read the statement. You approve every amount.</h2>
          <p>Add Folio to Claude as a connector, then hand it a statement or a screenshot. Claude proposes one amount per item, and nothing counts until you accept it.</p>
        </div>
        <div className="landing-proposals lp-reveal"><Proposals /></div>
      </section>

      <section className="landing-band is-white" id="landing-year">
        <div className="landing-year">
          <div className="landing-year-head lp-reveal">
            <h2>Look back over twelve months on one page.</h2>
            <p>The year view lines up money in and money out for every month and marks what is still blank. Pick a month to read its figures.</p>
          </div>
          <div className="lp-reveal"><YearChart active={yearMonth} onPick={setYearMonth} /></div>
        </div>
      </section>
    </main>

    <footer className="landing-end">
      <h2>Start with this month.</h2>
      <p>Folio runs in your browser and installs to your phone's home screen.</p>
      <SignInLink light />
      <p className="lp-sm landing-fine">The remainder is the money in you entered minus the money out you entered. It is not a bank balance.</p>
    </footer>
  </div>;
}

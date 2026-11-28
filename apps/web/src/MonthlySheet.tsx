import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiClient, ApiError, errorMessage, isUncertain, type Command, type S } from './lib/api';
import { formatMoney, formatMonth, groupAmount, monthNames, moneyInput, parseMoney } from './lib/money';
import { Alert, Brand, Check, ChevronDown, ChevronLeft, ChevronRight, Close, More, Plus, Redo, Undo } from './components/Brand';
import { Dialog } from './components/Dialog';
import { ThemeToggle } from './components/ThemeToggle';
import { Form, text } from './components/Form';
import { MonthlyDraftReview } from './MonthlyDraftReview';

type Sheet = S['MonthlySheet'];
type Item = S['MonthlyItem'];
type Section = S['MonthlySection'];
type Job = { key: string; build(sheet: Sheet): Command<Sheet>; command?: Command<Sheet>; status: 'queued' | 'saving' | 'failed' | 'saved'; savedAt?: number; error?: unknown; uncertain?: boolean; done?(sheet: Sheet): void; resolve?(ok: boolean): void };
type Perform = (key: string, build: Job['build'], done?: Job['done']) => Promise<boolean>;
type Toast = { text: string; undo?: string; sticky?: boolean };
const normalize = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
const findItem = (sheet: Sheet, id: string) => sheet.sections.flatMap(section => section.items).find(item => item.id === id)!;
const updateInput = (item: Item): S['MonthlyItemUpdate'] => ({ section_id: item.section_id, name: item.name, amount_minor: item.amount_minor, note: item.note, repeat_monthly: item.repeat_monthly, usual_amount_minor: item.usual_amount_minor });
function amount(value: string, exponent: number) {
  const result = parseMoney(value, exponent);
  if (BigInt(result) < 0n) throw new Error('Enter zero or a positive amount.');
  return result;
}
function validateExplanations(parent: string | null, explanations: S['MonthlyExplanation'][]) {
  if (!explanations.length) return;
  if (parent == null) throw new Error('Enter the parent amount before adding explanations.');
  // Negative explanations are credits, so only the net total is limited by the parent.
  let remaining = BigInt(parent);
  for (const explanation of explanations) {
    if (BigInt(explanation.amount_minor) === 0n) throw new Error('Enter an amount other than zero for each explanation.');
    remaining -= BigInt(explanation.amount_minor);
  }
  if (remaining < 0n) throw new Error('Explanations cannot exceed the parent amount. Reduce or remove explanations first.');
}
function currentMonth() {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find(p => p.type === 'year')!.value}-${parts.find(p => p.type === 'month')!.value}`;
}
export function MonthlySheet({ api, signedIn, onDirty, onLogout }: { api: ApiClient; signedIn: boolean; onDirty(value: boolean): void; onLogout(): void }) {
  const [redoToken, setRedoToken] = useState<string>();
  const [month, setMonth] = useState(currentMonth);
  const [sheet, setSheet] = useState<Sheet>();
  const sheetRef = useRef<Sheet>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<unknown>();
  const loadRequest = useRef(0);
  const openCommand = useRef<Command<Sheet>>(undefined);
  const loadedMonth = useRef('');
  const [online, setOnline] = useState(navigator.onLine);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const queue = useRef<Job[]>([]);
  const running = useRef(false);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const dirtyRef = useRef(new Set<string>());
  // Keep dirty rows mounted in their original section until saved or discarded.
  const retainedRows = useRef(new Map<string, Item>());
  const [addSection, setAddSection] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [managing, setManaging] = useState(false);
  const [sectionFormKey, setSectionFormKey] = useState(0);
  const [summaryElement, setSummaryElement] = useState<HTMLElement | null>(null);
  const [summaryVisible, setSummaryVisible] = useState(true);
  const [draftDirty, setDraftDirty] = useState(false);
  const blocked = dirty.size > 0 || queue.current.length > 0 || draftDirty;
  const accept = (value: Sheet) => { sheetRef.current = value; setSheet(value); };
  const markDirty = (key: string, value: boolean) => {
    if (value) dirtyRef.current.add(key); else dirtyRef.current.delete(key);
    const id = key.replace(/-details$/, '');
    if (value && !retainedRows.current.has(id) && sheetRef.current) {
      const item = findItem(sheetRef.current, id);
      if (item) retainedRows.current.set(id, item);
    }
    if (!dirtyRef.current.has(id) && !dirtyRef.current.has(`${id}-details`)) retainedRows.current.delete(id);
    setDirty(new Set(dirtyRef.current));
    if (value) setJobs(previous => {
      const jobKey = key.replace(/-details$/, '');
      if (previous[jobKey]?.status !== 'saved') return previous;
      const next = { ...previous }; delete next[jobKey]; return next;
    });
  };
  const publish = (job: Job) => setJobs(previous => ({ ...previous, [job.key]: { ...job } }));
  const drain = async () => {
    if (running.current || !queue.current.length || !sheetRef.current) return;
    const job = queue.current[0];
    if (job.status === 'failed') return;
    running.current = true; job.status = 'saving'; publish(job);
    try {
      job.command ??= job.build(sheetRef.current);
      const result = await job.command.run();
      setRedoToken(job.key === 'undo' ? result.undo_token ?? undefined : undefined);
      accept(result); job.status = 'saved'; job.savedAt = Date.now(); job.error = undefined; publish(job);
      queue.current.shift(); job.done?.(result); job.resolve?.(true);
    } catch (error) {
      job.status = 'failed'; job.error = error;
      // Idempotency replay precedes version checking: an exact retry's 412
      // proves this command did not commit. Authentication loss proves nothing.
      job.uncertain = error instanceof ApiError && error.status === 412 ? false : job.uncertain || isUncertain(error);
      publish(job); job.resolve?.(false);
    } finally { running.current = false; if (queue.current[0]?.status === 'queued') void drain(); }
  };
  const perform: Perform = (key, build, done) => {
    if ((key === 'undo' || key === 'redo') && (dirtyRef.current.size > 0 || queue.current.length > 0)) return Promise.resolve(false);
    if (queue.current.some(job => job.key === key)) return Promise.resolve(false);
    return new Promise(resolve => {
      const job: Job = { key, build, done, resolve, status: 'queued' };
      queue.current.push(job); publish(job); void drain();
    });
  };
  const load = async (open = false) => {
    const request = ++loadRequest.current;
    setLoading(true); setLoadError(undefined);
    try {
      let result: Sheet;
      const settings = await api.get<'Settings'>('/settings');
      if (request !== loadRequest.current) return false;
      if (open && settings.currency === 'SGD') {
        openCommand.current ??= api.command<'MonthlySheet'>(`/monthly-sheets/${month}/open`, {});
        result = await openCommand.current.run();
      } else result = await api.get<'MonthlySheet'>(`/monthly-sheets/${month}`);
      if (request !== loadRequest.current) return false;
      setRedoToken(undefined); accept(result); loadedMonth.current = month; return true;
    } catch (error) { if (request === loadRequest.current) setLoadError(error); return false; }
    finally { if (request === loadRequest.current) setLoading(false); }
  };
  useEffect(() => {
    loadRequest.current++;
    openCommand.current = undefined; setSheet(undefined); sheetRef.current = undefined; setJobs({});
    return () => { loadRequest.current++; };
  }, [month]);
  useEffect(() => { if (signedIn && loadedMonth.current !== month) void load(true); }, [month, signedIn]);
  useEffect(() => { onDirty(blocked); }, [blocked]);
  useEffect(() => {
    if (!summaryElement || typeof IntersectionObserver === 'undefined') { setSummaryVisible(true); return; }
    // Hand over to the compact remainder as soon as the large number starts to pass under the top bar.
    const observer = new IntersectionObserver(([entry]) => setSummaryVisible(entry.intersectionRatio >= 0.99), { rootMargin: '-72px 0px 0px', threshold: [0, 0.99] });
    observer.observe(summaryElement);
    return () => observer.disconnect();
  }, [summaryElement]);
  useEffect(() => {
    if (!toast || toast.sticky) return;
    const timer = setTimeout(() => setToast(null), toast.undo ? 10000 : 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  const retry = (job: Job) => { const retained = queue.current.find(value => value.key === job.key); if (retained) { retained.status = 'queued'; void drain(); } };
  const compare = async (job: Job) => {
    // A rejected precondition has no write to recover. Fetch before releasing it.
    if (!await load()) return;
    const released = queue.current.filter(value => {
      const retained = retainedRows.current.get(value.key);
      const current = findItem(sheetRef.current!, value.key);
      return value.key === job.key || retained && (!current || current.section_id !== retained.section_id);
    });
    queue.current = queue.current.filter(value => !released.includes(value));
    released.forEach(value => value.resolve?.(false));
    setJobs(previous => { const next = { ...previous }; released.forEach(value => { delete next[value.key]; }); return next; });
    setToast({ text: dirtyRef.current.size ? 'Latest saved values loaded. Choose which to keep in each changed row.' : 'Latest saved values loaded.' }); void drain();
  };
  const feedback = (key: string, detail?: React.ReactNode) => {
    const job = jobs[key];
    if (!job) return null;
    // A remounted row or a failure elsewhere must not replay an old confirmation.
    if (job.status === 'saved' && (Date.now() - (job.savedAt ?? 0) > 2500 || Object.values(jobs).some(other => other.status === 'failed'))) return null;
    return <div className={`row-status ${job.error ? 'error' : job.status}`} role={job.error ? 'alert' : 'status'}>
      {job.status === 'saving' ? 'Saving…' : job.status === 'queued' ? 'Waiting…' : job.status === 'saved' ? 'Saved' : job.uncertain ? errorMessage(job.error) : `Not saved. ${errorMessage(job.error)}`}
      {job.status === 'failed' && detail && <> {detail}</>}
      {job.status === 'failed' && job.uncertain && ' Later changes wait until this one saves.'}
      {job.status === 'failed' && <div className="actions">
        {!job.uncertain && job.error instanceof ApiError && [400, 409, 412, 422].includes(job.error.status) ? <button className="primary" onClick={() => void compare(job)}>Compare latest</button> : <button className="primary" onClick={() => retry(job)} disabled={!online}>Try again</button>}</div>}
    </div>;
  };
  const locked = (key: string) => Boolean(jobs[key] && jobs[key].status !== 'saved');
  const money = (value: string) => formatMoney(value, sheet!.currency, sheet!.currency_exponent);
  const focusItem = (id: string) => { requestAnimationFrame(() => document.getElementById(`amount-${id}`)?.focus()); };
  const available = online && !loading && !loadError && sheet?.currency === 'SGD';
  const itemsIn = (section: Section) => {
    const items = section.items.filter(item => !retainedRows.current.has(item.id) || retainedRows.current.get(item.id)!.section_id === section.id);
    for (const retained of retainedRows.current.values()) {
      if (retained.section_id === section.id && !items.some(item => item.id === retained.id)) items.push(findItem(sheet!, retained.id) ?? retained);
    }
    return items;
  };
  const history = (action: 'undo' | 'redo') => { setToast(null); return perform(action, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${month}/undo`, { undo_token: latest.undo_token }, { version: latest.version })); };
  const changeMonth = (value: string) => { setMonth(value); setAddSection(null); setToast(null); };
  const hasEntries = Boolean(sheet && (sheet.sections.some(section => section.items.length > 0) || sheet.remainder_minor !== '0'));
  // The hero shows a figure only once some amount is entered; blank recurring rows alone are not a remainder.
  const hasAmounts = Boolean(sheet && (sheet.sections.some(section => section.items.some(item => item.amount_minor != null)) || sheet.remainder_minor !== '0'));
  const firstIn = sheet?.sections.find(section => section.direction === 'in');
  const canUseUsual = Boolean(sheet?.sections.some(section => section.items.some(item => item.repeat_monthly && item.amount_minor == null && item.usual_amount_minor != null)));
  const failed = Object.values(jobs).some(job => job.status === 'failed');
  const pending = queue.current.length > 0;
  const status = !online ? 'Waiting for connection' : loading ? 'Loading…' : loadError != null ? 'Not loaded' : failed ? 'Not saved' : pending ? 'Saving…' : dirty.size ? 'Unsaved changes' : available ? 'All changes saved' : 'Unavailable';
  return <div className="sheet-shell"><a className="skip-link" href="#main">Skip to content</a>
    <header className={`topbar ${!summaryVisible && sheet || status !== 'All changes saved' ? 'has-strip' : ''}`}><div className="topbar-inner">
      <div className="topbar-lead"><Brand />{!summaryVisible && sheet && <span className="topbar-remainder">{hasAmounts ? <>Remainder <strong className={sheet.remainder_minor.startsWith('-') ? 'money critical' : 'money'}>{money(sheet.remainder_minor)}</strong></> : 'No amounts yet'}{sheet.missing_count > 0 && <span className="attention topbar-blank">{sheet.missing_count} blank</span>}</span>}</div>
      <MonthPicker month={month} current={currentMonth()} disabled={blocked || loading || !online} reason={blocked ? 'Save or discard your changes to switch months' : !online ? 'Reconnect to switch months' : undefined} onChange={changeMonth} />
      <div className="topbar-tools">
        {failed ? <button className="save-status is-failed" onClick={() => document.querySelector('.row-status.error')?.scrollIntoView?.({ block: 'center' })}><Alert />{status}</button> : <span className={`save-status ${status === 'All changes saved' ? '' : 'is-pending'} ${status === 'All changes saved' && !hasEntries || !sheet && loading ? 'is-idle' : ''}`} role="status">{status === 'All changes saved' && <Check />}{status}</span>}
        <div className="history-tools">{(['undo', 'redo'] as const).map(action => <button key={action} className="icon-button" aria-label={action === 'undo' ? 'Undo' : 'Redo'} title={action === 'undo' ? 'Undo' : 'Redo'} disabled={blocked || !available || !sheet?.undo_token || (action === 'redo' ? redoToken !== sheet.undo_token : redoToken === sheet.undo_token)} onClick={() => void history(action)}>{action === 'undo' ? <Undo /> : <Redo />}</button>)}</div>
        <AppMenu signOutDisabled={blocked || loading} sectionsDisabled={!sheet} onSections={() => setManaging(true)} onLogout={onLogout} onExport={async () => {
          try {
            const result = await api.get<'Export'>('/exports');
            const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
            const link = document.createElement('a'); link.href = url; link.download = `folio-export-${new Date().toISOString().slice(0, 10)}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
            setToast({ text: 'Monthly sheets and draft history exported.' });
          } catch (error) { setToast({ text: `Export failed. ${errorMessage(error)}`, sticky: true }); }
        }} />
      </div>
    </div></header>
    <main id="main" className="sheet-main" tabIndex={-1}>
      <div className={`page-status ${loading && online ? 'is-loading' : ''}`} role="status">{!online ? "You're offline. Amounts you type stay here until you reconnect and save them. Closing this tab loses them." : loading && !sheet ? 'Loading your sheet. The server may take a moment to wake up.' : ''}</div>
      {jobs.undo?.status !== 'saved' && feedback('undo')}{jobs.redo?.status !== 'saved' && feedback('redo')}
      {loadError != null && <div className={`notice error ${sheet ? '' : 'load-failed'}`} role="alert"><span>{loadError instanceof ApiError && loadError.status < 500 ? errorMessage(loadError) : `Couldn't load ${formatMonth(month)}. Check your connection and try again.`}{sheet ? ' The amounts shown may be out of date.' : ''}</span><button onClick={() => void load(loadedMonth.current !== month)}>Retry loading</button></div>}
      {!sheet && loading && <SheetSkeleton />}
      {sheet && <>
        {sheet.currency !== "SGD" && <p className="notice">Historical {sheet.currency} amounts are read-only and preserved in export. No currency conversion has been applied.</p>}
        <section className={`remainder ${hasAmounts ? '' : 'is-empty'}`} aria-label="Monthly summary">
          <div><h1>Monthly remainder</h1><output ref={setSummaryElement} className={`hero-amount ${sheet.remainder_minor.startsWith('-') ? 'is-negative' : ''} ${hasAmounts ? '' : 'is-empty'}`}>{hasAmounts ? <Money text={money(sheet.remainder_minor)} /> : 'No amounts yet'}</output>
            <p className="summary-note">{hasAmounts ? 'Money in minus money out. Not a bank balance.' : hasEntries ? (canUseUsual ? "Enter amounts below, or use a section's usual amounts." : "Enter this month's amounts to see what remains.") : 'Start with Income: add what comes in, then what goes out.'}</p>
            {!hasEntries && firstIn && <button className="primary hero-start" disabled={!available || failed || addSection !== null && dirty.has('add')} onClick={() => setAddSection(firstIn.id)}><Plus />Add {firstIn.name.toLowerCase()}</button>}
          </div>
          {hasAmounts && <div className="summary-flow">
            <dl className="totals"><div><dt>Money in</dt><dd>{groupAmount(moneyInput(sheet.money_in_minor, sheet.currency_exponent))}</dd></div><div><dt>Money out</dt><dd>{groupAmount(moneyInput(sheet.money_out_minor, sheet.currency_exponent))}</dd></div></dl>
            <FlowMeter moneyIn={sheet.money_in_minor} moneyOut={sheet.money_out_minor} />
          </div>}
            {sheet.missing_count > 0 && <p className="coverage"><span>{hasAmounts ? `Totals leave out ${sheet.missing_count} blank ${sheet.missing_count === 1 ? 'item' : 'items'}` : `${sheet.missing_count} ${sheet.missing_count === 1 ? 'item' : 'items'} still blank`}</span>
              <button className="accent-button" onClick={() => document.querySelector<HTMLInputElement>('.amount-field:placeholder-shown:not(:disabled)')?.focus()}>Go to first blank</button></p>}
        </section>

        <MonthlyDraftReview key={month} api={api} sheet={sheet} signedIn={signedIn} disabled={blocked || !available} onDirty={setDraftDirty} feedback={id => feedback(`draft-${id}`)} onAccept={(draft, done) => perform(`draft-${draft.id}`, latest => api.command<'MonthlySheet'>(`/monthly-drafts/${draft.id}/accept`, { sheet_version: latest.version }, { version: draft.version }), result => { done(); setToast({ text: 'Proposal accepted.', undo: result.undo_token ? 'Undo' : undefined }); })} />
        <div className="sheet-columns">{(['in', 'out'] as const).map(direction => <div className="sheet-column" key={direction}><h2>Money {direction}</h2>
          {sheet.sections.filter(section => section.direction === direction).map(section => <section className="sheet-section" key={section.id} aria-label={section.name}>
            <div className="section-heading"><div><h3>{section.name}</h3>{(section.amount_label === 'Bill amount' || section.missing_count > 0) && <span className="section-meta">{section.amount_label === 'Bill amount' && <span>Bill amounts</span>}{section.missing_count > 0 && <span className="attention">{section.missing_count} blank</span>}</span>}</div>{section.items.length > 0 && <output aria-label={`${section.name} subtotal`}>{section.items.every(item => item.amount_minor == null) ? <span className="subtotal-none">No amounts</span> : groupAmount(moneyInput(section.total_minor, sheet.currency_exponent))}</output>}</div>
            {itemsIn(section).map(item => <ItemRow key={`${month}-${item.id}`} item={item} section={section} sheet={sheet} api={api} available={Boolean(available)} locked={locked(item.id) || locked(`${item.id}-restore`)} failed={jobs[item.id]?.status === 'failed'} feedback={detail => <>{feedback(item.id, detail)}{feedback(`${item.id}-restore`)}</>} perform={perform} markDirty={markDirty} notify={setToast} />)}
            {!itemsIn(section).length && hasEntries && <p className="empty">Nothing here this month.</p>}
            <div className="section-actions">{addSection !== section.id && <button id={`add-${section.id}`} className="accent-button" disabled={!available || failed || addSection !== null && dirty.has('add')} onClick={() => setAddSection(section.id)}><Plus />Add item<span className="sr-only"> to {section.name}</span></button>}
              {section.items.some(item => item.repeat_monthly && item.amount_minor == null && item.usual_amount_minor != null) && <button className="accent-button usual-button" disabled={blocked || !available} onClick={() => void perform(`usual-${section.id}`, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${month}/usual-amounts`, { section_id: section.id }, { version: latest.version }))}>Use usual amounts</button>}</div>
            {feedback(`usual-${section.id}`)}
            {addSection === section.id && <AddItem section={section} sheet={sheet} api={api} signedIn={signedIn} perform={perform} locked={locked('add')} feedback={feedback('add')} focusItem={focusItem} onDirty={value => markDirty('add', value)} close={() => { setAddSection(null); markDirty('add', false); requestAnimationFrame(() => document.getElementById(`add-${section.id}`)?.focus()); }} />}
          </section>)}
        </div>)}</div>
        <footer className="fine-print">All amounts in {sheet.currency}.</footer>
        {managing && <Dialog title="Manage sections" onClose={() => setManaging(false)}><div className="settings-group"><h3>Rename sections</h3>
          {(['in', 'out'] as const).map(direction => <div className="section-side-list" key={direction}><h4>Money {direction}</h4>{sheet.sections.filter(section => section.direction === direction).map(section => <SectionRename key={section.id} section={section} disabled={blocked || !available} perform={perform} api={api} month={month} feedback={feedback(`section-${section.id}`)} />)}</div>)}</div>
          <div className="settings-group"><h3>Add a section</h3>
          <Form key={sectionFormKey} submit="Add section" disabled={blocked || !available} fields={[{ name: 'name', label: 'Section name', required: true }, { name: 'direction', label: 'Money in or money out', type: 'select', required: true, options: [{ value: 'in', label: 'Money in' }, { value: 'out', label: 'Money out' }] }]} onSubmit={async values => {
            if (await perform('section-add', latest => api.command<'MonthlySheet'>(`/monthly-sheets/${month}/sections`, { name: text(values, 'name'), direction: text(values, 'direction') }, { version: latest.version }))) setSectionFormKey(key => key + 1);
          }} />{feedback('section-add')}</div>
          <div className="dialog-footer"><button onClick={() => setManaging(false)}>Done</button></div>
        </Dialog>}
      </>}
    </main>
    <div className="bottom-stack" hidden={!toast}>
      {toast && <div className="toast" role="status"><span className="toast-text">{toast.text}</span>
        {toast.undo && <button className="toast-action" disabled={blocked || !available} onClick={() => void history('undo')}>{toast.undo}</button>}
        <button className="toast-close" aria-label="Dismiss message" onClick={() => setToast(null)}><Close /></button></div>}
    </div>
  </div>;
}

function Money({ text }: { text: string }) {
  const index = text.indexOf(' ');
  return <><span className="currency-code">{text.slice(0, index).replace('−', '')}</span> {text.startsWith('−') ? '−' : ''}{text.slice(index + 1)}</>;
}

function FlowMeter({ moneyIn, moneyOut }: { moneyIn: string; moneyOut: string }) {
  const incoming = BigInt(moneyIn); const outgoing = BigInt(moneyOut);
  if (outgoing <= 0n) return null;
  const over = outgoing > incoming;
  const percent = over ? 100 : Number(outgoing * 100n / incoming);
  const caption = over ? 'Money out is more than money in' : `${percent}% of money in is going out`;
  return <div><div className={`meter ${over ? 'is-over' : ''}`} role="img" aria-label={caption} title={caption}><span style={{ width: `${percent}%` }} /></div><p className="summary-note meter-caption">{caption}</p></div>;
}

function SheetSkeleton() {
  return <div aria-hidden="true"><div className="remainder skeleton-hero"><div><span className="skeleton" style={{ width: 120, height: 14 }} /><span className="skeleton" style={{ width: 240, height: 44, marginTop: 12 }} /><span className="skeleton" style={{ width: 280, height: 14, marginTop: 12 }} /></div><div className="summary-flow"><span className="skeleton" style={{ height: 44 }} /><span className="skeleton" style={{ height: 6 }} /></div></div>
    <div className="sheet-columns">{[[3, 4], [6, 4, 3]].map((cards, column) => <div key={column}><span className="skeleton skeleton-label" />{cards.map((lines, card) => <div className="skeleton-card" key={card}>{Array.from({ length: lines }, (_, line) => <span className="skeleton" key={line} />)}</div>)}</div>)}</div></div>;
}

function AppMenu({ signOutDisabled, sectionsDisabled, onSections, onExport, onLogout }: { signOutDisabled: boolean; sectionsDisabled: boolean; onSections(): void; onExport(): void; onLogout(): void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  useEffect(() => { if (open) root.current?.querySelector<HTMLButtonElement>('.app-menu-list button:not(:disabled)')?.focus(); }, [open]);
  const choose = (action: () => void) => () => { setOpen(false); trigger.current?.focus(); action(); };
  return <div className="app-menu" ref={root} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => { if (event.key === 'Escape' && open) { setOpen(false); trigger.current?.focus(); } }}>
    <button ref={trigger} className="icon-button" aria-label="Menu" title="Menu" aria-expanded={open} onClick={() => setOpen(!open)}><More /></button>
    {open && <div className="popover app-menu-list"><ThemeToggle showLabel /><hr /><button disabled={sectionsDisabled} onClick={choose(onSections)}>Manage sections</button><button title="Downloads a JSON file of your monthly sheets and proposals" onClick={choose(onExport)}>Export data</button><hr /><button disabled={signOutDisabled} title={signOutDisabled ? 'Save or discard your changes to sign out' : undefined} onClick={choose(onLogout)}>Sign out</button></div>}
  </div>;
}

function SectionRename({ section, disabled, perform, api, month, feedback }: { section: Section; disabled: boolean; perform: Perform; api: ApiClient; month: string; feedback: React.ReactNode }) {
  const [name, setName] = useState(section.name);
  return <div><form className="section-rename" onSubmit={event => { event.preventDefault(); void perform(`section-${section.id}`, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${month}/sections/${section.id}`, { name }, { method: 'PUT', version: latest.version })); }}>
    <div className="field"><label className="sr-only" htmlFor={`section-${section.id}`}>{section.name}</label><input id={`section-${section.id}`} value={name} onChange={event => setName(event.target.value)} required disabled={disabled} /></div>{name !== section.name && <button disabled={disabled}>Rename</button>}
  </form>{feedback}</div>;
}

function ItemRow({ item, section, sheet, api, available, locked, failed, feedback, perform, markDirty, notify }: {
  item: Item; section: Section; sheet: Sheet; api: ApiClient; available: boolean; locked: boolean; failed: boolean; feedback(detail?: React.ReactNode): React.ReactNode; perform: Perform; markDirty(key: string, value: boolean): void; notify(toast: Toast): void;
}) {
  const [value, setValue] = useState(moneyInput(item.amount_minor, sheet.currency_exponent));
  const edited = useRef(false);
  const editedFrom = useRef(item.amount_minor);
  const detailsDirty = useRef(false);
  const openedByTouch = useRef(false);
  const [error, setError] = useState('');
  const [details, setDetails] = useState(false);
  const [focused, setFocused] = useState(false);
  const amountInput = useRef<HTMLInputElement>(null);
  // Swapping grouped display for the raw value drops the selection; typing must replace, not append.
  useLayoutEffect(() => { if (focused) amountInput.current?.select(); }, [focused]);
  const current = findItem(sheet, item.id);
  const placementChanged = !current || current.section_id !== section.id;
  const saveEdit = (build: Job['build'], done: Job['done']) => {
    if (!current) {
      // Restore only after explicit reapply, then merge the draft into the
      // restored server row so concurrent saved notes remain intact.
      void perform(`${item.id}-restore`, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}/restore`, {}, { version: latest.version }), () => { void perform(item.id, build, done); });
    } else void perform(item.id, build, done);
  };
  useEffect(() => { if (!edited.current) setValue(moneyInput(item.amount_minor, sheet.currency_exponent)); }, [item.amount_minor, sheet.currency_exponent]);
  const clean = (result: Sheet) => {
    edited.current = false; markDirty(item.id, false); setError('');
    const saved = findItem(result, item.id);
    if (saved) setValue(moneyInput(saved.amount_minor, sheet.currency_exponent));
  };
  const save = (explicit = false) => {
    if (!edited.current || locked || !available || placementChanged && !explicit) return;
    let minor: string | null;
    try {
      minor = value.trim() === '' ? null : amount(value, sheet.currency_exponent);
      validateExplanations(minor, item.explanations ?? []);
    }
    catch (error) { setError(errorMessage(error)); return; }
    saveEdit(latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}`, { ...updateInput(findItem(latest, item.id)), amount_minor: minor }, { method: 'PUT', version: latest.version }), clean);
  };
  const saved = !current || item.amount_minor == null ? 'Not entered' : formatMoney(item.amount_minor, sheet.currency, sheet.currency_exponent);
  const reviewEdit = edited.current && !locked && (placementChanged || item.amount_minor !== editedFrom.current);
  const entered = (() => { try { return groupAmount(moneyInput(amount(value, sheet.currency_exponent), sheet.currency_exponent)); } catch { return value.trim(); } })();
  const discard = () => { edited.current = false; markDirty(item.id, false); setValue(moneyInput(item.amount_minor, sheet.currency_exponent)); setError(''); requestAnimationFrame(() => document.getElementById(`item-${item.id}`)?.focus()); };
  const closeDetails = () => { detailsDirty.current = false; setDetails(false); requestAnimationFrame(() => { if (document.activeElement === document.body) document.getElementById(`item-${item.id}`)?.focus(); }); };
  return <div className={`sheet-row ${details ? 'is-open' : ''}`} data-item={item.id}>
    <div className="item-cell"><button id={`item-${item.id}`} className="item-name" aria-expanded={details} title={details ? undefined : 'Edit details'} onClick={event => { if (!details) { openedByTouch.current = event.detail > 0 && Boolean(window.matchMedia?.('(pointer: coarse)').matches); setDetails(true); } else if (!detailsDirty.current) closeDetails(); }}><ChevronRight /><span className="item-label"><span className="item-text">{item.name}</span>{item.repeat_monthly && <>{' '}<span className="monthly-label">Monthly</span></>}</span></button>
      {item.note && !details && <span className="item-note">{item.note}</span>}</div>
    <div className="amount-cell"><label className="sr-only" htmlFor={`amount-${item.id}`}>{section.amount_label} for {item.name}</label><input id={`amount-${item.id}`} ref={amountInput} className={`amount-field ${failed ? 'is-unconfirmed' : ''} ${reviewEdit ? 'is-review' : ''}`} inputMode="decimal" autoComplete="off" value={focused || edited.current ? value : groupAmount(value)} placeholder={item.usual_amount_minor != null && item.repeat_monthly ? `Usual ${groupAmount(moneyInput(item.usual_amount_minor, sheet.currency_exponent))}` : 'Add amount'} disabled={locked} aria-invalid={Boolean(error) || undefined} aria-describedby={error ? `error-${item.id}` : undefined} onChange={event => {
      if (!edited.current) editedFrom.current = item.amount_minor;
      edited.current = true; markDirty(item.id, true); setValue(event.target.value); setError('');
    }} onFocus={() => setFocused(true)} onBlur={event => { setFocused(false); if (!(event.relatedTarget instanceof HTMLElement && event.relatedTarget.dataset.discardAmount === item.id)) save(); }} onKeyDown={event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        const target = edited.current ? document.querySelector<HTMLElement>(`[data-discard-amount="${item.id}"]`) : document.getElementById(`item-${item.id}`);
        target?.focus(); return;
      }
      // Enter and Shift+Enter move between amounts. Tab keeps page order so names and Add item stay reachable.
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const fields = Array.from(document.querySelectorAll<HTMLInputElement>('.amount-field:not(:disabled)'));
      const next = fields[fields.indexOf(event.currentTarget) + (event.shiftKey ? -1 : 1)];
      if (next) next.focus(); else save(true);
    }} />
      {edited.current && !locked && !reviewEdit && <div className="edit-actions"><button tabIndex={-1} className={error ? undefined : 'confirm'} aria-label="Save amount" title="Save amount (Enter)" onClick={() => save(true)} disabled={!available}><Check /></button><button tabIndex={-1} data-discard-amount={item.id} aria-label="Discard edit" title={`Discard edit. Saved amount: ${saved}`} onClick={discard}><Close /></button></div>}
    </div>
    {error && <div className="row-status error field-error" id={`error-${item.id}`} role="alert">{error}</div>}
    {feedback(edited.current ? `Totals still use ${item.amount_minor == null ? 'a blank amount' : formatMoney(item.amount_minor, sheet.currency, sheet.currency_exponent)}.` : undefined)}
    {reviewEdit && <div className="row-status">{placementChanged ? <>{current ? `Moved to ${sheet.sections.find(section => section.id === current.section_id)?.name} in another tab.` : 'Skipped in another tab.'} Your unsaved edits remain here. Save to reapply or discard them. Latest saved amount: {saved}</> : <>Your entry: {entered || 'blank'}. Latest saved: {saved}.</>}<div className="actions"><button onClick={() => save(true)} disabled={!available}>{!current ? 'Restore and reapply amount' : placementChanged ? 'Save amount' : entered ? `Keep my ${entered}` : 'Keep blank'}</button><button data-discard-amount={item.id} onClick={discard}>{placementChanged ? 'Discard edit' : item.amount_minor == null ? 'Use saved blank' : `Use saved ${groupAmount(moneyInput(item.amount_minor, sheet.currency_exponent))}`}</button></div></div>}
    {placementChanged && !reviewEdit && <p className="row-status">{current ? `Moved to ${sheet.sections.find(section => section.id === current.section_id)?.name} in another tab.` : 'Skipped in another tab.'} Your unsaved edits remain here. Save to reapply or discard them.</p>}
    {!details && Boolean(item.explanations?.length) && <dl className="explanation-list" aria-label={`Explanations for ${item.name}`}>
      {item.explanations!.map((explanation, index) => <div key={index}><dt>{explanation.name}</dt><dd>{groupAmount(moneyInput(explanation.amount_minor, sheet.currency_exponent))}</dd></div>)}
      {item.unexplained_minor != null && <div className="unexplained"><dt>Unexplained</dt><dd>{groupAmount(moneyInput(item.unexplained_minor, sheet.currency_exponent))}</dd></div>}
    </dl>}
    {details && <ItemDetails item={item} sheet={sheet} api={api} perform={perform} saveEdit={saveEdit} disabled={locked || !available || edited.current} blockedByAmount={edited.current} focusName={!openedByTouch.current} markDirty={(key, value) => { detailsDirty.current = value; markDirty(key, value); }} onClose={closeDetails} clean={clean} notify={notify} />}
  </div>;
}
function ItemDetails({ item, sheet, api, perform, saveEdit, disabled, blockedByAmount, focusName, markDirty, onClose, clean, notify }: {
  item: Item; sheet: Sheet; api: ApiClient; perform: Perform; saveEdit(build: Job['build'], done: Job['done']): void; disabled: boolean; blockedByAmount: boolean; focusName: boolean; markDirty(key: string, value: boolean): void; onClose(): void; clean(sheet: Sheet): void; notify(toast: Toast): void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { panel.current?.closest('.sheet-row')?.scrollIntoView?.({ block: 'nearest' }); }, []);
  const [name, setName] = useState(item.name);
  const [note, setNote] = useState(item.note);
  const [repeat, setRepeat] = useState(item.repeat_monthly);
  const [usual, setUsual] = useState(moneyInput(item.usual_amount_minor, sheet.currency_exponent));
  const [explanations, setExplanations] = useState(() => (item.explanations ?? []).map((entry, key) => ({ key, name: entry.name, value: moneyInput(entry.amount_minor, sheet.currency_exponent) })));
  const nextExplanationKey = useRef(explanations.length);
  const [error, setError] = useState('');
  const dirtyKey = `${item.id}-details`;
  const changedFields = useRef(new Set<keyof S['MonthlyItemUpdate']>());
  const changed = (field: keyof S['MonthlyItemUpdate']) => { changedFields.current.add(field); markDirty(dirtyKey, true); };
  const done = (result: Sheet) => { clean(result); markDirty(dirtyKey, false); onClose(); };
  const inputId = useId();
  const cancel = () => { markDirty(dirtyKey, false); onClose(); };
  return <div className="item-details" ref={panel} onKeyDown={event => { if (event.key === 'Escape' && !changedFields.current.size && !disabled) { event.preventDefault(); cancel(); } }}><form onSubmit={event => {
    event.preventDefault(); setError('');
    try {
      const usualMinor = repeat && usual.trim() ? amount(usual, sheet.currency_exponent) : null;
      const entries = explanations.map(entry => ({ name: entry.name, amount_minor: parseMoney(entry.value, sheet.currency_exponent) }));
      if (changedFields.current.has('explanations')) validateExplanations(item.amount_minor, entries);
      const edits = { name, note, repeat_monthly: repeat, usual_amount_minor: usualMinor, explanations: entries };
      saveEdit(latest => {
        const input = updateInput(findItem(latest, item.id));
        for (const field of Object.keys(edits) as (keyof typeof edits)[]) if (changedFields.current.has(field)) Object.assign(input, { [field]: edits[field] });
        return api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}`, input, { method: 'PUT', version: latest.version });
      }, done);
    } catch (error) { setError(errorMessage(error)); }
  }}><fieldset disabled={disabled}>
    {blockedByAmount && <p className="quiet switch-hint">Save or discard the amount edit to change these details.</p>}
    <div className="field"><label htmlFor={`${inputId}-name`}>Name</label><input id={`${inputId}-name`} autoFocus={focusName} value={name} required onChange={event => { setName(event.target.value); changed('name'); }} /></div>
    <div className="field"><label htmlFor={`${inputId}-note`}>Notes</label><textarea id={`${inputId}-note`} rows={1} value={note} onChange={event => { setNote(event.target.value); changed('note'); }} /></div>
    <div className="check-field"><input id={`${inputId}-repeat`} type="checkbox" role="switch" checked={repeat} onChange={event => { setRepeat(event.target.checked); changed('repeat_monthly'); changed('usual_amount_minor'); }} /><label htmlFor={`${inputId}-repeat`}>Repeat monthly</label></div>
    {!repeat && item.repeat_monthly && <p className="quiet switch-hint">Won't appear from next month, once saved.</p>}
    {repeat && <><p className="quiet switch-hint">Appears each month. Enter the amount when you know it.</p><div className="field money-field"><label htmlFor={`${inputId}-usual`}>Usual amount</label><input id={`${inputId}-usual`} className="amount-input" inputMode="decimal" value={usual} onChange={event => { setUsual(event.target.value); changed('usual_amount_minor'); }} /><small>Optional suggestion. Existing monthly amounts stay as entered.</small></div></>}
    {sheet.sections.find(section => section.id === item.section_id)?.direction === 'out' && <fieldset className="explanation-editor"><legend>Explanations</legend>
      <p className="explanation-limit">{item.amount_minor == null ? "Optional parts of this amount. Enter the amount first. They don't change your totals." : <>Optional parts of this amount, up to {formatMoney(item.amount_minor, sheet.currency, sheet.currency_exponent)}. Enter a refund or cashback as a negative amount. They don't change your totals.</>}</p>
      {explanations.length > 0 && <div className="explanation-fields explanation-head" aria-hidden="true"><span>Explanation</span><span>Amount</span></div>}
      {explanations.map((entry, index) => <div className="explanation-fields" key={entry.key}>
        <div className="field"><label className="sr-only" htmlFor={`${inputId}-explanation-${entry.key}`}>Explanation {index + 1}</label><input id={`${inputId}-explanation-${entry.key}`} required maxLength={120} value={entry.name} onChange={event => { setExplanations(previous => previous.map(value => value.key === entry.key ? { ...value, name: event.target.value } : value)); changed('explanations'); setError(''); }} /></div>
        <div className="field"><label className="sr-only" htmlFor={`${inputId}-explanation-amount-${entry.key}`}>Explanation {index + 1} amount</label><input id={`${inputId}-explanation-amount-${entry.key}`} className="amount-input" required value={entry.value} onChange={event => { setExplanations(previous => previous.map(value => value.key === entry.key ? { ...value, value: event.target.value } : value)); changed('explanations'); setError(''); }} /></div>
        <button type="button" className="icon-button" aria-label={`Remove explanation ${index + 1}`} onClick={() => {
          const remaining = explanations.filter(value => value.key !== entry.key);
          const adjacent = remaining[Math.min(index, remaining.length - 1)];
          setExplanations(remaining); changed('explanations'); setError('');
          requestAnimationFrame(() => document.getElementById(adjacent ? `${inputId}-explanation-${adjacent.key}` : `${inputId}-add-explanation`)?.focus());
        }}><Close /></button>
      </div>)}
      <button id={`${inputId}-add-explanation`} type="button" className="accent-button" disabled={item.amount_minor == null} onClick={() => {
        const key = nextExplanationKey.current++;
        setExplanations(previous => [...previous, { key, name: '', value: '' }]); changed('explanations');
        requestAnimationFrame(() => document.getElementById(`${inputId}-explanation-${key}`)?.focus());
      }}><Plus />Add explanation</button>
    </fieldset>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions details-actions"><button className="primary" disabled={Boolean(findItem(sheet, item.id)) && !changedFields.current.size}>{findItem(sheet, item.id) ? 'Save details' : 'Restore and reapply details'}</button><button type="button" onClick={cancel}>Cancel</button></div>
    <p className="details-more-title">This month</p>{changedFields.current.size > 0 && <p className="quiet switch-hint">Save or cancel your changes above first. These actions apply right away.</p>}<div className="details-more"><button type="button" disabled={!findItem(sheet, item.id) || item.amount_minor == null || Boolean(item.explanations?.length) || changedFields.current.size > 0} onClick={() => void perform(item.id, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}`, { ...updateInput(findItem(latest, item.id)), amount_minor: null }, { method: 'PUT', version: latest.version }), result => { done(result); notify({ text: `Cleared ${item.name}.`, undo: 'Undo clear' }); })}>Clear amount</button><span className="quiet">{item.explanations?.length ? 'Remove explanations before clearing the amount.' : "Leaves this month's amount blank."}</span>
      <button type="button" disabled={!findItem(sheet, item.id) || changedFields.current.size > 0} onClick={() => void perform(item.id, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items/${item.id}/remove`, {}, { version: latest.version }), result => { done(result); notify({ text: `Skipped ${item.name} this month.`, undo: 'Undo skip' }); })}>Skip this month</button><span className="quiet">Removes it from this month only. History stays saved.</span>
    </div>
  </fieldset></form></div>;
}
function AddItem({ section, sheet, api, signedIn, perform, locked, feedback, close, focusItem, onDirty }: {
  section: Section; sheet: Sheet; api: ApiClient; signedIn: boolean; perform: Perform; locked: boolean; feedback: React.ReactNode; close(): void; focusItem(id: string): void; onDirty(value: boolean): void;
}) {
  const id = useId();
  const formElement = useRef<HTMLFormElement>(null);
  useEffect(() => { formElement.current?.scrollIntoView?.({ block: 'nearest' }); }, []);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [repeat, setRepeat] = useState(false);
  const [suggestUsual, setSuggestUsual] = useState(false);
  const [usualEdited, setUsualEdited] = useState(false);
  const [preferenceEdited, setPreferenceEdited] = useState(false);
  const [selected, setSelected] = useState<S['MonthlyItemSuggestion']>();
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState('');
  // An untouched form holds nothing to lose, so it must not block months, undo or other sections.
  const hasContent = Boolean(name.trim() || value.trim());
  useEffect(() => { onDirty(hasContent); }, [hasContent]);
  const suggestions = useQuery({ queryKey: ['monthly-suggestions', sheet.month, section.id, name, sheet.version], queryFn: () => api.get<'MonthlyItemSuggestions'>(`/monthly-item-suggestions?month=${sheet.month}&section_id=${section.id}&q=${encodeURIComponent(name)}`), enabled: signedIn && showSuggestions && !selected && !locked });
  // Before anything is typed, offer only names that can actually be added again.
  const matches = showSuggestions && !selected ? (suggestions.data?.items ?? []).filter(item => name.trim() || !item.current_month_item_id) : [];
  // The list scrolls, so keep the keyboard selection in view.
  useEffect(() => { if (active >= 0) document.getElementById(`${id}-option-${active}`)?.scrollIntoView?.({ block: 'nearest' }); }, [active]);
  const select = (item: S['MonthlyItemSuggestion']) => {
    if (item.current_month_item_id) { close(); focusItem(item.current_month_item_id); return; }
    setSelected(item); setName(item.name); setRepeat(item.repeat_monthly); setSuggestUsual(item.usual_amount_minor != null); setPreferenceEdited(false); setUsualEdited(false); setActive(-1); setShowSuggestions(false);
    document.getElementById(`${id}-amount`)?.focus();
  };
  return <form className="inline-form" ref={formElement} aria-label={`Add item to ${section.name}`} onSubmit={event => {
    event.preventDefault(); setError('');
    const existing = sheet.sections.filter(candidate => candidate.direction === section.direction).flatMap(candidate => candidate.items).find(item => normalize(item.name) === normalize(name));
    if (existing) { close(); focusItem(existing.id); return; }
    try {
      const minor = amount(value, sheet.currency_exponent);
      const input: S['MonthlyItemInput'] = { section_id: section.id, name, amount_minor: minor };
      if (selected) input.item_id = selected.id;
      // Omit preferences for a typed historical match unless the user chose them.
      if (preferenceEdited || !selected && repeat) {
        input.repeat_monthly = repeat;
        input.usual_amount_minor = repeat && suggestUsual ? usualEdited ? minor : selected?.usual_amount_minor ?? minor : null;
      }
      void perform('add', latest => api.command<'MonthlySheet'>(`/monthly-sheets/${sheet.month}/items`, input, { version: latest.version }), result => {
        close(); const saved = result.sections.flatMap(section => section.items).find(item => item.id === selected?.id || normalize(item.name) === normalize(name)); if (saved) focusItem(saved.id);
      });
    } catch (error) { setError(errorMessage(error)); }
  }}><h4>Add item to {section.name}</h4><fieldset disabled={locked}>
    <div className="inline-form-fields"><div className="field"><label htmlFor={`${id}-name`}>Name</label><input id={`${id}-name`} autoFocus required role="combobox" aria-autocomplete="list" aria-expanded={matches.length > 0} aria-controls={`${id}-suggestions`} aria-activedescendant={active >= 0 && matches[active] ? `${id}-option-${active}` : undefined} autoComplete="off" value={name} onFocus={() => setShowSuggestions(true)} onBlur={() => { setShowSuggestions(false); setActive(-1); }} onChange={event => {
      setName(event.target.value); setShowSuggestions(true); setActive(-1);
      if (selected) { setSelected(undefined); setRepeat(false); setSuggestUsual(false); setPreferenceEdited(false); setUsualEdited(false); }
    }} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); setShowSuggestions(false); setActive(-1); }
      if (event.key === 'ArrowDown' && matches.length) { event.preventDefault(); setActive(index => (index + 1) % matches.length); }
      if (event.key === 'ArrowUp' && matches.length) { event.preventDefault(); setActive(index => (index + matches.length - 1) % matches.length); }
      if (event.key === 'Enter' && active >= 0 && matches[active]) { event.preventDefault(); select(matches[active]); }
    }} />
      {matches.length > 0 && <div className="suggestions-pop"><ul className="suggestions" role="listbox" id={`${id}-suggestions`} aria-label="Saved items">{matches.map((item, index) => <li key={item.id} role="option" id={`${id}-option-${index}`} className={item.current_month_item_id ? 'is-present' : undefined} aria-selected={active === index} onPointerDown={event => event.preventDefault()} onClick={() => select(item)}>{item.name}<small className="section-meta">{item.section_name !== section.name && <span>{item.section_name}</span>}{item.current_month_item_id ? <span>Already in this month</span> : item.repeat_monthly && <span>Monthly</span>}</small></li>)}</ul>
      <button className="quiet-button dismiss-suggestions" type="button" onClick={() => setShowSuggestions(false)}>Dismiss suggestions</button></div>}
      {suggestions.isError && <small>Saved names could not be loaded. You can still type a name.</small>}
    </div>
    <div className="field"><label htmlFor={`${id}-amount`}>{section.amount_label}</label><input id={`${id}-amount`} className="amount-input" inputMode="decimal" required value={value} onChange={event => setValue(event.target.value)} /></div></div>
    <div className="check-field"><input id={`${id}-repeat`} role="switch" type="checkbox" checked={repeat} onChange={event => { setRepeat(event.target.checked); setPreferenceEdited(true); }} /><label htmlFor={`${id}-repeat`}>Repeat monthly</label></div>
    {repeat && <><p className="quiet switch-hint">Appears each month. Enter the amount when you know it.</p><div className="check-field"><input id={`${id}-usual`} type="checkbox" role="switch" checked={suggestUsual} onChange={event => { setSuggestUsual(event.target.checked); setPreferenceEdited(true); setUsualEdited(true); }} /><label htmlFor={`${id}-usual`}>Make this the usual amount</label></div>{selected?.usual_amount_minor != null && suggestUsual && !usualEdited && <small>Saved usual amount: {formatMoney(selected.usual_amount_minor, sheet.currency, sheet.currency_exponent)}</small>}</>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions"><button className="primary">Save item</button><button type="button" onClick={close}>Cancel</button></div>
  </fieldset>{feedback}</form>;
}

function MonthPicker({ month, current, disabled, reason, onChange }: { month: string; current: string; disabled: boolean; reason?: string; onChange(value: string): void }) {
  const [open, setOpen] = useState(false);
  const year = Number(month.slice(0, 4)); const selected = Number(month.slice(5));
  const [viewYear, setViewYear] = useState(year);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pick = (nextYear: number, nextMonth: number) => { onChange(`${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`); setOpen(false); trigger.current?.focus(); };
  const step = (delta: number) => { const index = year * 12 + selected - 1 + delta; onChange(`${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`); };
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  useEffect(() => { if (open) { setViewYear(year); root.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus(); } }, [open]);
  return <div className="month-switcher" role="group" aria-label="Reporting month" title={reason}>
    <button className="icon-button" aria-label="Previous month" title="Previous month" disabled={disabled || month <= '1900-01'} onClick={() => step(-1)}><ChevronLeft /></button>
    <div className="month-picker" ref={root} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
      if (open && ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault(); const buttons = Array.from(root.current!.querySelectorAll<HTMLButtonElement>('.month-grid button')); const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? 11 : (index + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowDown' ? 3 : -3) + 12) % 12; buttons[next].focus();
      }
    }}><button id="month" ref={trigger} disabled={disabled} aria-label={`Month: ${formatMonth(month)}`} aria-expanded={open} aria-controls="month-popup" onClick={() => setOpen(!open)}>{formatMonth(month)}<ChevronDown /></button>
      {open && <div id="month-popup" className="popover month-popup">
        <div className="year-stepper"><button className="icon-button" aria-label="Previous year" disabled={viewYear <= 1900} onClick={() => setViewYear(viewYear - 1)}><ChevronLeft /></button><span aria-live="polite">{viewYear}</span><button className="icon-button" aria-label="Next year" disabled={viewYear >= 9999} onClick={() => setViewYear(viewYear + 1)}><ChevronRight /></button></div>
        <div className="month-grid" role="group" aria-label="Choose month">{monthNames.map((name, i) => <button key={name} aria-label={name} disabled={disabled} aria-pressed={viewYear === year && selected === i + 1} className={current === `${viewYear}-${String(i + 1).padStart(2, '0')}` ? 'is-current' : undefined} onClick={() => pick(viewYear, i + 1)}>{name.slice(0, 3)}</button>)}</div>
        {month !== current && <button className="quiet-button month-today" onClick={() => pick(Number(current.slice(0, 4)), Number(current.slice(5)))}>Go to this month</button>}
      </div>}
    </div>
    <button className="icon-button" aria-label="Next month" title="Next month" disabled={disabled || month >= '9999-12'} onClick={() => step(1)}><ChevronRight /></button>
  </div>;
}

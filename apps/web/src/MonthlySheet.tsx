import { useEffect, useRef, useState } from 'react';
import { flash, Presence, prefersMotion, Reveal, useCountUp, useLast, usePresence } from './lib/motion';
import { ApiClient, ApiError, errorMessage, isUncertain, type Command, type S } from './lib/api';
import { formatMoney, formatMonth, groupAmount, monthNames, moneyInput } from './lib/money';
import { sectionTone } from './lib/palette';
import { Brand } from './components/Brand';
import { Alert, Check, Close, Plus, Redo, Undo, Upload } from './components/icons';
import { useQuery } from '@tanstack/react-query';
import { MonthTabs } from './components/MonthTabs';
import { SummaryBars } from './components/SummaryBars';
import { MonthlyDraftReview } from './MonthlyDraftReview';
import { AddItem } from './sheet/AddItem';
import { AppMenu } from './sheet/AppMenu';
import { CategorySummary } from './sheet/CategorySummary';
import { comparisonText } from './sheet/comparison';
import { ItemRow } from './sheet/ItemRow';
import { ManageCategories } from './sheet/ManageCategories';
import { importStatusKey } from './sheet/claude';
import { ClaudeKey, ImportDocuments } from './sheet/ImportDocuments';
import { AskClaude, emptyChat, type Chat, type OnChat } from './sheet/ProposalReplies';
import { ManageSections } from './sheet/ManageSections';
import { SignOutOthers } from './sheet/SignOutOthers';
import { YearView } from './year/YearView';
import { currentMonth, findItem, type Item, type Job, type Perform, type Section, type Sheet, type Toast } from './sheet/shared';

export function MonthlySheet({ api, signedIn, onDirty, onSignOutOthers, onLogout }: { api: ApiClient; signedIn: boolean; onDirty(value: boolean): void; onSignOutOthers?(): Promise<void>; onLogout(): void }) {
  const [redoToken, setRedoToken] = useState<string>();
  const [month, setMonth] = useState(currentMonth);
  // The year view replaces the month's sheet. The month stays loaded behind it.
  const [yearView, setYearView] = useState<number>();
  const focusAfterOpen = useRef<{ month: string; id: string }>(undefined);
  // A month change first slides the old sheet away, then loads the new month as it slides in.
  const [leaving, setLeaving] = useState<{ month: string; forward: boolean }>();
  const [arrival, setArrival] = useState<'forward' | 'back'>();
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // While the sheet slides sideways its summary is out of view; that must not look like scrolling past it.
  const [sliding, setSliding] = useState(false);
  const slideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => { clearTimeout(leaveTimer.current); clearTimeout(slideTimer.current); }, []);
  // Rows that appear after a month has loaded slide in; the first render of a month does not.
  const seenRows = useRef({ month: '', ids: new Set<string>() });
  const [sheet, setSheet] = useState<Sheet>();
  const [focusOn, setFocusOn] = useState<{ id: string }>();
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
  const [endingOthers, setEndingOthers] = useState(false);
  const [categoryDialog, setCategoryDialog] = useState<'manage' | 'summary'>();
  // The import is offered only when the server can keep a Claude API key.
  const importStatus = useQuery({ queryKey: importStatusKey, enabled: signedIn, queryFn: () => api.get<'ImportStatus'>('/import') }).data;
  const [importDialog, setImportDialog] = useState<'import' | 'ask' | 'key' | 'key-for-import' | 'key-for-ask'>();
  // Each month's conversation with Claude, with its files. Kept in this page only.
  const [chats, setChats] = useState<Record<string, Chat>>({});
  const chat = chats[month] ?? emptyChat;
  const onChat: OnChat = update => setChats(previous => ({ ...previous, [month]: update(previous[month] ?? emptyChat) }));
  const [askAbout, setAskAbout] = useState<S['MonthlyDraft']>();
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
  // Focus moves after React has drawn the target. Only the last request in an update counts, so a new amount wins over the button its form returns to.
  useEffect(() => { if (focusOn) document.getElementById(focusOn.id)?.focus(); }, [focusOn]);
  useEffect(() => {
    if (!summaryElement || typeof IntersectionObserver === 'undefined') { setSummaryVisible(true); return; }
    // Hand over to the compact remainder as soon as the large number starts to pass under the top bar.
    const observer = new IntersectionObserver(([entry]) => setSummaryVisible(entry.intersectionRatio >= 0.99), { rootMargin: '-68px 0px 0px', threshold: [0, 0.99] });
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
  // A remounted row or a failure elsewhere must not replay an old confirmation.
  const showSaved = (job: Job) => Date.now() - (job.savedAt ?? 0) <= 2500 && !Object.values(jobs).some(other => other.status === 'failed');
  const progress = (job: Job) => job.status === 'saving' ? 'Saving…' : job.status === 'queued' ? 'Waiting…' : 'Saved';
  /** A failed write explains itself and offers the one recovery that is safe. Elsewhere it shows progress inline. */
  const feedback = (key: string, detail?: React.ReactNode, inRow = false) => {
    const job = jobs[key];
    if (!job) return null;
    if (job.status !== 'failed') {
      if (inRow || job.status === 'saved' && !showSaved(job)) return null;
      return <p className={`write-status is-${job.status}`} role="status">{job.status === 'saved' && <Check />}{progress(job)}</p>;
    }
    return <div className="row-notice is-error" role="alert">
      <p>{job.uncertain ? errorMessage(job.error) : `Not saved. ${errorMessage(job.error)}`}{detail && <> {detail}</>}{job.uncertain && ' Later changes wait until this one saves.'}</p>
      <div className="actions">{!job.uncertain && job.error instanceof ApiError && [400, 409, 412, 422].includes(job.error.status) ? <button type="button" className="primary" onClick={() => void compare(job)}>Compare latest</button> : <button type="button" className="primary" onClick={() => retry(job)} disabled={!online}>Try again</button>}</div>
    </div>;
  };
  /** Short save state under an item name. */
  const rowStatus = (...keys: string[]) => {
    const job = keys.map(key => jobs[key]).find(value => value && (value.status !== 'saved' || showSaved(value)));
    return <>
      <span className={`row-state${job ? ` is-${job.status}` : ''}`} role="status">{job && job.status !== 'failed' && <>{job.status === 'saved' && <Check size={13} />}{progress(job)}</>}</span>
      {job?.status === 'failed' && <span className="row-state is-failed" aria-hidden="true"><Alert />Not saved</span>}
    </>;
  };
  const locked = (key: string) => Boolean(jobs[key] && jobs[key].status !== 'saved');
  const focusItem = (id: string) => setFocusOn({ id: `amount-${id}` });
  const ready = online && !loading && !loadError && sheet?.currency === 'SGD';
  // The outgoing sheet takes no more writes while it slides away.
  const available = ready && !leaving;
  const itemsIn = (section: Section) => {
    const items = section.items.filter(item => !retainedRows.current.has(item.id) || retainedRows.current.get(item.id)!.section_id === section.id);
    for (const retained of retainedRows.current.values()) {
      if (retained.section_id === section.id && !items.some(item => item.id === retained.id)) items.push(findItem(sheet!, retained.id) ?? retained);
    }
    return items;
  };
  const history = (action: 'undo' | 'redo') => { setToast(null); return perform(action, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${month}/undo`, { undo_token: latest.undo_token }, { version: latest.version })); };
  const changeMonth = (value: string, slide = true) => {
    setAddSection(null); setToast(null);
    const ahead = value > (leaving?.month ?? month);
    clearTimeout(leaveTimer.current);
    if (value === month) { if (leaving) setArrival(ahead ? 'forward' : 'back'); setLeaving(undefined); clearTimeout(slideTimer.current); slideTimer.current = setTimeout(() => setSliding(false), 450); return; }
    if (!prefersMotion() || !slide) { setLeaving(undefined); setArrival(undefined); setMonth(value); return; }
    setLeaving({ month: value, forward: ahead }); setSliding(true); clearTimeout(slideTimer.current);
    leaveTimer.current = setTimeout(() => {
      setLeaving(undefined); setArrival(ahead ? 'forward' : 'back'); setMonth(value);
      slideTimer.current = setTimeout(() => setSliding(false), 450);
    }, 250);
  };
  const hasEntries = Boolean(sheet && (sheet.sections.some(section => section.items.length > 0) || sheet.remainder_minor !== '0'));
  // The figure shows only once some amount is entered; blank recurring rows alone are not a remainder.
  const hasAmounts = Boolean(sheet && (sheet.sections.some(section => section.items.some(item => item.amount_minor != null)) || sheet.remainder_minor !== '0'));
  const canUseUsual = Boolean(sheet?.sections.some(section => section.items.some(item => item.repeat_monthly && item.amount_minor == null && item.usual_amount_minor != null)));
  const failed = Object.values(jobs).some(job => job.status === 'failed');
  const pending = queue.current.length > 0;
  const status = !online ? 'Waiting for connection' : loading ? 'Loading…' : loadError != null ? 'Not loaded' : failed ? 'Not saved' : pending ? 'Saving…' : dirty.size ? 'Unsaved changes' : ready ? 'All changes saved' : 'Unavailable';
  const monthName = monthNames[Number(month.slice(5)) - 1];
  useEffect(() => { if (sheet) seenRows.current = { month: sheet.month, ids: new Set(sheet.sections.flatMap(section => section.items.map(item => item.id))) }; }, [sheet]);
  const freshRow = (id: string) => seenRows.current.month === month && !seenRows.current.ids.has(id);
  const remainder = useCountUp(sheet ? hasAmounts ? sheet.remainder_minor : '0' : undefined);
  const shownNegative = remainder.startsWith('-');
  const shownToast = useLast(toast);
  const toastPresence = usePresence(Boolean(toast));
  const goToAmount = (field: HTMLInputElement | null) => {
    if (!field) return;
    if (!prefersMotion()) { field.focus(); return; }
    const from = document.activeElement;
    field.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    flash(field);
    // Focus follows the scroll unless the person has moved on.
    setTimeout(() => { if (document.activeElement === from || document.activeElement === document.body) field.focus({ preventScroll: true }); }, 380);
  };
  // An amount chosen in the year view opens its month and is focused once that sheet has arrived.
  const openFromYear = (target: string, id?: string) => { focusAfterOpen.current = id ? { month: target, id } : undefined; setYearView(undefined); changeMonth(target, false); };
  useEffect(() => {
    const wanted = focusAfterOpen.current;
    if (!wanted || yearView != null || leaving || sheet?.month !== wanted.month) return;
    focusAfterOpen.current = undefined;
    requestAnimationFrame(() => goToAmount(document.getElementById(`amount-${wanted.id}`) as HTMLInputElement | null));
  }, [sheet, yearView, leaving]);
  const goToFirstBlank = () => goToAmount(document.querySelector<HTMLInputElement>('.amount-field:placeholder-shown:not(:disabled)'));
  const differing = sheet ? sheet.sections.flatMap(section => section.items).flatMap(item => { const text = comparisonText(item, sheet); return text ? [{ item, text }] : []; }) : [];
  const share = sheet && BigInt(sheet.money_in_minor) > 0n ? Number(BigInt(sheet.money_out_minor) * 100n / BigInt(sheet.money_in_minor)) : null;
  const summaryNote = !hasAmounts ? hasEntries ? canUseUsual ? `Enter ${monthName}'s amounts below, or use a section's usual amounts.` : `Enter ${monthName}'s amounts below to see what remains.` : 'Start with Income: add what comes in, then what goes out.'
    : sheet && BigInt(sheet.money_out_minor) > BigInt(sheet.money_in_minor) ? 'Money out is more than money in. Not a bank balance.'
    : share != null && BigInt(sheet!.money_out_minor) > 0n ? `${share}% of money in is going out. Not a bank balance.` : 'Money in minus money out. Not a bank balance.';
  return <div className="app-shell"><a className="skip-link" href="#main">Skip to content</a>
    <header className={`topbar${!summaryVisible && !sliding && sheet ? ' is-compact' : ''}`}><div className="topbar-inner">
      <div className="topbar-lead"><Brand />{!summaryVisible && !sliding && sheet && <span className="topbar-remainder">{hasAmounts ? <><span>Remainder </span><strong>{formatMoney(sheet.remainder_minor, sheet.currency, sheet.currency_exponent)}</strong></> : 'No amounts yet'}{sheet.missing_count > 0 && <span className="topbar-blank">{sheet.missing_count} blank</span>}</span>}</div>
      <div className="topbar-tools">
        {failed ? <button type="button" className="save-status is-failed" onClick={() => document.querySelector('.row-notice.is-error')?.scrollIntoView?.({ block: 'center' })}><Alert />{status}</button> : <span className={`save-status${status === 'All changes saved' ? ' is-saved' : ' is-pending'}${status === 'All changes saved' && !hasEntries || !sheet && loading ? ' is-idle' : ''}`} role="status">{status === 'All changes saved' && <Check />}{status}</span>}
        {importStatus?.available && <button type="button" className="import-button" disabled={!sheet || !available || yearView != null} onClick={() => setImportDialog('import')}><Upload /><span>Import</span></button>}
        {(['undo', 'redo'] as const).map(action => <button type="button" key={action} className="icon-button" aria-label={action === 'undo' ? 'Undo' : 'Redo'} title={action === 'undo' ? 'Undo' : 'Redo'} disabled={blocked || !available || yearView != null || !sheet?.undo_token || (action === 'redo' ? redoToken !== sheet.undo_token : redoToken === sheet.undo_token)} onClick={() => void history(action)}>{action === 'undo' ? <Undo /> : <Redo />}</button>)}
        <AppMenu signOutDisabled={blocked || loading} sectionsDisabled={!sheet || Boolean(leaving)} monthName={monthNames[Number((leaving?.month ?? month).slice(5)) - 1]} onSections={() => setManaging(true)} onCategories={() => setCategoryDialog('manage')} onByCategory={() => setCategoryDialog('summary')} onClaudeKey={importStatus?.available && sheet ? () => setImportDialog('key') : undefined} onSignOutOthers={onSignOutOthers && (() => setEndingOthers(true))} onLogout={() => { setChats({}); onLogout(); }} onExport={async () => {
          try {
            const result = await api.get<'Export'>('/exports');
            const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
            const link = document.createElement('a'); link.href = url; link.download = `folio-export-${new Date().toISOString().slice(0, 10)}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
            setToast({ text: 'Monthly sheets and draft history exported.' });
          } catch (error) { setToast({ text: `Export failed. ${errorMessage(error)}`, sticky: true }); }
        }} />
      </div>
    </div></header>
    <div className="page">
      <MonthTabs month={leaving?.month ?? month} yearView={yearView} current={currentMonth()} disabled={blocked || loading || !online} reason={blocked ? 'Save or discard your changes to switch months' : !online ? 'Reconnect to switch months' : undefined} onChange={value => { focusAfterOpen.current = undefined; setYearView(undefined); changeMonth(value, yearView == null); }} onYear={setYearView} />
      <main id="main" className={`month-sheet${yearView != null ? ' is-year' : ''}`} tabIndex={-1}><div key={month} inert={Boolean(leaving)} className={`sheet-slide${leaving ? ` is-leaving-${leaving.forward ? 'forward' : 'back'}` : arrival ? ` is-entering-${arrival}` : ''}`}>
        {yearView != null && <YearView api={api} signedIn={signedIn} year={yearView} now={currentMonth()} version={sheet?.version} onOpen={openFromYear} />}
        {yearView == null && <><div className={`page-status${!online ? ' is-offline' : loading && !sheet ? ' is-loading' : ''}`} role="status">{!online ? "You're offline. Amounts you type stay here until you reconnect and save them. Closing this tab loses them." : loading && !sheet ? 'Loading your sheet. The server may take a moment to wake up.' : ''}</div>
        {jobs.undo?.status !== 'saved' && feedback('undo')}{jobs.redo?.status !== 'saved' && feedback('redo')}
        {loadError != null && <div className="notice is-error" role="alert"><p>{loadError instanceof ApiError && loadError.status < 500 ? errorMessage(loadError) : `Couldn't load ${formatMonth(month)}. Check your connection and try again.`}{sheet ? ' The amounts shown may be out of date.' : ''}</p><button type="button" className="primary" onClick={() => void load(loadedMonth.current !== month)}>Retry loading</button></div>}
        {!sheet && loading && <SheetSkeleton />}</>}
        {sheet && <>
          {yearView == null && <>{sheet.currency !== 'SGD' && <p className="notice">Historical {sheet.currency} amounts are read-only and preserved in export. No currency conversion has been applied.</p>}
          <section className="summary" aria-label="Monthly summary">
            <div className="summary-figure"><h1>Monthly remainder</h1>
              <output ref={setSummaryElement} className={`remainder-figure${hasAmounts ? '' : ' is-empty'}`}>{hasAmounts ? <><span className="currency-code">{sheet.currency}</span> {shownNegative ? '−' : ''}{groupAmount(moneyInput(shownNegative ? remainder.slice(1) : remainder, sheet.currency_exponent))}</> : 'No amounts yet'}</output>
              <p className="summary-note">{summaryNote}</p>
            </div>
            <SummaryBars sheet={sheet} hasAmounts={hasAmounts} />
          </section>
          <div className="panels">
            <MonthlyDraftReview key={month} api={api} sheet={sheet} signedIn={signedIn} disabled={blocked || !available} onDirty={setDraftDirty} feedback={id => feedback(`draft-${id}`)} onAsk={importStatus?.available ? draft => { setAskAbout(draft); setImportDialog('ask'); } : undefined} onAccept={(draft, done) => perform(`draft-${draft.id}`, latest => api.command<'MonthlySheet'>(`/monthly-drafts/${draft.id}/accept`, { sheet_version: latest.version }, { version: draft.version }), result => { done(); setToast({ text: 'Proposal accepted.', undo: result.undo_token ? 'Undo accept' : undefined }); })} />
            {sheet.missing_count > 0 && <section className="panel blank-panel" aria-label="Blank items"><div><h2>{sheet.missing_count} {sheet.missing_count === 1 ? 'item' : 'items'} still blank</h2>
              <p className="panel-note">{hasAmounts ? 'Totals leave them out until you enter an amount.' : 'Monthly items carry over by name. Their amounts start blank.'}</p></div>
              <button type="button" className="sheet-button" onClick={goToFirstBlank}>Go to first blank</button></section>}
            {differing.length > 0 && <section className="panel blank-panel" aria-label="Amounts that differ"><div><h2>{differing.length} {differing.length === 1 ? 'amount differs from its' : 'amounts differ from their'} recent average</h2>
              <p className="panel-note">An item's recent average is its entered amounts in the six months before {monthName}, averaged.</p></div>
              <ul className="difference-list">{differing.map(({ item, text }) => <li key={item.id}><button type="button" className="text-button" onClick={() => goToAmount(document.getElementById(`amount-${item.id}`) as HTMLInputElement | null)}>{item.name}</button><span>{text.short}</span></li>)}</ul></section>}
          </div>
          <div className="sheet-columns">{(['in', 'out'] as const).map(direction => <div className="sheet-column" key={direction}><h2>Money {direction}</h2>
            {sheet.sections.filter(section => section.direction === direction).map(section => {
              const items = itemsIn(section);
              const meta = [section.amount_label === 'Bill amount' && 'bill amounts', section.missing_count > 0 && `${section.missing_count} blank`].filter(Boolean).join(', ');
              const usual = section.items.some(item => item.repeat_monthly && item.amount_minor == null && item.usual_amount_minor != null);
              return <section className={`section tone-${sectionTone(sheet, section.id)}`} key={section.id} aria-label={section.name}>
                <h3 className="section-tab">{section.name}{meta && <span className="section-tab-meta">{meta}</span>}</h3>
                <div className="section-body">
                  {items.map(item => <ItemRow key={`${month}-${item.id}`} fresh={freshRow(item.id)} item={item} section={section} sheet={sheet} api={api} available={Boolean(available)} locked={locked(item.id) || locked(`${item.id}-restore`)} failed={jobs[item.id]?.status === 'failed'} status={rowStatus(item.id, `${item.id}-restore`)} feedback={detail => <>{feedback(item.id, detail, true)}{feedback(`${item.id}-restore`, undefined, true)}</>} perform={perform} markDirty={markDirty} notify={setToast} />)}
                  {!items.length && <p className="empty">Nothing here this month.</p>}
                  <Reveal open={addSection === section.id}><AddItem section={section} sheet={sheet} api={api} signedIn={signedIn} perform={perform} locked={locked('add')} feedback={feedback('add')} focusItem={focusItem} onDirty={value => markDirty('add', value)} close={() => { setAddSection(null); markDirty('add', false); setFocusOn({ id: `add-${section.id}` }); }} /></Reveal>
                  <div className="section-foot">
                    <div className="section-actions">{addSection !== section.id && <button type="button" id={`add-${section.id}`} className="tint-button" disabled={!available || failed || addSection !== null && dirty.has('add')} onClick={() => setAddSection(section.id)}><Plus />Add item<span className="sr-only"> to {section.name}</span></button>}
                      {usual && <button type="button" className="tint-button" disabled={blocked || !available} onClick={() => void perform(`usual-${section.id}`, latest => api.command<'MonthlySheet'>(`/monthly-sheets/${month}/usual-amounts`, { section_id: section.id }, { version: latest.version }))}>Use usual amounts</button>}</div>
                    <p className="subtotal">Subtotal <output aria-label={`${section.name} subtotal`}>{section.items.some(item => item.amount_minor != null) ? groupAmount(moneyInput(section.total_minor, sheet.currency_exponent)) : 'None yet'}</output></p>
                  </div>
                  {feedback(`usual-${section.id}`)}
                </div>
              </section>;
            })}
          </div>)}</div>
          <footer className="sheet-footer">All amounts in {sheet.currency}.</footer></>}
          <Presence open={managing}><ManageSections sheet={sheet} disabled={blocked || !available} perform={perform} api={api} feedback={key => feedback(key)} onClose={() => setManaging(false)} /></Presence>
          <Presence open={categoryDialog === 'manage'}><ManageCategories sheet={sheet} disabled={blocked || !available} perform={perform} api={api} feedback={key => feedback(key)} undo={() => history('undo')} onClose={() => setCategoryDialog(undefined)} /></Presence>
          {importStatus && <Presence open={importDialog === 'import'}><ImportDocuments api={api} sheet={sheet} status={importStatus} chat={chat} onChat={onChat} onKey={() => setImportDialog('key-for-import')} onReplyKey={() => { setAskAbout(undefined); setImportDialog('key-for-ask'); }} onClose={() => setImportDialog(undefined)} /></Presence>}
          {importStatus && <Presence open={importDialog === 'ask'}><AskClaude api={api} sheet={sheet} status={importStatus} chat={chat} onChat={onChat} about={askAbout} onKey={() => setImportDialog('key-for-ask')} onClose={() => setImportDialog(undefined)} /></Presence>}
          {importStatus && <Presence open={importDialog === 'key' || importDialog === 'key-for-import' || importDialog === 'key-for-ask'}><ClaudeKey api={api} status={importStatus} onSaved={importDialog === 'key-for-import' ? () => setImportDialog('import') : importDialog === 'key-for-ask' ? () => setImportDialog('ask') : undefined} onClose={() => setImportDialog(undefined)} /></Presence>}
          <Presence open={categoryDialog === 'summary'}><CategorySummary sheet={sheet} onClose={() => setCategoryDialog(undefined)} onChoose={() => {
            setCategoryDialog(undefined);
            // Closing the dialog returns focus to the menu first; then go to the first line without a category.
            setTimeout(() => {
              const loose = sheet.sections.flatMap(section => section.items).find(item => item.amount_minor != null && !item.category_id && (!item.explanations?.length || item.unexplained_minor != null));
              const field = document.querySelector<HTMLElement>('.sheet-row .category-select.is-blank:not(:disabled)') ?? (loose ? document.getElementById(`item-${loose.id}`) : null);
              field?.scrollIntoView?.({ block: 'center' }); field?.focus({ preventScroll: true });
            }, 320);
          }} /></Presence>
        </>}
      </div></main>
    </div>
    {onSignOutOthers && <Presence open={endingOthers}><SignOutOthers signOutOthers={onSignOutOthers} onDone={() => { setEndingOthers(false); setToast({ text: 'Signed out everywhere else. Claude is disconnected.' }); }} onClose={() => setEndingOthers(false)} /></Presence>}
    <div className="bottom-stack" hidden={!toastPresence.mounted}>
      {toastPresence.mounted && shownToast && <div className={`toast${toastPresence.closing ? ' is-closing' : ''}`} role="status" inert={toastPresence.closing}><span className="toast-text">{shownToast.text}</span>
        {shownToast.undo && <button type="button" className="toast-action" disabled={blocked || !available} onClick={() => void history('undo')}>{shownToast.undo}</button>}
        <button type="button" className="toast-close" aria-label="Dismiss message" onClick={() => setToast(null)}><Close size={16} /></button></div>}
    </div>
  </div>;
}

function SheetSkeleton() {
  return <div className="skeleton-sheet" aria-hidden="true">
    <div className="summary"><div className="summary-figure"><span className="skeleton" style={{ width: 140, height: 16 }} /><span className="skeleton" style={{ width: 280, height: 64, marginTop: 12 }} /><span className="skeleton" style={{ width: 300, height: 14, marginTop: 12 }} /></div>
      <div className="summary-bars"><span className="skeleton" style={{ height: 28 }} /><span className="skeleton" style={{ height: 28, marginTop: 30 }} /></div></div>
    <div className="sheet-columns">{[[1, 2], [4, 2, 1]].map((sections, column) => <div className="sheet-column" key={column}>{sections.map((rows, index) => <div className="skeleton-section" key={index}><span className="skeleton skeleton-tab" /><div className="skeleton-body">{Array.from({ length: rows }, (_, row) => <div className="skeleton-row" key={row}><span className="skeleton" /><span className="skeleton" /></div>)}</div></div>)}</div>)}</div>
  </div>;
}

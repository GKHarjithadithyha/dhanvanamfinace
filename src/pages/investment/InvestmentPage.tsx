import React, { useMemo, useState } from 'react';
import { AlertTriangle, BellRing, CalendarClock, Download, Plus, Printer } from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { PageHeader } from '../../components/common/PageHeader';
import { DataTable, Column } from '../../components/common/DataTable';
import { formatDate } from '../../utils/formatters';
import { InvestmentClassification, InvestmentRecord, InvestmentStatus, InvestmentTxn } from '../../types';
import { CATEGORIES, CategoryDef, categoryOf, txnTypeOf } from './investCategories';
import { Position, classificationOf, daysUntil, isActual, isOpenExpectation, positionOf, remainingOf, scheduleState, todayISO, txnLabel } from './investCalc';
import { NewInvestmentModal } from './InvestmentForm';
import { InvestmentDetail } from './InvestmentDetail';
import { Amount, CategoryBadge, ClassBadge, EntryModal, InvStatusPill, ReasonModal, STATUS_LABEL, StatePill, primaryBtn, secondaryBtn, useToast } from './investUi';

type Navigate = (tabId: string, subTabId?: string) => void;

const filterCls = 'border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500';
const th = 'px-3 py-2 font-semibold whitespace-nowrap';
const head = 'bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500';

/** Sub-pages: overview, register, schedule, reports, and `investment_view:<id>` for one investment. */
export const InvestmentPage: React.FC<{ initialSubTab?: string; onNavigate?: Navigate }> = ({ initialSubTab = '', onNavigate }) => {
  const [newOpen, setNewOpen] = useState(false);
  const open = (id: string) => onNavigate?.('investment', `investment_view:${id}`);

  if (initialSubTab.startsWith('investment_view:')) return <InvestmentDetail key={initialSubTab} id={initialSubTab.slice('investment_view:'.length)} onNavigate={onNavigate} />;

  const page = initialSubTab.replace(/^investment_/, '');
  const newBtn = <button type="button" className={primaryBtn} onClick={() => setNewOpen(true)}><Plus className="w-4 h-4" /><span>New Investment</span></button>;
  const body =
    page === 'register' || page === 'details' || page === 'closure' ? <Register onOpen={open} actions={newBtn} />
    : page === 'schedule' || page === 'maturity' ? <SchedulePage onOpen={open} />
    : page === 'reports' ? <ReportsView />
    : <Dashboard onOpen={open} actions={newBtn} onNavigate={onNavigate} />;

  return (
    <>
      {body}
      {newOpen && <NewInvestmentModal onClose={() => setNewOpen(false)} onCreated={id => { setNewOpen(false); open(id); }} />}
    </>
  );
};

// ---------------------------------------------------------------------------
// Shared filtering
// ---------------------------------------------------------------------------

interface Filters { category: string; cls: string; status: string; from: string; to: string; party: string }
const NO_FILTERS: Filters = { category: 'all', cls: 'all', status: 'all', from: '', to: '', party: '' };

const applyFilters = (invs: InvestmentRecord[], f: Filters) =>
  invs.filter(i =>
    (f.category === 'all' || categoryOf(i).id === f.category) &&
    (f.cls === 'all' || classificationOf(i) === f.cls) &&
    (f.status === 'all' || i.status === f.status) &&
    (!f.from || (i.investmentDate || '') >= f.from) &&
    (!f.to || (i.investmentDate || '') <= f.to) &&
    (!f.party || `${i.companyOrOrg || ''} ${i.name}`.toLowerCase().includes(f.party.toLowerCase()))
  );

const FilterBar: React.FC<{ f: Filters; set: (f: Filters) => void; party?: boolean }> = ({ f, set, party = true }) => (
  <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
    <select aria-label="Category" value={f.category} onChange={e => set({ ...f, category: e.target.value })} className={filterCls}>
      <option value="all">All categories</option>
      {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
    </select>
    <select aria-label="Classification" value={f.cls} onChange={e => set({ ...f, cls: e.target.value })} className={filterCls}>
      <option value="all">Accounted + tracking only</option>
      <option value="accounted">Accounted only</option>
      <option value="non_accounted">Tracking only</option>
    </select>
    <select aria-label="Status" value={f.status} onChange={e => set({ ...f, status: e.target.value })} className={filterCls}>
      <option value="all">All statuses</option>
      {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
    <label className="flex items-center gap-1 text-[11px] text-slate-500">From <input type="date" value={f.from} onChange={e => set({ ...f, from: e.target.value })} className={filterCls} /></label>
    <label className="flex items-center gap-1 text-[11px] text-slate-500">To <input type="date" value={f.to} onChange={e => set({ ...f, to: e.target.value })} className={filterCls} /></label>
    {party && <input aria-label="Institution or counterparty" value={f.party} onChange={e => set({ ...f, party: e.target.value })} placeholder="Institution / counterparty" className={filterCls} />}
    {JSON.stringify(f) !== JSON.stringify(NO_FILTERS) && <button type="button" onClick={() => set(NO_FILTERS)} className="text-[11px] font-semibold text-slate-500 hover:text-emerald-700">Clear</button>}
  </div>
);

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

const totals = (ps: { p: Position }[]) => {
  const s = (k: keyof Position) => ps.reduce((t, x) => t + (Number(x.p[k]) || 0), 0);
  const valued = ps.filter(x => x.p.valuation !== undefined);
  return {
    invested: s('invested'), additional: s('additional'), income: s('income'), expenses: s('expenses'), returns: s('returns'),
    outstanding: s('principalOutstanding'), realized: s('realized'),
    valuation: valued.reduce((t, x) => t + (x.p.valuation || 0), 0), valuedCount: valued.length,
    valuedCost: valued.reduce((t, x) => t + x.p.principalOutstanding, 0),
    unrealized: valued.reduce((t, x) => t + (x.p.unrealized || 0), 0),
    expectedIn: s('expectedIn'), expectedOut: s('expectedOut'),
  };
};

const Dashboard: React.FC<{ onOpen: (id: string) => void; actions: React.ReactNode; onNavigate?: Navigate }> = ({ onOpen, actions, onNavigate }) => {
  const { investments, investmentTxns } = useERP();
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const list = applyFilters(investments, f).filter(i => i.status !== 'cancelled' || f.status === 'cancelled');
  const withPos = list.map(i => ({ i, p: positionOf(i, investmentTxns) }));
  const acc = totals(withPos.filter(x => classificationOf(x.i) === 'accounted'));
  const non = totals(withPos.filter(x => classificationOf(x.i) === 'non_accounted'));
  const all = totals(withPos);

  const rows: [string, (t: ReturnType<typeof totals>) => React.ReactNode, string?][] = [
    ['Total invested capital', t => <Amount value={t.invested} bold />],
    ['Additional capital invested', t => <Amount value={t.additional} />],
    ['Total income received', t => <Amount value={t.income} tone="in" />],
    ['Capital returned', t => <Amount value={t.returns} tone="in" />],
    ['Total expenses', t => <Amount value={t.expenses} tone="out" />],
    ['Principal outstanding', t => <Amount value={t.outstanding} bold />],
    ['Current valuation', t => (t.valuedCount ? <span><Amount value={t.valuation} bold /> <span className="text-[10px] text-slate-400">({t.valuedCount} valued)</span></span> : <span className="text-slate-300">—</span>), 'Only investments with a recorded valuation'],
    ['Realized gain / loss', t => <Amount value={t.realized} tone={t.realized >= 0 ? 'in' : 'out'} />],
    ['Unrealized gain / loss', t => (t.valuedCount ? <Amount value={t.unrealized} tone={t.unrealized >= 0 ? 'in' : 'out'} /> : <span className="text-slate-300">—</span>), 'Valued investments only'],
    ['Expected receipts (not cash)', t => <Amount value={t.expectedIn} expected />],
    ['Upcoming payments (not cash)', t => <Amount value={t.expectedOut} expected />],
  ];

  const ids = new Set(list.map(i => i.id));
  const openTx = investmentTxns.filter(t => ids.has(t.investmentId) && isOpenExpectation(t) && t.expectedDate);
  const invOf = (t: InvestmentTxn) => investments.find(i => i.id === t.investmentId)!;
  const within = (t: InvestmentTxn, d: number) => daysUntil(t.expectedDate!) >= 0 && daysUntil(t.expectedDate!) <= d;
  const lists: { title: string; items: InvestmentTxn[]; empty: string }[] = [
    { title: 'Overdue', items: openTx.filter(t => daysUntil(t.expectedDate!) < 0), empty: 'Nothing overdue.' },
    { title: 'Upcoming payments · 30 days', items: openTx.filter(t => t.flow === 'outflow' && within(t, 30)), empty: 'No payments due in 30 days.' },
    { title: 'Expected income · 30 days', items: openTx.filter(t => t.flow === 'inflow' && txnTypeOf(categoryOf(invOf(t)), t.type).kind === 'income' && within(t, 30)), empty: 'No income expected in 30 days.' },
    { title: 'Upcoming maturities · 90 days', items: openTx.filter(t => t.flow === 'inflow' && txnTypeOf(categoryOf(invOf(t)), t.type).kind === 'return' && within(t, 90)), empty: 'No maturities in 90 days.' },
    { title: 'Pending receipts (declared / accrued)', items: investmentTxns.filter(t => ids.has(t.investmentId) && (t.status === 'declared' || t.status === 'accrued' || (t.status === 'partially_settled' && t.flow === 'inflow'))), empty: 'No declared income awaiting receipt.' },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Investment Overview"
        subtitle="Where the company's money is invested, what has come back, and what is due next."
        breadcrumbs={[{ label: 'Business Modules' }, { label: 'Investments' }, { label: 'Overview' }]}
        actions={actions}
      />
      <FilterBar f={f} set={setF} />

      <section className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-x-auto" aria-labelledby="fin-sum">
        <h3 id="fin-sum" className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-slate-900">Financial summary <span className="font-normal text-slate-400">· {list.length} investment(s)</span></h3>
        <table className="w-full min-w-[640px] text-xs">
          <thead className={head}>
            <tr>
              <th className={`${th} text-left`}>Particulars</th>
              <th className={`${th} text-right`}><span className="inline-flex"><ClassBadge cls="accounted" /></span></th>
              <th className={`${th} text-right`}><span className="inline-flex"><ClassBadge cls="non_accounted" /></span></th>
              <th className={`${th} text-right`}>Both (labelled total)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(([label, cell, hint]) => (
              <tr key={label}>
                <td className="px-3 py-2 text-slate-700">{label}{hint && <span className="block text-[10px] text-slate-400">{hint}</span>}</td>
                <td className="px-3 py-2 text-right">{cell(acc)}</td>
                <td className="px-3 py-2 text-right">{cell(non)}</td>
                <td className="px-3 py-2 text-right bg-slate-50/60">{cell(all)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="cat-sum">
        <h3 id="cat-sum" className="text-sm font-bold text-slate-900 mb-2">By category</h3>
        <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {CATEGORIES.map(c => {
            const xs = withPos.filter(x => categoryOf(x.i).id === c.id);
            const t = totals(xs);
            return (
              <li key={c.id}>
                <button type="button" onClick={() => setF({ ...f, category: f.category === c.id ? 'all' : c.id })} aria-pressed={f.category === c.id}
                  className={`w-full text-left rounded-xl border p-3 bg-white hover:border-emerald-300 transition-colors ${f.category === c.id ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200'}`}>
                  <div className="flex items-center justify-between"><CategoryBadge cat={c} /><span className="text-[11px] text-slate-500">{xs.length} investment(s)</span></div>
                  <dl className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                    <div><dt className="text-slate-400">Invested</dt><dd><Amount value={t.invested + t.additional} bold /></dd></div>
                    <div><dt className="text-slate-400">Received</dt><dd><Amount value={t.income + t.returns} tone="in" /></dd></div>
                    <div><dt className="text-slate-400">Valuation</dt><dd>{t.valuedCount ? <Amount value={t.valuation} /> : <span className="text-slate-300">—</span>}</dd></div>
                  </dl>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="upcoming" className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 id="upcoming" className="text-sm font-bold text-slate-900">Upcoming activity</h3>
          <button type="button" className={secondaryBtn} onClick={() => onNavigate?.('investment', 'investment_schedule')}><CalendarClock className="w-3.5 h-3.5" /><span>Full schedule</span></button>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
          {lists.map(l => (
            <div key={l.title} className={`bg-white rounded-xl border p-3 ${l.title === 'Overdue' && l.items.length ? 'border-rose-200' : 'border-slate-200'}`}>
              <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">{l.title === 'Overdue' && l.items.length > 0 && <AlertTriangle className="w-3.5 h-3.5 text-rose-600" aria-hidden />}{l.title} <span className="text-slate-400 font-normal">({l.items.length})</span></h4>
              {l.items.length === 0 ? <p className="mt-2 text-[11px] text-slate-400">{l.empty}</p> : (
                <ul className="mt-2 space-y-1.5 text-[11px]">
                  {l.items.sort((a, b) => (a.expectedDate || '').localeCompare(b.expectedDate || '')).slice(0, 5).map(t => (
                    <li key={t.id}>
                      <button type="button" onClick={() => onOpen(t.investmentId)} className="w-full flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1 py-0.5">
                        <span className="min-w-0"><span className="block truncate font-semibold text-slate-800">{invOf(t).name}</span><span className="text-slate-500">{txnLabel(invOf(t), t)} · {t.expectedDate ? formatDate(t.expectedDate) : 'no date'}</span></span>
                        <Amount value={remainingOf(investmentTxns, t)} expected tone={t.flow === 'inflow' ? 'in' : 'out'} />
                      </button>
                    </li>
                  ))}
                  {l.items.length > 5 && <li className="text-slate-400">+{l.items.length - 5} more on the schedule</li>}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

interface RegRow { id: string; inv: InvestmentRecord; name: string; cat: CategoryDef; party: string; cls: InvestmentClassification; p: Position; due?: string; maturity?: string; status: InvestmentStatus }

const Register: React.FC<{ onOpen: (id: string) => void; actions: React.ReactNode }> = ({ onOpen, actions }) => {
  const { investments, investmentTxns } = useERP();
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const rows: RegRow[] = useMemo(() => applyFilters(investments, f).map(i => {
    const p = positionOf(i, investmentTxns);
    return { id: i.id, inv: i, name: i.name, cat: categoryOf(i), party: i.companyOrOrg || i.institutionName || '', cls: classificationOf(i), p, due: p.nextDue?.date, maturity: i.maturityDate, status: i.status };
  }), [investments, investmentTxns, f]);

  const columns: Column<RegRow>[] = [
    { header: 'Investment ID', accessor: 'id', sortable: true, render: (_v, r) => <span className="font-mono font-bold text-slate-900">{r.id}</span> },
    { header: 'Investment', accessor: 'name', sortable: true, render: (_v, r) => <span className="font-semibold text-slate-900">{r.name}</span> },
    { header: 'Category', render: (_v, r) => <CategoryBadge cat={r.cat} /> },
    { header: 'Institution / Counterparty', accessor: 'party', sortable: true },
    { header: 'Classification', render: (_v, r) => <ClassBadge cls={r.cls} /> },
    { header: 'Initial', className: 'text-right', render: (_v, r) => <Amount value={r.p.invested} /> },
    { header: 'Additional', className: 'text-right', render: (_v, r) => <Amount value={r.p.additional} tone={r.p.additional ? undefined : 'muted'} /> },
    { header: 'Total Invested', className: 'text-right', render: (_v, r) => <Amount value={r.p.totalInvested} bold /> },
    { header: 'Total Received', className: 'text-right', render: (_v, r) => <Amount value={r.p.received} tone="in" /> },
    { header: 'Current Valuation', className: 'text-right', render: (_v, r) => <Amount value={r.p.valuation} /> },
    { header: 'Next Due', accessor: 'due', sortable: true, render: (_v, r) => r.p.nextDue ? <span className="whitespace-nowrap">{formatDate(r.p.nextDue.date)}<span className="block text-[10px] text-slate-400">{r.p.nextDue.label}</span></span> : '—' },
    { header: 'Maturity', accessor: 'maturity', sortable: true, render: (_v, r) => <span className="whitespace-nowrap">{r.maturity ? formatDate(r.maturity) : '—'}</span> },
    { header: 'Status', accessor: 'status', render: (_v, r) => <InvStatusPill status={r.status} /> },
    { header: 'Actions', className: 'text-right', render: (_v, r) => <button type="button" onClick={e => { e.stopPropagation(); onOpen(r.id); }} className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:border-emerald-300 hover:text-emerald-700">Open</button> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Investment Register" subtitle="Every investment in one place. Open a row for its ledger, schedule and documents." breadcrumbs={[{ label: 'Business Modules' }, { label: 'Investments' }, { label: 'Investment Register' }]} actions={actions} />
      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={r => r.id}
        compact
        printable
        printTitle="Investment Register"
        exportFileName="investment_register"
        onRowClick={r => onOpen(r.id)}
        searchPlaceholder="Search ID, name, counterparty..."
        searchFilter={(r, q) => `${r.id} ${r.name} ${r.party} ${r.cat.label}`.toLowerCase().includes(q.toLowerCase())}
        emptyTitle="No investments match"
        emptySubtitle="Change the filters or create a new investment."
        filterComponent={<FilterBar f={f} set={setF} party={false} />}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// Schedule & reminders (all investments)
// ---------------------------------------------------------------------------

const SchedulePage: React.FC<{ onOpen: (id: string) => void }> = ({ onOpen }) => {
  const { investments, investmentTxns, investmentReminderDays, setInvestmentReminderDays, cancelInvestmentEntry } = useERP();
  const [win, setWin] = useState('30');
  const [dir, setDir] = useState('all');
  const [category, setCategory] = useState('all');
  const [maturities, setMaturities] = useState(false);
  const [record, setRecord] = useState<InvestmentTxn | null>(null);
  const [cancel, setCancel] = useState<InvestmentTxn | null>(null);
  const [custom, setCustom] = useState(String(investmentReminderDays));
  const toast = useToast();

  const live = investments.filter(i => !['closed', 'cancelled', 'draft'].includes(i.status));
  const invOf = (t: InvestmentTxn) => live.find(i => i.id === t.investmentId);
  const rows = investmentTxns
    .filter(t => isOpenExpectation(t) && invOf(t))
    .filter(t => {
      const inv = invOf(t)!;
      const d = t.expectedDate ? daysUntil(t.expectedDate) : undefined;
      if (win === 'overdue' && !(d !== undefined && d < 0)) return false;
      if (win !== 'overdue' && win !== 'all' && !(d !== undefined && d <= Number(win))) return false;
      if (dir === 'payments' && t.flow !== 'outflow') return false;
      if (dir === 'receipts' && t.flow !== 'inflow') return false;
      if (dir === 'events' && t.flow !== 'non_cash') return false;
      if (category !== 'all' && categoryOf(inv).id !== category) return false;
      if (maturities && txnTypeOf(categoryOf(inv), t.type).kind !== 'return') return false;
      return true;
    })
    .sort((a, b) => (a.expectedDate || '9999').localeCompare(b.expectedDate || '9999'));

  const leadOptions = [0, 1, 3, 7, 15];
  return (
    <div className="space-y-5">
      <PageHeader title="Investment Schedule" subtitle="Every expected payment, receipt, maturity and event across all investments." breadcrumbs={[{ label: 'Business Modules' }, { label: 'Investments' }, { label: 'Schedule' }]} />

      <section className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-3 text-xs" aria-labelledby="rem">
        <BellRing className="w-4 h-4 text-emerald-700" aria-hidden />
        <h3 id="rem" className="font-bold text-slate-900">Reminders</h3>
        <span className="text-slate-500">Notify in the notification panel</span>
        <div className="flex rounded-lg border border-slate-200 overflow-hidden" role="group" aria-label="Default reminder interval">
          {leadOptions.map(d => (
            <button key={d} type="button" aria-pressed={investmentReminderDays === d} onClick={() => { setInvestmentReminderDays(d); setCustom(String(d)); }}
              className={`px-2.5 py-1.5 font-semibold border-r last:border-r-0 border-slate-200 ${investmentReminderDays === d ? 'bg-emerald-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
              {d === 0 ? 'On due date' : `${d} day${d > 1 ? 's' : ''} before`}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1 text-slate-600">Custom
          <input type="number" min={0} value={custom} onChange={e => setCustom(e.target.value)} onBlur={() => Number(custom) >= 0 && setInvestmentReminderDays(Number(custom))} className={`${filterCls} w-16 font-mono`} aria-label="Custom days before" /> days
        </label>
        <span className="text-[11px] text-slate-400">Overdue items are alerted once. A per-investment setting overrides this default.</span>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Window" value={win} onChange={e => setWin(e.target.value)} className={filterCls}>
          <option value="overdue">Overdue only</option>
          <option value="7">Due within 7 days (incl. overdue)</option>
          <option value="30">Within 30 days (incl. overdue)</option>
          <option value="60">Within 60 days (incl. overdue)</option>
          <option value="90">Within 90 days (incl. overdue)</option>
          <option value="all">Everything scheduled</option>
        </select>
        <select aria-label="Direction" value={dir} onChange={e => setDir(e.target.value)} className={filterCls}>
          <option value="all">Payments, receipts and events</option>
          <option value="payments">Payments only</option>
          <option value="receipts">Receipts only</option>
          <option value="events">Events only (auctions, renewals)</option>
        </select>
        <select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)} className={filterCls}>
          <option value="all">All categories</option>
          {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"><input type="checkbox" checked={maturities} onChange={e => setMaturities(e.target.checked)} className="accent-emerald-600" />Maturities & redemptions only</label>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[880px] text-xs">
          <thead className={head}>
            <tr>
              <th className={`${th} text-left`}>Due date</th><th className={`${th} text-left`}>Investment</th><th className={`${th} text-left`}>Entry</th>
              <th className={`${th} text-right`}>Expected</th><th className={`${th} text-left`}>Status</th><th className={`${th} text-left`}>Reminder</th><th className={th}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">Nothing scheduled in this view.</td></tr>}
            {rows.map(t => {
              const inv = invOf(t)!;
              const lead = inv.reminderDays ?? investmentReminderDays;
              return (
                <tr key={t.id}>
                  <td className="px-3 py-2 whitespace-nowrap font-semibold">{t.expectedDate ? formatDate(t.expectedDate) : '—'}</td>
                  <td className="px-3 py-2"><button type="button" onClick={() => onOpen(inv.id)} className="text-left font-semibold text-slate-900 hover:text-emerald-700 hover:underline">{inv.name}</button><span className="block text-[10px] text-slate-400">{inv.id} · <ClassBadge cls={inv.classification} /></span></td>
                  <td className="px-3 py-2">{txnLabel(inv, t)}{t.installmentNo ? <span className="text-slate-400"> · #{t.installmentNo}</span> : ''}</td>
                  <td className="px-3 py-2 text-right">{t.flow === 'non_cash' ? '—' : <Amount value={remainingOf(investmentTxns, t)} expected tone={t.flow === 'inflow' ? 'in' : 'out'} />}</td>
                  <td className="px-3 py-2"><StatePill state={scheduleState(t)} /></td>
                  <td className="px-3 py-2 text-slate-500">{lead === 0 ? 'On the day' : `${lead} day${lead > 1 ? 's' : ''} before`}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap space-x-2">
                    <button type="button" onClick={() => setRecord(t)} className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold">Record</button>
                    <button type="button" onClick={() => setCancel(t)} className="text-[11px] font-semibold text-slate-500 hover:text-rose-600">Cancel</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {record && <EntryModal inv={invOf(record)!} preset={{ against: record }} onClose={() => setRecord(null)} onDone={m => { setRecord(null); toast.show(m); }} />}
      {cancel && (
        <ReasonModal title="Cancel expected entry" confirmLabel="Cancel Entry" danger onClose={() => setCancel(null)}
          description={`${txnLabel(invOf(cancel)!, cancel)} on ${cancel.expectedDate || '—'} will be removed from the schedule. No money moves.`}
          onConfirm={r => { const res = cancelInvestmentEntry(cancel.id, r); if (res.ok) { setCancel(null); toast.show('Entry cancelled.'); } return res; }} />
      )}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

interface Report { columns: { key: string; label: string; money?: boolean; expected?: boolean }[]; rows: Record<string, string | number>[]; note?: string }

const REPORTS = [
  'Consolidated Investment Statement', 'Category-wise Investment Report', 'Accounted Investment Report', 'Non-accounted Investment Report',
  'Transaction History', 'Investment Income Report', 'Expenses Report', 'Upcoming Payments Report', 'Expected Receipts Report',
  'Maturity Report', 'Investment Valuation Report', 'Realized Gain / Loss Report',
] as const;

const ReportsView: React.FC = () => {
  const { investments, investmentTxns } = useERP();
  const [name, setName] = useState<(typeof REPORTS)[number]>(REPORTS[0]);
  const [f, setF] = useState<Filters>(NO_FILTERS);

  const report: Report = useMemo(() => {
    const base = applyFilters(investments, { ...f, from: '', to: '' }).filter(i => i.status !== 'cancelled');
    const inRange = (d?: string) => (!f.from || (d || '') >= f.from) && (!f.to || (d || '') <= f.to);
    const ids = new Set(base.map(i => i.id));
    const inv = (id: string) => investments.find(i => i.id === id)!;
    const statement = (list: InvestmentRecord[]): Report => ({
      columns: [
        { key: 'id', label: 'Investment ID' }, { key: 'name', label: 'Investment' }, { key: 'category', label: 'Category' }, { key: 'cls', label: 'Classification' },
        { key: 'party', label: 'Counterparty' }, { key: 'invested', label: 'Total invested', money: true }, { key: 'received', label: 'Total received', money: true },
        { key: 'expenses', label: 'Expenses', money: true }, { key: 'outstanding', label: 'Principal outstanding', money: true }, { key: 'valuation', label: 'Current valuation', money: true }, { key: 'status', label: 'Status' },
      ],
      rows: list.map(i => { const p = positionOf(i, investmentTxns); return { id: i.id, name: i.name, category: categoryOf(i).label, cls: classificationOf(i) === 'accounted' ? 'Accounted' : 'Tracking only', party: i.companyOrOrg || '', invested: p.totalInvested, received: p.received, expenses: p.expenses, outstanding: p.principalOutstanding, valuation: p.valuation ?? '', status: STATUS_LABEL[i.status] }; }),
      note: 'Totals use actual recorded transactions. Valuation is blank where none has been recorded.',
    });
    const txnReport = (pick: (t: InvestmentTxn, kind: string) => boolean, expected = false): Report => ({
      columns: [
        { key: 'date', label: expected ? 'Expected date' : 'Date' }, { key: 'id', label: 'Entry' }, { key: 'inv', label: 'Investment' }, { key: 'cls', label: 'Classification' },
        { key: 'type', label: 'Type' }, { key: 'flow', label: 'Direction' }, { key: 'amount', label: expected ? 'Expected amount' : 'Amount', money: true, expected }, { key: 'status', label: 'Status' }, { key: 'ref', label: 'Reference' },
      ],
      rows: investmentTxns
        .filter(t => ids.has(t.investmentId) && pick(t, txnTypeOf(categoryOf(inv(t.investmentId)), t.type).kind) && inRange(expected ? t.expectedDate : t.settledDate))
        .sort((a, b) => ((expected ? a.expectedDate : a.settledDate) || '').localeCompare((expected ? b.expectedDate : b.settledDate) || ''))
        .map(t => ({
          date: (expected ? t.expectedDate : t.settledDate) || '', id: t.id, inv: `${t.investmentId} · ${inv(t.investmentId).name}`,
          cls: classificationOf(inv(t.investmentId)) === 'accounted' ? 'Accounted' : 'Tracking only', type: txnLabel(inv(t.investmentId), t),
          flow: t.flow === 'inflow' ? 'Inflow' : t.flow === 'outflow' ? 'Outflow' : 'Non-cash', amount: expected ? remainingOf(investmentTxns, t) : t.amount,
          status: expected ? scheduleState(t) : t.postedToBooks ? 'Actual · posted' : 'Actual', ref: t.reference || '',
        })),
      note: expected ? 'Expected amounts: not yet paid or received.' : 'Actual recorded transactions only.',
    });
    switch (name) {
      case 'Consolidated Investment Statement': return statement(base);
      case 'Accounted Investment Report': return statement(base.filter(i => classificationOf(i) === 'accounted'));
      case 'Non-accounted Investment Report': return { ...statement(base.filter(i => classificationOf(i) === 'non_accounted')), note: 'Tracking-only investments: never posted to the company books.' };
      case 'Category-wise Investment Report': return {
        columns: [{ key: 'category', label: 'Category' }, { key: 'cls', label: 'Classification' }, { key: 'count', label: 'Investments' }, { key: 'invested', label: 'Total invested', money: true }, { key: 'received', label: 'Total received', money: true }, { key: 'outstanding', label: 'Principal outstanding', money: true }, { key: 'valuation', label: 'Valuation (valued only)', money: true }],
        rows: CATEGORIES.flatMap(c => (['accounted', 'non_accounted'] as const).map(cls => {
          const xs = base.filter(i => categoryOf(i).id === c.id && classificationOf(i) === cls).map(i => ({ i, p: positionOf(i, investmentTxns) }));
          const t = totals(xs);
          return { category: c.label, cls: cls === 'accounted' ? 'Accounted' : 'Tracking only', count: xs.length, invested: t.invested + t.additional, received: t.income + t.returns, outstanding: t.outstanding, valuation: t.valuedCount ? t.valuation : '' };
        })).filter(r => r.count > 0),
      };
      case 'Transaction History': return txnReport(t => isActual(t) || t.status === 'reversed');
      case 'Investment Income Report': return txnReport((t, k) => isActual(t) && k === 'income');
      case 'Expenses Report': return txnReport((t, k) => isActual(t) && k === 'expense');
      case 'Upcoming Payments Report': return txnReport(t => isOpenExpectation(t) && t.flow === 'outflow', true);
      case 'Expected Receipts Report': return txnReport(t => isOpenExpectation(t) && t.flow === 'inflow', true);
      case 'Maturity Report': return {
        columns: [{ key: 'date', label: 'Maturity date' }, { key: 'id', label: 'Investment ID' }, { key: 'name', label: 'Investment' }, { key: 'cls', label: 'Classification' }, { key: 'principal', label: 'Principal outstanding', money: true }, { key: 'expected', label: 'Expected at maturity', money: true, expected: true }, { key: 'days', label: 'Days left' }],
        rows: base.filter(i => i.maturityDate && inRange(i.maturityDate) && !['closed', 'matured'].includes(i.status)).sort((a, b) => a.maturityDate!.localeCompare(b.maturityDate!)).map(i => {
          const p = positionOf(i, investmentTxns);
          const atMaturity = investmentTxns.filter(t => t.investmentId === i.id && isOpenExpectation(t) && t.flow === 'inflow' && t.expectedDate === i.maturityDate).reduce((s, t) => s + remainingOf(investmentTxns, t), 0);
          return { date: i.maturityDate!, id: i.id, name: i.name, cls: classificationOf(i) === 'accounted' ? 'Accounted' : 'Tracking only', principal: p.principalOutstanding, expected: atMaturity || '', days: daysUntil(i.maturityDate!) };
        }),
      };
      case 'Investment Valuation Report': return {
        columns: [{ key: 'id', label: 'Investment ID' }, { key: 'name', label: 'Investment' }, { key: 'category', label: 'Category' }, { key: 'cost', label: 'Cost of holding', money: true }, { key: 'valuation', label: 'Current valuation', money: true }, { key: 'asOf', label: 'Valued as of' }, { key: 'unrealized', label: 'Unrealized gain / loss', money: true }],
        rows: base.map(i => ({ i, p: positionOf(i, investmentTxns) })).filter(x => x.p.valuation !== undefined).map(({ i, p }) => ({ id: i.id, name: i.name, category: categoryOf(i).label, cost: p.principalOutstanding, valuation: p.valuation!, asOf: p.valuationDate || '', unrealized: p.unrealized ?? '' })),
        note: 'Only investments with a recorded valuation. Valuation updates are not cash.',
      };
      case 'Realized Gain / Loss Report': return {
        columns: [{ key: 'id', label: 'Investment ID' }, { key: 'name', label: 'Investment' }, { key: 'category', label: 'Category' }, { key: 'cls', label: 'Classification' }, { key: 'income', label: 'Income received', money: true }, { key: 'realized', label: 'Realized gain / loss', money: true }],
        rows: base.map(i => ({ i, p: positionOf(i, investmentTxns) })).filter(x => x.p.realized !== 0 || x.p.income > 0).map(({ i, p }) => ({ id: i.id, name: i.name, category: categoryOf(i).label, cls: classificationOf(i) === 'accounted' ? 'Accounted' : 'Tracking only', income: p.income, realized: p.realized })),
        note: 'Unit holdings use the average-cost method; other investments realize on maturity or closure.',
      };
    }
  }, [name, f, investments, investmentTxns]);

  const exportCsv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [report.columns.map(c => esc(c.label)).join(','), ...report.rows.map(r => report.columns.map(c => esc(r[c.key] ?? '')).join(','))];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `investment_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sumOf = (k: string) => report.rows.reduce((s, r) => s + (typeof r[k] === 'number' ? (r[k] as number) : 0), 0);

  return (
    <div className="space-y-5">
      <PageHeader title="Investment Reports" subtitle="Built from recorded transactions. Expected values are marked." breadcrumbs={[{ label: 'Business Modules' }, { label: 'Investments' }, { label: 'Reports' }]}
        actions={<>
          <button type="button" className={secondaryBtn} onClick={() => window.print()}><Printer className="w-4 h-4" /><span>Print</span></button>
          <button type="button" className={primaryBtn} onClick={exportCsv}><Download className="w-4 h-4" /><span>Export CSV</span></button>
        </>}
      />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Report" value={name} onChange={e => setName(e.target.value as typeof name)} className={`${filterCls} font-semibold`}>
          {REPORTS.map(r => <option key={r}>{r}</option>)}
        </select>
        <FilterBar f={f} set={setF} party />
      </div>
      <section className="bg-white rounded-xl border border-slate-200 overflow-x-auto" aria-labelledby="rep">
        <div className="px-4 py-3 border-b border-slate-100">
          <h3 id="rep" className="text-sm font-bold text-slate-900">{name}</h3>
          {report.note && <p className="text-[11px] text-slate-500">{report.note}</p>}
        </div>
        <table className="w-full min-w-[760px] text-xs">
          <thead className={head}><tr>{report.columns.map(c => <th key={c.key} className={`${th} ${c.money ? 'text-right' : 'text-left'}`}>{c.label}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {report.rows.length === 0 && <tr><td colSpan={report.columns.length} className="px-3 py-8 text-center text-slate-400">No records for these filters.</td></tr>}
            {report.rows.map((r, i) => (
              <tr key={i}>{report.columns.map(c => (
                <td key={c.key} className={`px-3 py-2 ${c.money ? 'text-right' : ''}`}>
                  {c.money ? (r[c.key] === '' ? <span className="text-slate-300">—</span> : <Amount value={Number(r[c.key])} expected={c.expected} />)
                    : c.key === 'date' || c.key === 'asOf' ? (r[c.key] ? formatDate(String(r[c.key])) : '—') : String(r[c.key] ?? '')}
                </td>
              ))}</tr>
            ))}
          </tbody>
          {report.rows.length > 0 && report.columns.some(c => c.money) && (
            <tfoot className="bg-slate-50 font-semibold">
              <tr>{report.columns.map((c, i) => <td key={c.key} className={`px-3 py-2 ${c.money ? 'text-right' : ''}`}>{i === 0 ? 'Total' : c.money ? <Amount value={sumOf(c.key)} expected={c.expected} bold /> : ''}</td>)}</tr>
            </tfoot>
          )}
        </table>
      </section>
      <p className="text-[11px] text-slate-400">Totals across accounted and tracking-only rows are shown together only where each row carries its classification.</p>
    </div>
  );
};

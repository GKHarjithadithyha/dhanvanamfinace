import React, { useMemo, useState } from 'react';
import { ArrowLeft, Banknote, ChevronDown, ChevronRight, FilePlus2, LineChart, Pencil, Play, Plus, Repeat2, Shuffle, Undo2, XCircle, Archive } from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { PageHeader } from '../../components/common/PageHeader';
import { Tabs } from '../../components/common/Tabs';
import { StatCard } from '../../components/common/StatCard';
import { Modal } from '../../components/common/Modal';
import { formatDate } from '../../utils/formatters';
import { InvestmentClassification, InvestmentRecord, InvestmentTxn } from '../../types';
import { FilePicker } from '../rental/rentalUi';
import { categoryOf, txnTypeOf } from './investCategories';
import { ChitRow, chitRows, isActual, isOpenExpectation, positionOf, remainingOf, scheduleState, settledAgainst, txnLabel } from './investCalc';
import {
  Amount, CategoryBadge, ClassBadge, EntryModal, EntryPreset, Field, FieldGrid, FormError, FormValues, InvStatusPill, Pill, ReasonModal, StatePill,
  inputCls, inr, primaryBtn, resolveValues, secondaryBtn, useToast,
} from './investUi';

type Navigate = (tabId: string, subTabId?: string) => void;

const th = 'px-3 py-2 font-semibold whitespace-nowrap';
const head = 'bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500';

export const InvestmentDetail: React.FC<{ id: string; onNavigate?: Navigate }> = ({ id, onNavigate }) => {
  const { investments, investmentTxns, setInvestmentStatus, cancelInvestmentEntry, reverseInvestmentEntry, changeInvestmentClassification, userRole } = useERP();
  const inv = investments.find(i => i.id === id);
  const [tab, setTab] = useState('overview');
  const [entry, setEntry] = useState<EntryPreset | null>(null);
  const [reason, setReason] = useState<null | { kind: 'cancel' | 'reverse'; txn: InvestmentTxn } | { kind: 'close' | 'cancel_inv' | 'classify' }>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [newClass, setNewClass] = useState<InvestmentClassification>('accounted');
  const toast = useToast();

  const back = () => onNavigate?.('investment', 'investment_register');
  if (!inv) {
    return (
      <div className="space-y-4">
        <PageHeader title="Investment not found" subtitle={`No investment with ID ${id}.`} breadcrumbs={[{ label: 'Business Modules' }, { label: 'Investments' }]} />
        <button type="button" className={secondaryBtn} onClick={back}><ArrowLeft className="w-4 h-4" /><span>Back to Register</span></button>
      </div>
    );
  }

  const cat = categoryOf(inv);
  const own = investmentTxns.filter(t => t.investmentId === inv.id);
  const pos = positionOf(inv, investmentTxns);
  const open = ['active', 'partially_realized', 'matured', 'upcoming'].includes(inv.status);
  const canValue = cat.txnTypes.some(t => t.kind === 'valuation');
  const isAdmin = userRole === 'admin';

  const actions = (
    <>
      {(inv.status === 'draft' || inv.status === 'upcoming') && (
        <button type="button" className={primaryBtn} onClick={() => { const r = setInvestmentStatus(inv.id, 'active'); toast.show(r.ok ? 'Investment activated. Record the opening payment from the Schedule tab.' : r.message || ''); }}>
          <Play className="w-4 h-4" /><span>Activate</span>
        </button>
      )}
      {open && inv.status !== 'upcoming' && (
        <>
          <button type="button" className={primaryBtn} onClick={() => setEntry({})}><Plus className="w-4 h-4" /><span>Add Transaction</span></button>
          {canValue && <button type="button" className={secondaryBtn} onClick={() => setEntry({ valuation: true })}><LineChart className="w-4 h-4" /><span>Update Valuation</span></button>}
        </>
      )}
      {inv.status !== 'closed' && inv.status !== 'cancelled' && <button type="button" className={secondaryBtn} onClick={() => setEditOpen(true)}><Pencil className="w-4 h-4" /><span>Edit</span></button>}
      {isAdmin && inv.status !== 'closed' && inv.status !== 'cancelled' && (
        <button type="button" className={secondaryBtn} onClick={() => { setNewClass(inv.classification === 'non_accounted' ? 'accounted' : 'non_accounted'); setReason({ kind: 'classify' }); }}><Shuffle className="w-4 h-4" /><span>Classification</span></button>
      )}
      {['active', 'partially_realized', 'matured'].includes(inv.status) && <button type="button" className={secondaryBtn} onClick={() => setReason({ kind: 'close' })}><Archive className="w-4 h-4" /><span>Close</span></button>}
      {(inv.status === 'draft' || inv.status === 'upcoming') && <button type="button" className={secondaryBtn} onClick={() => setReason({ kind: 'cancel_inv' })}><XCircle className="w-4 h-4" /><span>Cancel</span></button>}
    </>
  );

  const kpis: [string, number | undefined, string][] = [
    ['Total invested', pos.totalInvested, pos.additional ? `incl. ${inr(pos.additional)} additional` : 'Capital paid in'],
    ['Total received', pos.received, `Income ${inr(pos.income)} · returned ${inr(pos.returns)}`],
    ['Current valuation', pos.valuation, pos.valuation === undefined ? 'No valuation recorded yet' : `As of ${pos.valuationDate ? formatDate(pos.valuationDate) : '—'}`],
    ['Expected receipts', pos.expectedIn, pos.declaredIncome ? `${inr(pos.declaredIncome)} declared, not received` : 'Scheduled, not yet received'],
  ];

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'details', label: 'Investment Details' },
    { id: 'ledger', label: cat.id === 'external_chit' ? 'Monthly Chit Ledger' : 'Ledger / Transactions', count: own.filter(isActual).length },
    { id: 'schedule', label: 'Upcoming Schedule', count: own.filter(isOpenExpectation).length || undefined },
    ...(canValue || cat.units ? [{ id: 'returns', label: 'Returns & Valuation' }] : []),
    { id: 'documents', label: 'Documents' },
    { id: 'audit', label: 'Audit History' },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={inv.name}
        subtitle={`${inv.id} · ${inv.companyOrOrg || '—'}${inv.investmentDate ? ` · since ${formatDate(inv.investmentDate)}` : ''}`}
        badge={<span className="flex items-center gap-2"><InvStatusPill status={inv.status} /><ClassBadge cls={inv.classification} /></span>}
        breadcrumbs={[{ label: 'Business Modules' }, { label: 'Investments' }, { label: 'Investment Register', onClick: back }, { label: inv.id }]}
        actions={actions}
      />
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 -mt-2">
        <CategoryBadge cat={cat} />
        {pos.nextDue && <span>Next: <strong className="text-slate-800">{pos.nextDue.label}</strong> <Amount value={pos.nextDue.amount} expected /> on {formatDate(pos.nextDue.date)}</span>}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpis.map(([t, v, s]) => <StatCard key={t} title={t} value={v === undefined ? '—' : inr(v)} subtitle={s} />)}
      </div>

      <Tabs tabs={tabs} activeTab={tab} onChange={setTab} />

      {tab === 'overview' && <Overview inv={inv} />}
      {tab === 'details' && <DetailsView inv={inv} />}
      {tab === 'ledger' && (cat.id === 'external_chit'
        ? <ChitLedger inv={inv} onRecord={t => setEntry({ against: t })} onAdd={type => setEntry({ type })} canAct={open && inv.status !== 'upcoming'} onReverse={t => setReason({ kind: 'reverse', txn: t })} isAdmin={isAdmin} />
        : <Ledger inv={inv} onReverse={t => setReason({ kind: 'reverse', txn: t })} isAdmin={isAdmin} />)}
      {tab === 'schedule' && <ScheduleView inv={inv} canAct={inv.status !== 'closed' && inv.status !== 'cancelled' && inv.status !== 'draft'} onRecord={t => setEntry({ against: t })} onCancel={t => setReason({ kind: 'cancel', txn: t })} />}
      {tab === 'returns' && <ReturnsView inv={inv} />}
      {tab === 'documents' && <DocumentsView inv={inv} />}
      {tab === 'audit' && <AuditView inv={inv} />}

      {entry && <EntryModal inv={inv} preset={entry} onClose={() => setEntry(null)} onDone={m => { setEntry(null); toast.show(m); }} />}
      {editOpen && <EditModal inv={inv} onClose={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); toast.show('Investment details updated.'); }} />}

      {reason?.kind === 'cancel' && (
        <ReasonModal title="Cancel expected entry" confirmLabel="Cancel Entry" danger onClose={() => setReason(null)}
          description={settledAgainst(investmentTxns, reason.txn.id) > 0 ? `Part of ${txnLabel(inv, reason.txn)} is already settled; the remaining ${inr(remainingOf(investmentTxns, reason.txn))} will be written off.` : `${txnLabel(inv, reason.txn)} of ${inr(reason.txn.amount)} will be removed from the schedule. No money moves.`}
          onConfirm={r => { const res = cancelInvestmentEntry(reason.txn.id, r); if (res.ok) { setReason(null); toast.show('Entry cancelled.'); } return res; }} />
      )}
      {reason?.kind === 'reverse' && (
        <ReasonModal title="Reverse recorded entry" confirmLabel="Reverse Entry" danger onClose={() => setReason(null)}
          description={<>
            <p>{txnLabel(inv, reason.txn)} of {inr(reason.txn.amount)} ({reason.txn.id}) will be reversed. The original stays in the history.</p>
            {reason.txn.postedToBooks && <p className="mt-1 text-amber-700">It was posted to the company books, so a contra entry will be posted.</p>}
          </>}
          onConfirm={r => { const res = reverseInvestmentEntry(reason.txn.id, r); if (res.ok) { setReason(null); toast.show('Entry reversed.'); } return res; }} />
      )}
      {reason?.kind === 'close' && (
        <ReasonModal title="Close investment" confirmLabel="Close Investment" onClose={() => setReason(null)}
          description={`Anything still expected (${inr(pos.expectedIn)} receivable, ${inr(pos.expectedOut)} payable) will be cancelled. Record final receipts first if money is still due.`}
          onConfirm={r => { const res = setInvestmentStatus(inv.id, 'closed', r); if (res.ok) { setReason(null); toast.show('Investment closed.'); } return res; }} />
      )}
      {reason?.kind === 'cancel_inv' && (
        <ReasonModal title="Cancel investment" confirmLabel="Cancel Investment" danger onClose={() => setReason(null)}
          description="Allowed only while no payment or receipt has been recorded. Scheduled entries are cancelled."
          onConfirm={r => { const res = setInvestmentStatus(inv.id, 'cancelled', r); if (res.ok) { setReason(null); toast.show('Investment cancelled.'); } return res; }} />
      )}
      {reason?.kind === 'classify' && (
        <ReasonModal title="Change classification" confirmLabel="Change Classification" onClose={() => setReason(null)}
          description="Applies to entries recorded from now on. Existing entries keep their original posting, so nothing is posted twice."
          onConfirm={r => { const res = changeInvestmentClassification(inv.id, newClass, r); if (res.ok) { setReason(null); toast.show('Classification changed and audited.'); } return res; }}>
          <div className="flex items-center gap-2">From <ClassBadge cls={inv.classification} /> to
            <select value={newClass} onChange={e => setNewClass(e.target.value as InvestmentClassification)} className={`${inputCls} w-auto`}>
              <option value="accounted">Accounted</option>
              <option value="non_accounted">Tracking only</option>
            </select>
          </div>
        </ReasonModal>
      )}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------

const Overview: React.FC<{ inv: InvestmentRecord }> = ({ inv }) => {
  const { investmentTxns } = useERP();
  const cat = categoryOf(inv);
  const p = positionOf(inv, investmentTxns);
  const rows: [string, React.ReactNode][] = [
    ['Category', <CategoryBadge key="c" cat={cat} />],
    ['Classification', <ClassBadge key="k" cls={inv.classification} />],
    ['Counterparty / institution', inv.companyOrOrg || '—'],
    ['Owner / entity', inv.ownerEntity || '—'],
    ['Start date', inv.investmentDate ? formatDate(inv.investmentDate) : '—'],
    ['Maturity / completion', inv.maturityDate ? formatDate(inv.maturityDate) : '—'],
    ['Expected return', inv.expectedReturn !== undefined ? `${inv.expectedReturn}% p.a.` : '—'],
    ['Created', `${inv.createdBy || '—'}${inv.createdAt ? ` · ${formatDate(inv.createdAt)}` : ''}`],
  ];
  const money: [string, number | undefined, boolean?][] = [
    ['Initial investment', p.invested],
    ['Additional investment', p.additional],
    ['Expenses', p.expenses],
    ['Income received', p.income],
    ['Capital returned', p.returns],
    ['Principal outstanding', p.principalOutstanding],
    ['Expected payments (scheduled)', p.expectedOut, true],
    ['Expected receipts (scheduled / declared)', p.expectedIn, true],
  ];
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 text-xs">
      <section className="bg-white rounded-xl border border-slate-200 p-4">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Investment</h3>
        <dl className="space-y-2">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-slate-100 pb-2"><dt className="text-slate-500">{k}</dt><dd className="font-semibold text-slate-900 text-right">{v}</dd></div>)}</dl>
        {inv.remarks && <p className="mt-3 text-slate-600">{inv.remarks}</p>}
      </section>
      <section className="bg-white rounded-xl border border-slate-200 p-4">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Money position <span className="font-normal text-slate-400">(actual cash unless marked expected)</span></h3>
        <dl className="space-y-2">{money.map(([k, v, exp]) => <div key={k} className="flex justify-between gap-4 border-b border-slate-100 pb-2"><dt className="text-slate-500">{k}</dt><dd><Amount value={v} expected={exp} bold={!exp} /></dd></div>)}</dl>
      </section>
    </div>
  );
};

const DetailsView: React.FC<{ inv: InvestmentRecord }> = ({ inv }) => {
  const cat = categoryOf(inv);
  const d = inv.details || {};
  const fields = cat.fields.filter(f => d[f.key] !== undefined && d[f.key] !== '');
  return (
    <section className="bg-white rounded-xl border border-slate-200 p-4 text-xs">
      <h3 className="text-sm font-bold text-slate-900 mb-3">{cat.label} details</h3>
      {fields.length === 0 ? <p className="text-slate-400">This record was created before category details existed. Use Edit to add them.</p> : (
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-2">
          {fields.map(f => (
            <div key={f.key} className="flex justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">{f.label}</dt>
              <dd className="font-semibold text-slate-900 text-right">{f.type === 'date' ? formatDate(String(d[f.key])) : f.type === 'number' && /₹/.test(f.label) ? inr(Number(d[f.key])) : f.type === 'percent' ? `${d[f.key]}%` : String(d[f.key])}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
};

const EntryStatus: React.FC<{ t: InvestmentTxn }> = ({ t }) =>
  t.status === 'reversed' ? <Pill tone="rose">{t.reversalOf ? 'Reversal' : 'Reversed'}</Pill>
  : t.status === 'declared' ? <Pill tone="amber">Declared</Pill>
  : t.status === 'accrued' ? <Pill tone="amber">Accrued</Pill>
  : t.status === 'settled' ? <span className="flex items-center gap-1"><Pill tone="green">{t.flow === 'non_cash' ? 'Recorded' : 'Actual'}</Pill>{t.postedToBooks && <span className="text-[10px] text-emerald-700 font-semibold" title="Posted to the company Cash / Bank Book">Posted</span>}</span>
  : <StatePill state={scheduleState(t)} />;

const Ledger: React.FC<{ inv: InvestmentRecord; isAdmin: boolean; onReverse: (t: InvestmentTxn) => void }> = ({ inv, isAdmin, onReverse }) => {
  const { investmentTxns } = useERP();
  const cat = categoryOf(inv);
  const [showExpected, setShowExpected] = useState(false);
  const rows = investmentTxns
    .filter(t => t.investmentId === inv.id && (t.status === 'settled' || t.status === 'reversed' || t.status === 'declared' || t.status === 'accrued' || (showExpected && (t.status === 'scheduled' || t.status === 'partially_settled'))))
    .sort((a, b) => (a.settledDate || a.expectedDate || '').localeCompare(b.settledDate || b.expectedDate || '') || a.createdAt.localeCompare(b.createdAt));
  const sum = (f: (t: InvestmentTxn) => boolean) => rows.filter(t => t.status === 'settled' && f(t)).reduce((s, t) => s + t.amount, 0);

  return (
    <section className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-slate-500">Actual payments and receipts in solid figures; declared, accrued and scheduled amounts in <span className="italic underline decoration-dotted">italics</span>. Valuations never count as cash.</p>
        <label className="flex items-center gap-2 font-semibold text-slate-600"><input type="checkbox" checked={showExpected} onChange={e => setShowExpected(e.target.checked)} className="accent-emerald-600" />Show scheduled entries</label>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[900px]">
          <thead className={head}>
            <tr>
              <th className={`${th} text-left`}>Date</th>
              <th className={`${th} text-left`}>Entry</th>
              <th className={`${th} text-left`}>Type</th>
              {cat.ledgerColumns.map(c => <th key={c.key} className={`${th} text-right`}>{c.label}</th>)}
              <th className={`${th} text-right`}>Outflow</th>
              <th className={`${th} text-right`}>Inflow</th>
              <th className={`${th} text-right`}>Non-cash</th>
              <th className={`${th} text-left`}>Status</th>
              <th className={`${th} text-left`}>Reference</th>
              <th className={th}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && <tr><td colSpan={9 + cat.ledgerColumns.length} className="px-3 py-8 text-center text-slate-400">No transactions recorded yet. Use Add Transaction or record a scheduled entry.</td></tr>}
            {rows.map(t => {
              const exp = t.status !== 'settled' && t.status !== 'reversed';
              const muted = t.status === 'reversed';
              return (
                <tr key={t.id} className={muted ? 'text-slate-400 line-through decoration-slate-300' : ''}>
                  <td className="px-3 py-2 whitespace-nowrap">{formatDate(t.settledDate || t.expectedDate || '')}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500">{t.id}</td>
                  <td className="px-3 py-2 font-semibold text-slate-900">{txnLabel(inv, t)}{t.remarks && <p className="font-normal text-[10px] text-slate-400">{t.remarks}</p>}</td>
                  {cat.ledgerColumns.map(c => <td key={c.key} className="px-3 py-2 text-right font-mono">{t.details?.[c.key] ?? '—'}</td>)}
                  <td className="px-3 py-2 text-right">{t.flow === 'outflow' ? <Amount value={t.amount} expected={exp} tone="out" /> : ''}</td>
                  <td className="px-3 py-2 text-right">{t.flow === 'inflow' ? <Amount value={t.amount} expected={exp} tone="in" /> : ''}</td>
                  <td className="px-3 py-2 text-right">{t.flow === 'non_cash' && t.amount > 0 ? <Amount value={t.amount} tone="muted" /> : ''}</td>
                  <td className="px-3 py-2"><EntryStatus t={t} /></td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500">{t.reference || (t.mode ? t.mode.toUpperCase() : '')}</td>
                  <td className="px-3 py-2 text-right">
                    {isAdmin && t.status === 'settled' && !t.reversalOf && (
                      <button type="button" onClick={() => onReverse(t)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600" aria-label={`Reverse ${t.id}`}><Undo2 className="w-3 h-3" />Reverse</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="bg-slate-50 font-semibold">
            <tr>
              <td colSpan={3 + cat.ledgerColumns.length} className="px-3 py-2">Actual totals</td>
              <td className="px-3 py-2 text-right"><Amount value={sum(t => t.flow === 'outflow')} tone="out" bold /></td>
              <td className="px-3 py-2 text-right"><Amount value={sum(t => t.flow === 'inflow')} tone="in" bold /></td>
              <td colSpan={4} />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
};

const ChitLedger: React.FC<{ inv: InvestmentRecord; canAct: boolean; isAdmin: boolean; onRecord: (t: InvestmentTxn) => void; onAdd: (type: string) => void; onReverse: (t: InvestmentTxn) => void }> = ({ inv, canAct, isAdmin, onRecord, onAdd, onReverse }) => {
  const { investmentTxns } = useERP();
  const rows = useMemo(() => chitRows(inv, investmentTxns), [inv, investmentTxns]);
  const [openNo, setOpenNo] = useState<number | null>(null);
  const total = (f: (r: ChitRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  const won = rows.find(r => r.outcome === 'Won by company');

  return (
    <section className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-slate-500">One row per installment. Expand a month for its entries. Declared dividends and prize receivables are not cash until received.</p>
        {canAct && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondaryBtn} onClick={() => onAdd('dividend')}><Banknote className="w-3.5 h-3.5" /><span>Dividend</span></button>
            <button type="button" className={secondaryBtn} onClick={() => onAdd('auction')}><Repeat2 className="w-3.5 h-3.5" /><span>Auction Result</span></button>
          </div>
        )}
      </div>
      {won && (
        <p className="rounded-lg border border-purple-200 bg-purple-50 px-3 py-2 text-purple-900">
          Company won the auction in installment {won.no}: prize {inr(won.prizeWon || 0)}, received {inr(won.prizeReceived)}. Remaining subscriptions stay payable.
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[1100px]">
          <thead className={head}>
            <tr>
              <th className={th}><span className="sr-only">Expand</span></th>
              <th className={`${th} text-left`}>#</th>
              <th className={`${th} text-left`}>Due date</th>
              <th className={`${th} text-right`}>Subscription due</th>
              <th className={`${th} text-right`}>Paid</th>
              <th className={`${th} text-left`}>Paid on</th>
              <th className={`${th} text-left`}>Status</th>
              <th className={`${th} text-left`}>Auction</th>
              <th className={`${th} text-right`}>Dividend declared</th>
              <th className={`${th} text-right`}>Dividend received</th>
              <th className={`${th} text-right`}>Prize receivable</th>
              <th className={`${th} text-right`}>Prize received</th>
              <th className={`${th} text-right`}>Outstanding</th>
              <th className={`${th} text-right`}>Net cash flow</th>
              <th className={th}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(r => {
              const sub = r.txns.find(t => t.type === 'subscription' && isOpenExpectation(t));
              const expanded = openNo === r.no;
              return (
                <React.Fragment key={r.no}>
                  <tr className={expanded ? 'bg-emerald-50/30' : ''}>
                    <td className="px-2 py-2">
                      <button type="button" aria-expanded={expanded} aria-label={`${expanded ? 'Collapse' : 'Expand'} installment ${r.no}`} onClick={() => setOpenNo(expanded ? null : r.no)} className="p-1 rounded hover:bg-slate-100">
                        {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </button>
                    </td>
                    <td className="px-3 py-2 font-mono font-bold">{r.no}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.dueDate ? formatDate(r.dueDate) : '—'}</td>
                    <td className="px-3 py-2 text-right"><Amount value={r.due} expected /></td>
                    <td className="px-3 py-2 text-right"><Amount value={r.paid} tone={r.paid ? 'out' : 'muted'} /></td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.paidDate ? formatDate(r.paidDate) : '—'}</td>
                    <td className="px-3 py-2">{r.state === 'Not scheduled' ? '—' : <StatePill state={r.state} />}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.outcome ? <span className={r.outcome === 'Won by company' ? 'font-semibold text-purple-700' : ''}>{r.outcome}</span> : r.auctionDate ? <span className="text-slate-500">{formatDate(r.auctionDate)}</span> : '—'}</td>
                    <td className="px-3 py-2 text-right">{r.dividendDeclared ? <Amount value={r.dividendDeclared} expected /> : '—'}</td>
                    <td className="px-3 py-2 text-right">{r.dividendReceived ? <Amount value={r.dividendReceived} tone="in" /> : '—'}</td>
                    <td className="px-3 py-2 text-right">{r.prizeReceivable ? <Amount value={r.prizeReceivable} expected /> : '—'}</td>
                    <td className="px-3 py-2 text-right">{r.prizeReceived ? <Amount value={r.prizeReceived} tone="in" /> : '—'}</td>
                    <td className="px-3 py-2 text-right"><Amount value={r.outstanding} tone={r.outstanding ? 'out' : 'muted'} /></td>
                    <td className="px-3 py-2 text-right"><Amount value={r.net} tone={r.net > 0 ? 'in' : r.net < 0 ? 'out' : 'muted'} /></td>
                    <td className="px-3 py-2 text-right">
                      {canAct && sub && <button type="button" onClick={() => onRecord(sub)} className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold whitespace-nowrap">Pay</button>}
                    </td>
                  </tr>
                  {expanded && (
                    <tr>
                      <td colSpan={15} className="bg-slate-50 px-6 py-3">
                        {r.txns.length === 0 ? <p className="text-slate-400">No entries for this installment.</p> : (
                          <ul className="space-y-1.5">
                            {r.txns.map(t => (
                              <li key={t.id} className="flex flex-wrap items-center gap-3">
                                <span className="font-mono text-[10px] text-slate-400 w-36">{t.id}</span>
                                <span className="font-semibold text-slate-800 w-44">{txnLabel(inv, t)}</span>
                                <span className="w-24">{formatDate(t.settledDate || t.expectedDate || '')}</span>
                                {t.flow !== 'non_cash' ? <Amount value={t.amount} expected={t.status !== 'settled'} tone={t.flow === 'inflow' ? 'in' : 'out'} /> : <span className="text-slate-500">{t.details?.outcome ? String(t.details.outcome) : 'Event'}</span>}
                                <EntryStatus t={t} />
                                {canAct && isOpenExpectation(t) && t.type !== 'subscription' && <button type="button" onClick={() => onRecord(t)} className="text-emerald-700 font-semibold hover:underline">Record {t.flow === 'inflow' ? 'receipt' : t.flow === 'outflow' ? 'payment' : 'result'}</button>}
                                {isAdmin && t.status === 'settled' && !t.reversalOf && <button type="button" onClick={() => onReverse(t)} className="text-slate-500 hover:text-rose-600 font-semibold">Reverse</button>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
          <tfoot className="bg-slate-50 font-semibold">
            <tr>
              <td colSpan={3} className="px-3 py-2">Scheme total</td>
              <td className="px-3 py-2 text-right"><Amount value={total(r => r.due)} expected bold /></td>
              <td className="px-3 py-2 text-right"><Amount value={total(r => r.paid)} bold /></td>
              <td colSpan={3} />
              <td className="px-3 py-2 text-right"><Amount value={total(r => r.dividendDeclared)} expected /></td>
              <td className="px-3 py-2 text-right"><Amount value={total(r => r.dividendReceived)} tone="in" bold /></td>
              <td className="px-3 py-2 text-right"><Amount value={total(r => r.prizeReceivable)} expected /></td>
              <td className="px-3 py-2 text-right"><Amount value={total(r => r.prizeReceived)} tone="in" bold /></td>
              <td className="px-3 py-2 text-right"><Amount value={total(r => r.outstanding)} bold /></td>
              <td className="px-3 py-2 text-right"><Amount value={total(r => r.net)} bold /></td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
};

const ScheduleView: React.FC<{ inv: InvestmentRecord; canAct: boolean; onRecord: (t: InvestmentTxn) => void; onCancel: (t: InvestmentTxn) => void }> = ({ inv, canAct, onRecord, onCancel }) => {
  const { investmentTxns } = useERP();
  const [showDone, setShowDone] = useState(false);
  const rows = investmentTxns
    .filter(t => t.investmentId === inv.id && (isOpenExpectation(t) || (showDone && (t.status === 'fulfilled' || (t.status === 'cancelled' && !t.reversalOf)))))
    .sort((a, b) => (a.expectedDate || '9999').localeCompare(b.expectedDate || '9999'));
  return (
    <section className="space-y-3 text-xs">
      <label className="flex items-center gap-2 font-semibold text-slate-600 justify-end"><input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} className="accent-emerald-600" />Include settled and cancelled</label>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[760px]">
          <thead className={head}>
            <tr>
              <th className={`${th} text-left`}>Due date</th><th className={`${th} text-left`}>Entry</th><th className={`${th} text-left`}>Installment</th>
              <th className={`${th} text-right`}>Expected</th><th className={`${th} text-right`}>Settled</th><th className={`${th} text-right`}>Remaining</th>
              <th className={`${th} text-left`}>Status</th><th className={th}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && <tr><td colSpan={8} className="px-3 py-8 text-center text-slate-400">Nothing scheduled. Expected entries you add appear here.</td></tr>}
            {rows.map(t => (
              <tr key={t.id}>
                <td className="px-3 py-2 whitespace-nowrap">{t.expectedDate ? formatDate(t.expectedDate) : '—'}</td>
                <td className="px-3 py-2 font-semibold text-slate-900">{txnLabel(inv, t)}<p className="font-mono font-normal text-[10px] text-slate-400">{t.id}</p></td>
                <td className="px-3 py-2">{t.installmentNo || '—'}</td>
                <td className="px-3 py-2 text-right">{t.flow === 'non_cash' ? '—' : <Amount value={t.amount} expected tone={t.flow === 'inflow' ? 'in' : 'out'} />}</td>
                <td className="px-3 py-2 text-right">{t.flow === 'non_cash' ? '—' : <Amount value={settledAgainst(investmentTxns, t.id)} />}</td>
                <td className="px-3 py-2 text-right">{t.flow === 'non_cash' ? '—' : <Amount value={t.status === 'cancelled' || t.status === 'fulfilled' ? 0 : remainingOf(investmentTxns, t)} bold />}</td>
                <td className="px-3 py-2"><StatePill state={scheduleState(t)} />{t.cancelReason && <p className="text-[10px] text-slate-400">{t.cancelReason}</p>}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap space-x-2">
                  {canAct && isOpenExpectation(t) && <button type="button" onClick={() => onRecord(t)} className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold">Record {t.flow === 'inflow' ? 'Receipt' : t.flow === 'outflow' ? 'Payment' : 'Result'}</button>}
                  {canAct && isOpenExpectation(t) && <button type="button" onClick={() => onCancel(t)} className="text-[11px] font-semibold text-slate-500 hover:text-rose-600">Cancel</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};

const ReturnsView: React.FC<{ inv: InvestmentRecord }> = ({ inv }) => {
  const { investmentTxns } = useERP();
  const cat = categoryOf(inv);
  const p = positionOf(inv, investmentTxns);
  const vals = investmentTxns.filter(t => t.investmentId === inv.id && t.status === 'settled' && txnTypeOf(cat, t.type).kind === 'valuation').sort((a, b) => (b.settledDate || '').localeCompare(a.settledDate || ''));
  const lines: [string, React.ReactNode][] = [
    ...(cat.units ? [
      [`${cat.units.label} held`, <span key="u" className="font-mono font-bold">{p.units ?? 0}</span>],
      [`Average cost per unit`, <Amount key="a" value={p.avgCost} />],
      [`Latest ${cat.units.priceLabel}`, <Amount key="l" value={p.latestPrice} />],
    ] as [string, React.ReactNode][] : []),
    ['Cost of current holding', <Amount key="c" value={p.principalOutstanding} bold />],
    ['Current valuation', p.valuation === undefined ? <span key="v" className="text-slate-400">Not valued — record a valuation update</span> : <Amount key="v" value={p.valuation} bold />],
    ['Unrealized gain / loss', p.unrealized === undefined ? '—' : <Amount key="ug" value={p.unrealized} tone={p.unrealized >= 0 ? 'in' : 'out'} bold />],
    ['Realized gain / loss', <Amount key="rg" value={p.realized} tone={p.realized >= 0 ? 'in' : 'out'} bold />],
    ['Income received', <Amount key="i" value={p.income} tone="in" />],
  ];
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 text-xs">
      <section className="bg-white rounded-xl border border-slate-200 p-4">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Returns</h3>
        <dl className="space-y-2">{lines.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-slate-100 pb-2"><dt className="text-slate-500">{k}</dt><dd>{v}</dd></div>)}</dl>
        <p className="mt-3 text-[11px] text-slate-400">{cat.units ? 'Realized gain uses the average-cost method.' : 'Realized gain is shown once the investment is matured or closed.'} Valuation updates are not cash.</p>
      </section>
      <section className="bg-white rounded-xl border border-slate-200 p-4">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Valuation history</h3>
        {vals.length === 0 ? <p className="text-slate-400">No valuation updates yet.</p> : (
          <ul className="divide-y divide-slate-100">
            {vals.map(v => (
              <li key={v.id} className="flex justify-between py-2">
                <span>{formatDate(String(v.details?.asOf || v.settledDate))}{v.details?.price ? ` · ${cat.units?.priceLabel} ${v.details.price}` : ''}{v.details?.basis ? ` · ${v.details.basis}` : ''}</span>
                <Amount value={v.amount} bold />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

const DocumentsView: React.FC<{ inv: InvestmentRecord }> = ({ inv }) => {
  const { documents, uploadDocument } = useERP();
  const [file, setFile] = useState<{ name: string; size: string } | null>(null);
  const [docType, setDocType] = useState('Agreement');
  const docs = documents.filter(d => d.entityType === 'investment' && d.entityId === inv.id);
  return (
    <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Document type">
          <select value={docType} onChange={e => setDocType(e.target.value)} className={inputCls}>
            {['Agreement', 'Certificate / Statement', 'Registration / Sale Deed', 'Tax Receipt', 'Valuation Report', 'Payment Proof', 'Other'].map(o => <option key={o}>{o}</option>)}
          </select>
        </Field>
        <Field label="File"><FilePicker value={file} onChange={setFile} /></Field>
        <button type="button" className={primaryBtn} disabled={!file} onClick={() => { if (!file) return; uploadDocument({ entityType: 'investment', entityId: inv.id, docType, title: docType, fileName: file.name, fileSize: file.size, module: 'Investment' }); setFile(null); }}>
          <FilePlus2 className="w-4 h-4" /><span>Upload</span>
        </button>
      </div>
      {docs.length === 0 ? <p className="text-slate-400">No documents attached.</p> : (
        <ul className="divide-y divide-slate-100">
          {docs.map(d => (
            <li key={d.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span><strong className="text-slate-900">{d.title || d.docType}</strong> · {d.fileName} <span className="text-slate-400">({d.fileSize})</span></span>
              <span className="text-slate-500">{d.uploadedBy} · {formatDate(d.uploadedAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

const AuditView: React.FC<{ inv: InvestmentRecord }> = ({ inv }) => {
  const { auditLogs } = useERP();
  const logs = auditLogs.filter(l => l.entityId === inv.id);
  return (
    <section className="bg-white rounded-xl border border-slate-200 p-4 text-xs">
      {logs.length === 0 ? <p className="text-slate-400">No audit entries.</p> : (
        <ul className="divide-y divide-slate-100">
          {logs.map(l => (
            <li key={l.id} className="py-2">
              <p className="font-semibold text-slate-900">{l.action.replace(/_/g, ' ')}</p>
              <p className="text-slate-600">{l.details}</p>
              <p className="text-[10px] text-slate-400">{l.actorName} · {new Date(l.timestamp).toLocaleString('en-IN')}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/** Edits descriptive fields only. Amounts and dates that built the ledger change through transactions. */
const EditModal: React.FC<{ inv: InvestmentRecord; onClose: () => void; onSaved: () => void }> = ({ inv, onClose, onSaved }) => {
  const { updateInvestment } = useERP();
  const cat = categoryOf(inv);
  const fields = cat.fields.filter(f => (f.type === 'text' || f.type === 'textarea') && f.key !== cat.counterpartyKey);
  const [values, setValues] = useState<FormValues>(() => Object.fromEntries(fields.map(f => [f.key, String(inv.details?.[f.key] ?? '')])));
  const [name, setName] = useState(inv.name);
  const [owner, setOwner] = useState(inv.ownerEntity || '');
  const [remarks, setRemarks] = useState(inv.remarks || '');
  const [reminder, setReminder] = useState(inv.reminderDays === undefined ? '' : String(inv.reminderDays));
  const [expectedReturn, setExpectedReturn] = useState(inv.expectedReturn === undefined ? '' : String(inv.expectedReturn));
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal isOpen onClose={onClose} title="Edit Investment" subtitle="Financial amounts and dates change only through ledger transactions." maxWidth="3xl">
      <form className="space-y-4 text-xs" onSubmit={e => {
        e.preventDefault();
        if (!name.trim()) return setError('Enter a name.');
        if (reminder !== '' && !(Number(reminder) >= 0)) return setError('Reminder days must be 0 or more.');
        updateInvestment(inv.id, {
          name: name.trim(), ownerEntity: owner.trim() || undefined, remarks: remarks.trim() || undefined,
          reminderDays: reminder === '' ? undefined : Number(reminder), expectedReturn: expectedReturn === '' ? undefined : Number(expectedReturn),
          details: { ...(inv.details || {}), ...resolveValues(fields, values) },
        });
        onSaved();
      }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Investment name" required><input value={name} onChange={e => setName(e.target.value)} className={inputCls} /></Field>
          <Field label="Owner / company entity"><input value={owner} onChange={e => setOwner(e.target.value)} className={inputCls} /></Field>
          <Field label="Expected return (% p.a.)"><input type="number" min={0} step="any" value={expectedReturn} onChange={e => setExpectedReturn(e.target.value)} className={inputCls} /></Field>
          <Field label="Remind me (days before due)"><input type="number" min={0} value={reminder} onChange={e => setReminder(e.target.value)} className={inputCls} /></Field>
        </div>
        {fields.length > 0 && <FieldGrid fields={fields} values={values} onChange={(k, v) => setValues(p => ({ ...p, [k]: v }))} idPrefix="ed" />}
        <Field label="Description / remarks"><textarea rows={2} value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} /></Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          <button type="submit" className={primaryBtn}>Save Changes</button>
        </div>
      </form>
    </Modal>
  );
};

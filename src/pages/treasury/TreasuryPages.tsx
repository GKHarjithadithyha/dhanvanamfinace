import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight, BadgeCheck, Banknote, Building2, ClipboardCheck, Download, Landmark, Plus, Scale, ShieldCheck, Wallet,
} from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { PageHeader } from '../../components/common/PageHeader';
import { DataTable, Column } from '../../components/common/DataTable';
import { formatDate } from '../../utils/formatters';
import { BankBookEntry, CashBookEntry, TransactionClassification } from '../../types';
import {
  BalanceCheck, FundTransfer, LedgerRow, MODULES, categoryOf, isOpening, moduleOf, periodSummary, r2, todayISO, transferCap, transferDone, useTreasury,
} from './treasuryStore';
import {
  AccountModal, AccountNumber, Amount, CheckModal, CheckPill, ClassBadge, Direction, EntryDrawer, Pill, TransferDrawer, TransferModal, TransferPill,
  VoucherModal, VoucherPreset, inr, maskAccount, primaryBtn, secondaryBtn, useToastMsg,
} from './treasuryUi';

type Navigate = (tabId: string, subTabId?: string) => void;
const crumbs = (label: string) => [{ label: 'Central Treasury' }, { label }];
const filterCls = 'border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500';
const th = 'px-3 py-2 font-semibold whitespace-nowrap';
const head = 'bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500';

/** Summary tile: label, figure, one line of context. Bank tiles use blue, cash tiles neutral. */
export const Tile: React.FC<{ label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'cash' | 'bank' | 'in' | 'out' | 'warn' }> = ({ label, value, hint, tone }) => (
  <div className={`rounded-xl border bg-white p-4 shadow-xs ${tone === 'bank' ? 'border-blue-200' : tone === 'warn' ? 'border-rose-200' : 'border-slate-200'}`}>
    <p className={`text-[11px] font-semibold uppercase tracking-wider ${tone === 'bank' ? 'text-blue-700' : tone === 'in' ? 'text-emerald-700' : tone === 'out' || tone === 'warn' ? 'text-rose-600' : 'text-slate-500'}`}>{label}</p>
    <p className="mt-1.5 text-xl font-bold text-slate-900">{value}</p>
    {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
  </div>
);

export const RangeFilter: React.FC<{ from: string; to: string; set: (f: string, t: string) => void }> = ({ from, to, set }) => (
  <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Date range">
    <label className="flex items-center gap-1 text-[11px] text-slate-500">From <input type="date" value={from} onChange={e => set(e.target.value, to)} className={filterCls} /></label>
    <label className="flex items-center gap-1 text-[11px] text-slate-500">To <input type="date" value={to} onChange={e => set(from, e.target.value)} className={filterCls} /></label>
    {[['Today', todayISO(), todayISO()], ['This month', `${todayISO().slice(0, 8)}01`, todayISO()], ['All time', '', '']].map(([l, f, t]) => (
      <button key={l} type="button" aria-pressed={from === f && to === t} onClick={() => set(f, t)}
        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${from === f && to === t ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>{l}</button>
    ))}
  </div>
);

export const ClassFilter: React.FC<{ value: string; set: (v: string) => void; rows: (CashBookEntry | BankBookEntry)[] }> = ({ value, set, rows }) => {
  const count = (c?: TransactionClassification) => rows.filter(r => !c || r.classification === c).length;
  const total = (c: TransactionClassification) => rows.filter(r => r.classification === c).reduce((s, r) => s + (r.direction === 'receipt' ? r.amount : -r.amount), 0);
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Classification">
      {([['all', `All Entries (${count()})`], ['accounted', `Accounted Official (${count('accounted')}) · net ${inr(total('accounted'))}`], ['non_accounted', `Non-accounted Operational (${count('non_accounted')}) · net ${inr(total('non_accounted'))}`]] as const).map(([k, l]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => set(k)}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${value === k ? (k === 'non_accounted' ? 'border-purple-400 bg-purple-50 text-purple-900' : 'border-emerald-500 bg-emerald-50 text-emerald-900') : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>{l}</button>
      ))}
    </div>
  );
};

const inRange = (d: string, from: string, to: string) => (!from || d >= from) && (!to || d <= to);

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export const TreasuryDashboard: React.FC<{ onNavigate?: Navigate }> = ({ onNavigate }) => {
  const { cashBook, bankBook, bankAccounts, auditLogs } = useERP();
  const { ledgerBalance, latestCheck, transfers, carryIn } = useTreasury();
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const [voucher, setVoucher] = useState<VoucherPreset | null>(null);
  const [modal, setModal] = useState<null | 'account' | 'actual' | 'recon' | 'transfer'>(null);
  const [drawer, setDrawer] = useState<{ e: CashBookEntry | BankBookEntry } | { t: string } | null>(null);
  const toast = useToastMsg();

  const cash = periodSummary(cashBook, from, to);
  const bankIn = bankBook.filter(b => inRange(b.date, from, to) && !isOpening(b) && b.category !== 'Bank-to-Bank Transfer');
  const credits = bankIn.filter(b => b.direction === 'receipt').reduce((s, b) => s + b.amount, 0);
  const debits = bankIn.filter(b => b.direction === 'payment').reduce((s, b) => s + b.amount, 0);
  const bankTotal = bankAccounts.reduce((s, a) => s + ledgerBalance(a.id), 0);
  const pending = transfers.filter(t => ['Requested', 'Pending Approval', 'Approved', 'Partially Approved', 'Transfer Initiated', 'Partially Completed'].includes(t.status));
  const recentCash = [...cashBook].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 5);
  const recentBank = [...bankBook].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 5);
  const audit = auditLogs.filter(l => l.module === 'Central Treasury').slice(0, 6);
  const cashCheck = latestCheck('cash');
  const label = from === to ? (from === todayISO() ? "Today's" : formatDate(from)) : 'Period';

  const actions: [string, React.ComponentType<{ className?: string }>, () => void][] = [
    ['Add Cash Entry', Banknote, () => setVoucher({ book: 'cash' })],
    ['Add Bank Entry', Landmark, () => setVoucher({ book: 'bank' })],
    ['Add Bank Account', Building2, () => setModal('account')],
    ['Record Fund Transfer', ArrowLeftRight, () => setModal('transfer')],
    ['Update Actual Balance', BadgeCheck, () => setModal('actual')],
    ['Reconcile Balance', Scale, () => setModal('recon')],
  ];

  const entryLine = (e: CashBookEntry | BankBookEntry, book: 'cash' | 'bank') => (
    <li key={e.id}>
      <button type="button" onClick={() => setDrawer({ e })} className="w-full flex items-center justify-between gap-3 rounded px-1 py-1 text-left hover:bg-slate-50">
        <span className="min-w-0"><span className="block truncate font-semibold text-slate-800">{e.partyName}</span><span className="text-[10px] text-slate-500">{formatDate(e.date)} · {categoryOf(e)}{book === 'bank' ? ` · ${(e as BankBookEntry).bankName.split(' —')[0]}` : ''}</span></span>
        <Amount value={e.direction === 'receipt' ? e.amount : -e.amount} tone={e.direction === 'receipt' ? 'in' : 'out'} signed />
      </button>
    </li>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Central Treasury" subtitle="Central cash and bank position, fund movements with business modules, and balance verification." breadcrumbs={crumbs('Dashboard')} />
      <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />

      <section aria-label="Financial summary" className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5"><Wallet className="w-3.5 h-3.5" aria-hidden />Cash position</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Tile label="Total cash in hand" value={inr(ledgerBalance('cash'))} hint={cashCheck ? <>Last count {formatDate(cashCheck.date)} · <CheckPill status={cashCheck.status} /></> : 'Not counted yet'} tone="cash" />
            <Tile label={`${label} cash receipts`} value={<Amount value={cash.receipts} tone="in" />} hint={cash.contraIn ? `+ ${inr(cash.contraIn)} withdrawn from bank` : 'Excludes bank withdrawals'} tone="in" />
            <Tile label={`${label} cash payments`} value={<Amount value={cash.payments} tone="out" />} hint={cash.contraOut ? `+ ${inr(cash.contraOut)} deposited into bank` : 'Excludes bank deposits'} tone="out" />
          </div>
        </div>
        <div className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 flex items-center gap-1.5"><Landmark className="w-3.5 h-3.5" aria-hidden />Bank position</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Tile label="Total bank balance" value={<Amount value={bankTotal} tone="bank" />} hint={`${bankAccounts.length} account(s) · ledger`} tone="bank" />
            <Tile label={`${label} bank credits`} value={<Amount value={credits} tone="in" />} hint="Excludes account-to-account" tone="bank" />
            <Tile label={`${label} bank debits`} value={<Amount value={debits} tone="out" />} hint="Excludes account-to-account" tone="bank" />
          </div>
        </div>
      </section>

      <section aria-labelledby="qa">
        <h3 id="qa" className="sr-only">Quick actions</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
          {actions.map(([l, Icon, fn]) => (
            <button key={l} type="button" onClick={fn} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs font-semibold text-slate-800 hover:border-emerald-400 hover:bg-emerald-50/40 focus:outline-hidden focus:ring-2 focus:ring-emerald-500">
              <Icon className="w-4 h-4 text-emerald-700" aria-hidden />{l}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="bank-ov" className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-x-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <h3 id="bank-ov" className="text-sm font-bold text-slate-900">Bank accounts</h3>
          <button type="button" className="text-xs font-semibold text-blue-700 hover:underline" onClick={() => onNavigate?.('bank_book')}>Open Bankbook</button>
        </div>
        <table className="w-full min-w-[760px] text-xs">
          <thead className={head}><tr>{['Bank', 'Account', 'Number', 'Recorded (ledger)', 'Actual', 'Difference', 'Last verified', 'Status'].map((h, i) => <th key={h} className={`${th} ${i >= 3 && i <= 5 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {bankAccounts.map(a => {
              const c = latestCheck(a.id);
              const ledger = ledgerBalance(a.id);
              return (
                <tr key={a.id}>
                  <td className="px-3 py-2 font-semibold text-slate-900">{a.bankName.split(' —')[0]}</td>
                  <td className="px-3 py-2">{a.accountName || a.bankName.split('— ')[1] || '—'}</td>
                  <td className="px-3 py-2"><AccountNumber number={a.accountNumber} /></td>
                  <td className="px-3 py-2 text-right"><Amount value={ledger} tone="bank" bold />{carryIn[a.id]?.amount ? <span className="block text-[10px] text-slate-400">incl. {inr(carryIn[a.id].amount)} brought forward</span> : null}</td>
                  <td className="px-3 py-2 text-right"><Amount value={c?.actual} /></td>
                  <td className="px-3 py-2 text-right">{c ? <Amount value={r2(c.actual - ledger)} tone="diff" signed /> : '—'}</td>
                  <td className="px-3 py-2">{c ? formatDate(c.date) : '—'}</td>
                  <td className="px-3 py-2">{a.status === 'active' ? <Pill tone="green">Active</Pill> : <Pill tone="slate">Inactive</Pill>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 text-xs">
        <section className="bg-white rounded-xl border border-slate-200 p-4"><h3 className="text-sm font-bold text-slate-900 mb-2">Recent cashbook</h3><ul className="space-y-1">{recentCash.map(e => entryLine(e, 'cash'))}</ul></section>
        <section className="bg-white rounded-xl border border-slate-200 p-4"><h3 className="text-sm font-bold text-slate-900 mb-2">Recent bankbook</h3><ul className="space-y-1">{recentBank.map(e => entryLine(e, 'bank'))}</ul></section>
        <section className="bg-white rounded-xl border border-slate-200 p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-2">Pending transfers <span className="font-normal text-slate-400">({pending.length})</span></h3>
          {pending.length === 0 ? <p className="text-slate-400">No transfers awaiting action.</p> : (
            <ul className="space-y-1">{pending.slice(0, 5).map(t => (
              <li key={t.id}><button type="button" onClick={() => setDrawer({ t: t.id })} className="w-full flex items-center justify-between gap-2 rounded px-1 py-1 text-left hover:bg-slate-50">
                <span><span className="font-mono font-semibold text-slate-800">{t.id}</span><span className="block text-[10px] text-slate-500">{t.direction === 'incoming' ? `${t.module} → Central` : `Central → ${t.module}`}</span></span>
                <span className="text-right"><Amount value={t.requested} /><span className="block"><TransferPill status={t.status} /></span></span>
              </button></li>
            ))}</ul>
          )}
          <h3 className="text-sm font-bold text-slate-900 mt-4 mb-2">Recent transfers</h3>
          {transfers.length === 0 ? <p className="text-slate-400">No fund transfers yet.</p> : <ul className="space-y-1">{transfers.slice(0, 3).map(t => <li key={t.id} className="flex justify-between"><span className="font-mono">{t.id}</span><TransferPill status={t.status} /></li>)}</ul>}
        </section>
      </div>

      <section className="bg-white rounded-xl border border-slate-200 p-4 text-xs">
        <div className="flex items-center justify-between mb-2"><h3 className="text-sm font-bold text-slate-900">Recent audit activity</h3><button type="button" className="text-xs font-semibold text-emerald-700 hover:underline" onClick={() => onNavigate?.('treasury_audit')}>Open Audit Trail</button></div>
        {audit.length === 0 ? <p className="text-slate-400">No treasury activity recorded yet.</p> : (
          <ul className="divide-y divide-slate-100">{audit.map(l => <li key={l.id} className="py-1.5 flex flex-wrap justify-between gap-2"><span><strong>{l.action.replace(/_/g, ' ')}</strong> · {l.entityId}</span><span className="text-slate-500">{l.actorName} · {new Date(l.timestamp).toLocaleString('en-IN')}</span></li>)}</ul>
        )}
      </section>

      {voucher && <VoucherModal preset={voucher} onClose={() => setVoucher(null)} onDone={m => { setVoucher(null); toast.ok(m); }} />}
      {modal === 'account' && <AccountModal onClose={() => setModal(null)} onDone={m => { setModal(null); toast.ok(m); }} />}
      {(modal === 'actual' || modal === 'recon') && <CheckModal kind={modal === 'actual' ? 'actual_balance' : 'reconciliation'} onClose={() => setModal(null)} onDone={(m, w) => { setModal(null); w ? toast.warn(m) : toast.ok(m); }} />}
      {modal === 'transfer' && <TransferModal onClose={() => setModal(null)} onDone={(m, id) => { setModal(null); toast.ok(m); setDrawer({ t: id }); }} />}
      {drawer && 'e' in drawer && <EntryDrawer entry={drawer.e} onClose={() => setDrawer(null)} onDone={m => { setDrawer(null); toast.ok(m); }} />}
      {drawer && 't' in drawer && <TransferDrawer id={drawer.t} onClose={() => setDrawer(null)} onDone={toast.ok} />}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Cashbook
// ---------------------------------------------------------------------------

interface CashRow { id: string; row: LedgerRow<CashBookEntry> }

export const CentralCashbook: React.FC = () => {
  const { cashBook } = useERP();
  const { cashRows, latestCheck } = useTreasury();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cls, setCls] = useState('all');
  const [category, setCategory] = useState('all');
  const [module, setModule] = useState('all');
  const [voucher, setVoucher] = useState(false);
  const [count, setCount] = useState(false);
  const [open, setOpen] = useState<LedgerRow<CashBookEntry> | null>(null);
  const toast = useToastMsg();

  const s = periodSummary(cashBook, from, to);
  const check = latestCheck('cash');
  const scoped = cashRows.filter(r => inRange(r.entry.date, from, to));
  const rows: CashRow[] = scoped
    .filter(r => (cls === 'all' || r.entry.classification === cls) && (category === 'all' || categoryOf(r.entry) === category) && (module === 'all' || moduleOf(r.entry) === module))
    .map(r => ({ id: r.entry.id, row: r }))
    .reverse();
  const categories = [...new Set(cashRows.map(r => categoryOf(r.entry)))];

  const columns: Column<CashRow>[] = [
    { header: 'Entry ID', render: (_v, r) => <span className="font-mono text-[11px] text-slate-600">{r.row.entry.id}</span> },
    { header: 'Date', render: (_v, r) => <span className="whitespace-nowrap">{formatDate(r.row.entry.date)}</span> },
    { header: 'Party / Source', render: (_v, r) => <span className="font-semibold text-slate-900">{r.row.entry.partyName}</span> },
    { header: 'Description', render: (_v, r) => <span className="text-slate-600">{r.row.entry.purpose || r.row.entry.remarks || '—'}</span> },
    { header: 'Type', render: (_v, r) => <span><Direction d={r.row.entry.direction} book="cash" /><span className="block text-[10px] text-slate-400">{categoryOf(r.row.entry)}</span></span> },
    { header: 'Module', render: (_v, r) => moduleOf(r.row.entry) || '—' },
    { header: 'Classification', render: (_v, r) => <ClassBadge cls={r.row.entry.classification} /> },
    { header: 'Receipt', className: 'text-right', render: (_v, r) => (r.row.entry.direction === 'receipt' ? <Amount value={r.row.entry.amount} tone="in" /> : '') },
    { header: 'Payment', className: 'text-right', render: (_v, r) => (r.row.entry.direction === 'payment' ? <Amount value={r.row.entry.amount} tone="out" /> : '') },
    { header: 'Running Cash', className: 'text-right', render: (_v, r) => <Amount value={r.row.running} bold /> },
    { header: 'Actions', className: 'text-right', render: (_v, r) => <button type="button" onClick={e => { e.stopPropagation(); setOpen(r.row); }} className="text-[11px] font-semibold text-emerald-700 hover:underline">View</button> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Central Cashbook" subtitle="Manual register of central physical cash. Closing Cash = Opening Cash + Receipts − Payments." breadcrumbs={crumbs('Cashbook')}
        actions={<>
          <button type="button" className={secondaryBtn} onClick={() => setCount(true)}><ClipboardCheck className="w-4 h-4" /><span>Count Cash</span></button>
          <button type="button" className={primaryBtn} onClick={() => setVoucher(true)}><Plus className="w-4 h-4" /><span>Direct Cash Voucher</span></button>
        </>} />
      <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <Tile label="Opening cash" value={inr(s.opening)} hint={from ? `Before ${formatDate(from)}` : 'Opening balance entries'} />
        <Tile label="Cash receipts" value={<Amount value={s.receipts} tone="in" />} tone="in" />
        <Tile label="Cash payments" value={<Amount value={s.payments} tone="out" />} tone="out" />
        <Tile label="Deposited into bank" value={<Amount value={s.contraOut} tone="out" />} hint="Cash out, bank in" />
        <Tile label="Withdrawn from bank" value={<Amount value={s.contraIn} tone="in" />} hint="Bank out, cash in" />
        <Tile label="Available cash" value={inr(s.closing)} hint={check ? <>Counted {inr(check.actual)} on {formatDate(check.date)} · <CheckPill status={check.status} /></> : 'Not counted yet'} tone={check && check.status !== 'Reconciled' ? 'warn' : undefined} />
      </div>
      <p className="text-[11px] text-slate-500 font-mono" aria-label="Calculation">{inr(s.opening)} + {inr(s.receipts)} − {inr(s.payments)} − {inr(s.contraOut)} + {inr(s.contraIn)} = {inr(s.closing)}</p>
      <ClassFilter value={cls} set={setCls} rows={scoped.map(r => r.entry)} />
      <DataTable
        data={rows} columns={columns} keyExtractor={r => r.id} compact printable printTitle="Central Cashbook" exportFileName="central_cashbook"
        onRowClick={r => setOpen(r.row)}
        searchPlaceholder="Search entry, party, purpose, reference..."
        searchFilter={(r, q) => `${r.row.entry.id} ${r.row.entry.partyName} ${r.row.entry.purpose || ''} ${r.row.entry.remarks || ''} ${r.row.entry.reference || ''} ${r.row.entry.sourceRecordId}`.toLowerCase().includes(q.toLowerCase())}
        emptyTitle="No cash entries" emptySubtitle="Record a Direct Cash Voucher or widen the filters."
        filterComponent={
          <div className="flex flex-wrap gap-2">
            <select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)} className={filterCls}><option value="all">All categories</option>{categories.map(c => <option key={c}>{c}</option>)}</select>
            <select aria-label="Module" value={module} onChange={e => setModule(e.target.value)} className={filterCls}><option value="all">All modules</option>{[...MODULES, 'Expense', 'Chit Fund', 'Investment'].map(m => <option key={m}>{m}</option>)}</select>
          </div>
        }
      />
      {voucher && <VoucherModal preset={{ book: 'cash' }} onClose={() => setVoucher(false)} onDone={m => { setVoucher(false); toast.ok(m); }} />}
      {count && <CheckModal kind="actual_balance" target="cash" onClose={() => setCount(false)} onDone={(m, w) => { setCount(false); w ? toast.warn(m) : toast.ok(m); }} />}
      {open && <EntryDrawer entry={open.entry} running={open.running} onClose={() => setOpen(null)} onDone={m => { setOpen(null); toast.ok(m); }} />}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Bankbook
// ---------------------------------------------------------------------------

interface BankRow { id: string; row: LedgerRow<BankBookEntry>; reconciled: boolean }

export const CentralBankbook: React.FC = () => {
  const { bankAccounts, bankBook } = useERP();
  const { bankRows, ledgerBalance, latestCheck, entryReconciled, carryIn } = useTreasury();
  const [selected, setSelected] = useState(bankAccounts[0]?.id || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cls, setCls] = useState('all');
  const [modal, setModal] = useState<null | 'entry' | 'account' | 'actual'>(null);
  const [open, setOpen] = useState<LedgerRow<BankBookEntry> | null>(null);
  const toast = useToastMsg();

  const acc = bankAccounts.find(a => a.id === selected);
  const all = selected ? bankRows(selected) : [];
  const scoped = all.filter(r => inRange(r.entry.date, from, to));
  const s = periodSummary(bankBook.filter(b => b.bankAccountId === selected), from, to, carryIn[selected]?.amount || 0);
  const check = latestCheck(selected);
  const ledger = selected ? ledgerBalance(selected) : 0;
  const rows: BankRow[] = scoped.filter(r => cls === 'all' || r.entry.classification === cls).map(r => ({ id: r.entry.id, row: r, reconciled: entryReconciled(r.entry) })).reverse();

  const columns: Column<BankRow>[] = [
    { header: 'Entry ID', render: (_v, r) => <span className="font-mono text-[11px] text-slate-600">{r.row.entry.id}</span> },
    { header: 'Date', render: (_v, r) => <span className="whitespace-nowrap">{formatDate(r.row.entry.date)}</span> },
    { header: 'Party / Beneficiary', render: (_v, r) => <span className="font-semibold text-slate-900">{r.row.entry.partyName}</span> },
    { header: 'Description', render: (_v, r) => <span className="text-slate-600">{r.row.entry.purpose || r.row.entry.remarks || '—'}</span> },
    { header: 'Type', render: (_v, r) => <span><Direction d={r.row.entry.direction} book="bank" /><span className="block text-[10px] text-slate-400">{categoryOf(r.row.entry)}</span></span> },
    { header: 'Account', render: () => <span className="whitespace-nowrap">{acc?.bankName.split(' —')[0]} <span className="text-slate-400">{acc && maskAccount(acc.accountNumber)}</span></span> },
    { header: 'Module', render: (_v, r) => moduleOf(r.row.entry) || '—' },
    { header: 'Classification', render: (_v, r) => <ClassBadge cls={r.row.entry.classification} /> },
    { header: 'Amount', className: 'text-right', render: (_v, r) => <Amount value={r.row.entry.direction === 'receipt' ? r.row.entry.amount : -r.row.entry.amount} tone={r.row.entry.direction === 'receipt' ? 'in' : 'out'} signed /> },
    { header: 'Running Balance', className: 'text-right', render: (_v, r) => <Amount value={r.row.running} tone="bank" bold /> },
    { header: 'Reconciliation', render: (_v, r) => (r.reconciled ? <Pill tone="green">Reconciled</Pill> : <Pill tone="slate">Unreconciled</Pill>) },
    { header: 'Actions', className: 'text-right', render: (_v, r) => <button type="button" onClick={e => { e.stopPropagation(); setOpen(r.row); }} className="text-[11px] font-semibold text-blue-700 hover:underline">View</button> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Central Bankbook" subtitle="One independent ledger per bank account. Actual balances are entered manually from statements — never fetched from the bank." breadcrumbs={crumbs('Bankbook')}
        actions={<>
          <button type="button" className={secondaryBtn} onClick={() => setModal('account')}><Building2 className="w-4 h-4" /><span>Add Bank Account</span></button>
          <button type="button" className={secondaryBtn} onClick={() => setModal('actual')} disabled={!acc}><BadgeCheck className="w-4 h-4" /><span>Update Actual Balance</span></button>
          <button type="button" className={primaryBtn} onClick={() => setModal('entry')} disabled={!acc}><Plus className="w-4 h-4" /><span>Add Bank Entry</span></button>
        </>} />

      <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3" aria-label="Bank accounts">
        {bankAccounts.map(a => {
          const c = latestCheck(a.id);
          const l = ledgerBalance(a.id);
          const on = a.id === selected;
          return (
            <li key={a.id}>
              <button type="button" aria-pressed={on} onClick={() => setSelected(a.id)}
                className={`w-full h-full text-left rounded-xl border bg-white p-4 transition-colors focus:outline-hidden focus:ring-2 focus:ring-blue-500 ${on ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200 hover:border-blue-300'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[11px] font-bold text-blue-800" aria-hidden>{a.bankName.slice(0, 2).toUpperCase()}</span>
                    <span className="min-w-0"><span className="block truncate text-xs font-bold text-slate-900">{a.bankName.split(' —')[0]}</span><span className="block truncate text-[11px] text-slate-500">{a.accountName || a.bankName.split('— ')[1] || a.accountType}</span></span>
                  </div>
                  {a.status === 'active' ? <Pill tone="green">Active</Pill> : <Pill tone="slate">Inactive</Pill>}
                </div>
                <p className="mt-2 text-[11px] text-slate-500"><AccountNumber number={a.accountNumber} noToggle /> · {a.ifsc}</p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                  <div><p className="text-slate-400">Recorded</p><Amount value={l} tone="bank" bold /></div>
                  <div><p className="text-slate-400">Actual</p>{c ? <Amount value={c.actual} /> : <span className="text-slate-300">Not entered</span>}</div>
                </div>
                <p className="mt-2 text-[10px] text-slate-500">{c ? <>Verified {formatDate(c.date)} · <CheckPill status={c.status} /></> : 'Never verified'}</p>
              </button>
            </li>
          );
        })}
      </ul>

      {acc && (
        <section aria-labelledby="acc-dash" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="acc-dash" className="text-sm font-bold text-slate-900">{acc.bankName} <span className="font-normal text-slate-500">· <AccountNumber number={acc.accountNumber} /> · {acc.accountType}{acc.ownership ? ` · ${acc.ownership}` : ''}</span></h3>
            <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3">
            <Tile label="Recorded balance" value={<Amount value={ledger} tone="bank" />} tone="bank" />
            <Tile label="Opening balance" value={inr(s.opening)} hint={carryIn[selected]?.amount ? `incl. ${inr(carryIn[selected].amount)} brought forward` : undefined} />
            <Tile label="Inbound credits" value={<Amount value={s.receipts + s.contraIn} tone="in" />} tone="in" />
            <Tile label="Outbound debits" value={<Amount value={s.payments + s.contraOut} tone="out" />} tone="out" />
            <Tile label="Net movement" value={<Amount value={r2(s.receipts + s.contraIn - s.payments - s.contraOut)} signed />} />
            <Tile label="Actual balance" value={check ? inr(check.actual) : '—'} hint={check ? `${check.source}${check.reference ? ` · ${check.reference}` : ''}` : 'Enter from statement'} />
            <Tile label="Difference" value={check ? <Amount value={r2(check.actual - ledger)} tone="diff" signed /> : '—'} tone={check && Math.abs(check.actual - ledger) >= 0.005 ? 'warn' : undefined} />
            <Tile label="Last verification" value={check ? formatDate(check.date) : '—'} hint={check ? <CheckPill status={check.status} /> : undefined} />
          </div>
          <ClassFilter value={cls} set={setCls} rows={scoped.map(r => r.entry)} />
          <DataTable
            data={rows} columns={columns} keyExtractor={r => r.id} compact printable printTitle={`Central Bankbook — ${acc.bankName}`} exportFileName={`central_bankbook_${acc.id}`}
            onRowClick={r => setOpen(r.row)}
            searchPlaceholder="Search entry, party, reference..."
            searchFilter={(r, q) => `${r.row.entry.id} ${r.row.entry.partyName} ${r.row.entry.purpose || ''} ${r.row.entry.remarks || ''} ${r.row.entry.reference || ''} ${r.row.entry.sourceRecordId}`.toLowerCase().includes(q.toLowerCase())}
            emptyTitle="No entries for this account" emptySubtitle={carryIn[selected]?.amount ? `The balance of ${inr(carryIn[selected].amount)} was brought forward from the account master.` : 'Add a bank entry to start the ledger.'}
          />
        </section>
      )}

      {modal === 'entry' && <VoucherModal preset={{ book: 'bank', bankAccountId: selected }} onClose={() => setModal(null)} onDone={m => { setModal(null); toast.ok(m); }} />}
      {modal === 'account' && <AccountModal onClose={() => setModal(null)} onDone={m => { setModal(null); toast.ok(m); }} />}
      {modal === 'actual' && <CheckModal kind="actual_balance" target={selected} onClose={() => setModal(null)} onDone={(m, w) => { setModal(null); w ? toast.warn(m) : toast.ok(m); }} />}
      {open && <EntryDrawer entry={open.entry} running={open.running} onClose={() => setOpen(null)} onDone={m => { setOpen(null); toast.ok(m); }} />}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Fund transfers
// ---------------------------------------------------------------------------

export const FundTransfersPage: React.FC = () => {
  const { bankAccounts } = useERP();
  const { transfers } = useTreasury();
  const [tab, setTab] = useState<'all' | 'incoming' | 'outgoing'>('all');
  const [status, setStatus] = useState('all');
  const [newOpen, setNewOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const toast = useToastMsg();

  const rows = transfers.filter(t => (tab === 'all' || t.direction === tab) && (status === 'all' || t.status === status));
  const count = (d: 'incoming' | 'outgoing') => transfers.filter(t => t.direction === d).length;
  const awaiting = transfers.filter(t => t.status === 'Pending Approval').length;
  const central = (t: FundTransfer) => (t.centralTarget === 'cash' ? 'Central Cashbook' : bankAccounts.find(a => a.id === t.centralTarget)?.bankName.split(' —')[0] || t.centralTarget);

  const columns: Column<FundTransfer>[] = [
    { header: 'Transfer Ref', accessor: 'id', sortable: true, render: (_v, t) => <span className="font-mono font-bold text-slate-900">{t.id}</span> },
    { header: 'Date', accessor: 'date', sortable: true, render: (_v, t) => <span className="whitespace-nowrap">{formatDate(t.date)}</span> },
    { header: 'Direction', render: (_v, t) => <span className={`text-[11px] font-semibold ${t.direction === 'incoming' ? 'text-emerald-700' : 'text-rose-600'}`}>{t.direction === 'incoming' ? `${t.module} → Central` : `Central → ${t.module}`}</span> },
    { header: 'Central Book', render: (_v, t) => <span>{central(t)}<span className="block text-[10px] text-slate-400">{t.method === 'cash' ? 'Cash' : 'Bank'} · {t.module} {t.moduleBook}</span></span> },
    { header: 'Requested', className: 'text-right', render: (_v, t) => <Amount value={t.requested} /> },
    { header: 'Approved', className: 'text-right', render: (_v, t) => (t.direction === 'outgoing' ? <Amount value={t.approved} /> : <span className="text-slate-300">n/a</span>) },
    { header: 'Actual', className: 'text-right', render: (_v, t) => <Amount value={transferDone(t)} tone={transferDone(t) ? (t.direction === 'incoming' ? 'in' : 'out') : 'muted'} bold /> },
    { header: 'Remaining', className: 'text-right', render: (_v, t) => <Amount value={['Rejected', 'Cancelled', 'Draft'].includes(t.status) ? 0 : r2(transferCap(t) - transferDone(t))} tone="muted" /> },
    { header: 'Classification', render: (_v, t) => <ClassBadge cls={t.classification} /> },
    { header: 'Status', render: (_v, t) => <TransferPill status={t.status} /> },
    { header: 'Purpose', render: (_v, t) => <span className="text-slate-600">{t.purpose}</span> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Fund Transfers" subtitle="Funds moving between Central Treasury and Finance, Personal Finance, Chit Funds and Rental. Requests and approvals never change balances; only recorded transfers do." breadcrumbs={crumbs('Fund Transfers')}
        actions={<button type="button" className={primaryBtn} onClick={() => setNewOpen(true)}><Plus className="w-4 h-4" /><span>New Fund Transfer</span></button>} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-lg border border-slate-200 overflow-hidden" role="tablist" aria-label="Transfer direction">
          {([['all', `All Transfers (${transfers.length})`], ['incoming', `Incoming (${count('incoming')})`], ['outgoing', `Outgoing (${count('outgoing')})`]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-4 py-2 text-xs font-semibold border-r last:border-r-0 border-slate-200 ${tab === k ? 'bg-emerald-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{l}</button>
          ))}
        </div>
        {awaiting > 0 && <Pill tone="amber">{awaiting} awaiting approval</Pill>}
      </div>
      <DataTable
        data={rows} columns={columns} keyExtractor={t => t.id} compact printable printTitle="Fund Transfers" exportFileName="treasury_fund_transfers"
        onRowClick={t => setOpenId(t.id)}
        searchPlaceholder="Search reference, module, purpose..."
        searchFilter={(t, q) => `${t.id} ${t.module} ${t.purpose} ${t.settlements.map(s => s.reference).join(' ')}`.toLowerCase().includes(q.toLowerCase())}
        emptyTitle="No fund transfers" emptySubtitle="Create one with New Fund Transfer."
        filterComponent={
          <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className={filterCls}>
            <option value="all">All statuses</option>
            {['Draft', 'Requested', 'Pending Approval', 'Approved', 'Partially Approved', 'Transfer Initiated', 'Partially Completed', 'Completed', 'Rejected', 'Cancelled'].map(s => <option key={s}>{s}</option>)}
          </select>
        }
      />
      {newOpen && <TransferModal direction={tab === 'outgoing' ? 'outgoing' : 'incoming'} onClose={() => setNewOpen(false)} onDone={(m, id) => { setNewOpen(false); toast.ok(m); setOpenId(id); }} />}
      {openId && <TransferDrawer id={openId} onClose={() => setOpenId(null)} onDone={toast.ok} />}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

export const ReconciliationPage: React.FC = () => {
  const { bankAccounts } = useERP();
  const { ledgerBalance, latestCheck, checks } = useTreasury();
  const [target, setTarget] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<BalanceCheck | null>(null);
  const [filter, setFilter] = useState('all');
  const toast = useToastMsg();
  const name = (id: string) => (id === 'cash' ? 'Central Cash' : bankAccounts.find(a => a.id === id)?.bankName || id);

  const cash = latestCheck('cash');
  const cashLedger = ledgerBalance('cash');
  const history = checks.filter(c => filter === 'all' || (filter === 'cash' ? c.target === 'cash' : c.target !== 'cash'));

  return (
    <div className="space-y-5">
      <PageHeader title="Reconciliation" subtitle="Compare ledger balances with physical cash counts and bank statements. Differences are flagged, never auto-adjusted." breadcrumbs={crumbs('Reconciliation')} />

      <section aria-labelledby="cash-rec" className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 id="cash-rec" className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><Wallet className="w-4 h-4 text-slate-500" aria-hidden />Cash reconciliation</h3>
          <button type="button" className={primaryBtn} onClick={() => setTarget('cash')}><Scale className="w-4 h-4" /><span>Reconcile Cash</span></button>
        </div>
        <dl className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 text-xs">
          {([
            ['System cash balance', <Amount key="l" value={cashLedger} bold />],
            ['Actual physical count', cash ? <Amount key="a" value={cash.actual} bold /> : '—'],
            ['Difference', cash ? <Amount key="d" value={r2(cash.actual - cashLedger)} tone="diff" bold signed /> : '—'],
            ['Date', cash ? formatDate(cash.date) : '—'],
            ['Reconciled by', cash?.by || '—'],
            ['Status', <CheckPill key="s" status={cash?.status} />],
            ['Remarks', cash?.remarks || '—'],
          ] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">{k}</dt><dd className="mt-0.5">{v}</dd></div>)}
        </dl>
      </section>

      <section aria-labelledby="bank-rec" className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <h3 id="bank-rec" className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-slate-900 flex items-center gap-1.5"><Landmark className="w-4 h-4 text-blue-700" aria-hidden />Bank reconciliation</h3>
        <table className="w-full min-w-[900px] text-xs">
          <thead className={head}><tr>{['Bank account', 'Ledger balance', 'Actual bank balance', 'Difference', 'Statement / passbook ref', 'Date', 'Remarks', 'Status', ''].map((h, i) => <th key={i} className={`${th} ${i >= 1 && i <= 3 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {bankAccounts.map(a => {
              const c = latestCheck(a.id);
              const l = ledgerBalance(a.id);
              return (
                <tr key={a.id}>
                  <td className="px-3 py-2 font-semibold text-slate-900">{a.bankName}<span className="block font-normal text-slate-400"><AccountNumber number={a.accountNumber} /></span></td>
                  <td className="px-3 py-2 text-right"><Amount value={l} tone="bank" bold /></td>
                  <td className="px-3 py-2 text-right"><Amount value={c?.actual} /></td>
                  <td className="px-3 py-2 text-right">{c ? <Amount value={r2(c.actual - l)} tone="diff" signed /> : '—'}</td>
                  <td className="px-3 py-2 font-mono">{c?.reference || '—'}</td>
                  <td className="px-3 py-2">{c ? formatDate(c.date) : '—'}</td>
                  <td className="px-3 py-2 text-slate-600">{c?.remarks || '—'}</td>
                  <td className="px-3 py-2"><CheckPill status={c?.status} /></td>
                  <td className="px-3 py-2 text-right"><button type="button" onClick={() => setTarget(a.id)} className="px-2.5 py-1 rounded-lg border border-blue-300 text-blue-800 hover:bg-blue-50 text-[11px] font-semibold">Reconcile</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="px-4 py-2 text-[11px] text-slate-500">The difference uses the current ledger balance; a balance verified earlier can drift as new entries are recorded.</p>
      </section>

      <section aria-labelledby="rec-hist" className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <h3 id="rec-hist" className="text-sm font-bold text-slate-900">Reconciliation history</h3>
          <select aria-label="History filter" value={filter} onChange={e => setFilter(e.target.value)} className={filterCls}><option value="all">Cash and bank</option><option value="cash">Cash only</option><option value="bank">Bank only</option></select>
        </div>
        <table className="w-full min-w-[960px] text-xs">
          <thead className={head}><tr>{['Check ID', 'Date', 'Book', 'Type', 'Ledger at check', 'Actual', 'Difference', 'Source / ref', 'Status', 'By', ''].map((h, i) => <th key={i} className={`${th} ${i >= 4 && i <= 6 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {history.length === 0 && <tr><td colSpan={11} className="px-3 py-8 text-center text-slate-400">No balance checks yet. Use Reconcile Cash or a bank account's Reconcile button.</td></tr>}
            {history.map(c => (
              <tr key={c.id}>
                <td className="px-3 py-2 font-mono text-[11px]">{c.id}</td>
                <td className="px-3 py-2 whitespace-nowrap">{formatDate(c.date)}</td>
                <td className="px-3 py-2">{name(c.target)}</td>
                <td className="px-3 py-2">{c.kind === 'reconciliation' ? 'Reconciliation' : 'Actual balance'}</td>
                <td className="px-3 py-2 text-right"><Amount value={c.ledger} /></td>
                <td className="px-3 py-2 text-right"><Amount value={c.actual} bold /></td>
                <td className="px-3 py-2 text-right"><Amount value={c.difference} tone="diff" signed /></td>
                <td className="px-3 py-2">{c.source}{c.reference ? <span className="block font-mono text-[10px] text-slate-400">{c.reference}</span> : null}</td>
                <td className="px-3 py-2"><CheckPill status={c.status} />{c.remarks && <span className="block text-[10px] text-slate-400">{c.remarks}</span>}</td>
                <td className="px-3 py-2">{c.by}</td>
                <td className="px-3 py-2 text-right">{Math.abs(c.difference) >= 0.005 && <button type="button" onClick={() => setAdjust(c)} className="text-[11px] font-semibold text-rose-600 hover:underline whitespace-nowrap">Record adjustment…</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {target && <CheckModal kind="reconciliation" target={target} onClose={() => setTarget(null)} onDone={(m, w) => { setTarget(null); w ? toast.warn(m) : toast.ok(m); }} />}
      {adjust && (
        <VoucherModal
          preset={{ book: adjust.target === 'cash' ? 'cash' : 'bank', bankAccountId: adjust.target === 'cash' ? undefined : adjust.target, categoryId: 'adjustment', amount: Math.abs(adjust.difference), direction: adjust.difference > 0 ? 'receipt' : 'payment', remarks: `Adjustment for ${adjust.id}` }}
          onClose={() => setAdjust(null)}
          onDone={m => { setAdjust(null); toast.ok(`${m} Re-run reconciliation to confirm.`); }}
        />
      )}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Audit trail (read-only)
// ---------------------------------------------------------------------------

interface AuditRow { id: string; at: string; user: string; action: string; sub: string; ref: string; before: string; after: string; details: string }

export const TreasuryAuditTrail: React.FC = () => {
  const { auditLogs } = useERP();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [user, setUser] = useState('all');
  const [action, setAction] = useState('all');
  const [sub, setSub] = useState('all');
  const [ref, setRef] = useState('');

  const base: AuditRow[] = useMemo(() => auditLogs.filter(l => l.module === 'Central Treasury').map(l => ({
    id: l.id, at: l.timestamp, user: l.actorName, action: l.action, sub: l.entityType || '', ref: l.entityId || '',
    before: l.beforeValues || '', after: l.afterValues || '', details: l.details,
  })), [auditLogs]);
  const users = [...new Set(base.map(r => r.user))];
  const actions = [...new Set(base.map(r => r.action))];
  const subs = [...new Set(base.map(r => r.sub))];
  const rows = base.filter(r =>
    inRange(r.at.slice(0, 10), from, to) && (user === 'all' || r.user === user) && (action === 'all' || r.action === action) &&
    (sub === 'all' || r.sub === sub) && (!ref || r.ref.toLowerCase().includes(ref.toLowerCase())));

  const short = (v: string) => (v.length > 60 ? `${v.slice(0, 60)}…` : v) || '—';
  const columns: Column<AuditRow>[] = [
    { header: 'Audit ID', render: (_v, r) => <span className="font-mono text-[11px]">{r.id}</span> },
    { header: 'Date & Time', render: (_v, r) => <span className="whitespace-nowrap">{new Date(r.at).toLocaleString('en-IN')}</span> },
    { header: 'User', accessor: 'user' },
    { header: 'Action', render: (_v, r) => <span className="font-semibold text-slate-900">{r.action.replace(/_/g, ' ')}</span> },
    { header: 'Submodule', accessor: 'sub' },
    { header: 'Transaction Ref', render: (_v, r) => <span className="font-mono text-[11px]">{r.ref}</span> },
    { header: 'Previous Value', render: (_v, r) => <span className="font-mono text-[10px] text-slate-500" title={r.before}>{short(r.before)}</span> },
    { header: 'Updated Value', render: (_v, r) => <span className="font-mono text-[10px] text-slate-700" title={r.after}>{short(r.after)}</span> },
    { header: 'Reason / Remarks', render: (_v, r) => <span className="text-slate-600">{r.details}</span> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Audit Trail" subtitle="Read-only, chronological history of every Central Treasury action. Records cannot be edited or deleted." breadcrumbs={crumbs('Audit Trail')} badge={<span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600"><ShieldCheck className="w-3.5 h-3.5" aria-hidden />Read-only</span>} />
      <DataTable
        data={rows} columns={columns} keyExtractor={r => r.id} compact printable printTitle="Central Treasury — Audit Trail" exportFileName="treasury_audit_trail"
        searchPlaceholder="Search action, user, details..."
        searchFilter={(r, q) => `${r.action} ${r.user} ${r.details} ${r.ref}`.toLowerCase().includes(q.toLowerCase())}
        emptyTitle="No audit records" emptySubtitle="Treasury actions appear here as they happen."
        filterComponent={
          <div className="flex flex-wrap items-center gap-2">
            <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />
            <select aria-label="User" value={user} onChange={e => setUser(e.target.value)} className={filterCls}><option value="all">All users</option>{users.map(u => <option key={u}>{u}</option>)}</select>
            <select aria-label="Action" value={action} onChange={e => setAction(e.target.value)} className={filterCls}><option value="all">All actions</option>{actions.map(a => <option key={a} value={a}>{a.replace(/_/g, ' ')}</option>)}</select>
            <select aria-label="Submodule" value={sub} onChange={e => setSub(e.target.value)} className={filterCls}><option value="all">All submodules</option>{subs.map(s => <option key={s}>{s}</option>)}</select>
            <input aria-label="Transaction reference" value={ref} onChange={e => setRef(e.target.value)} placeholder="Transaction reference" className={`${filterCls} font-mono`} />
          </div>
        }
      />
      <p className="text-[11px] text-slate-400"><Download className="inline w-3 h-3 mr-1" aria-hidden />Export and print use the table controls. Module postings (Finance, Chit, Rental…) are audited in their own modules and in the platform Audit Log.</p>
    </div>
  );
};


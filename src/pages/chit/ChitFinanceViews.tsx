import React, { useMemo, useState } from 'react';
import { PageHeader } from '../../components/common/PageHeader';
import { DataTable, Column } from '../../components/common/DataTable';
import { formatDate } from '../../utils/formatters';
import { useERP } from '../../context/ERPContext';
import { DeptBookEntry } from '../../types';
import { useChit } from './chitStore';
import { buildLedger, round2, sum, todayStr } from './chitCalc';
import { paymentModeText, payModeLabel } from './chitTypes';
import { EmptyNote, Section, useMemberLookup } from './chitUi';
import { Amount, ClassBadge, Pill, inr } from '../treasury/treasuryUi';
import { RangeFilter, Tile } from '../treasury/TreasuryPages';
import { transferCap, transferDone } from '../treasury/treasuryStore';
import { expensePaid, financeTransferLabel, useFinanceBooks } from '../finance/books/financeBooksStore';
import { useChitObligations } from '../finance/books/chitBookParts';

/**
 * Chit Funds financial views. Actual money comes only from the Chit Funds Cashbook / Bankbook; dividend credits,
 * commission and declared prizes come from the chit records and are always labelled as ledger items or obligations.
 */

type Navigate = (tabId: string, subTabId?: string) => void;
const filterCls = 'border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500';
const live = (e: DeptBookEntry) => !e.reversedBy && !e.reversalOf;
const total = (xs: DeptBookEntry[], f: (e: DeptBookEntry) => boolean) => round2(xs.filter(e => live(e) && f(e)).reduce((s, e) => s + e.amount, 0));
const isSubscription = (e: DeptBookEntry) => /Subscription/.test(e.category || '');
const isPrize = (e: DeptBookEntry) => e.category === 'Prize Amount Disbursement';

// ---------------------------------------------------------------------------
// Dashboard section
// ---------------------------------------------------------------------------

export const ChitFinancialOverview: React.FC<{ onNavigate?: Navigate }> = ({ onNavigate }) => {
  const { data } = useChit();
  const { entries, accounts, ledgerBalance, expenses, transfers } = useFinanceBooks();
  const o = useChitObligations();
  const lookup = useMemberLookup();
  const go = (sub: string) => onNavigate?.('chit', sub);

  const bank = round2(accounts.reduce((s, a) => s + ledgerBalance(a.id), 0));
  const conducted = data.auctions.filter(a => a.status === 'conducted');
  const running = data.groups.filter(g => g.status === 'active');
  const ledgerRows = running.flatMap(g => buildLedger(data, g, g.currentMonth));
  const today = todayStr();

  const recent = useMemo(() => {
    type Item = { id: string; date: string; what: string; who: string; kind: 'Actual money' | 'Ledger credit' | 'Transfer' | 'Expense recorded'; amount: number; dir?: 'in' | 'out' };
    const items: Item[] = [
      ...entries.filter(e => live(e) && e.category !== 'Opening Balance').map(e => ({
        id: e.id, date: e.date, what: e.category || '', who: e.partyName, kind: (e.origin === 'transfer' ? 'Transfer' : 'Actual money') as Item['kind'],
        amount: e.amount, dir: (e.direction === 'receipt' ? 'in' : 'out') as 'in' | 'out',
      })),
      ...data.credits.map(c => ({ id: c.id, date: c.date, what: `Dividend credit · ${c.groupId} M${c.month}`, who: lookup.nameOf(c.allocationId), kind: 'Ledger credit' as const, amount: c.amount })),
      ...expenses.filter(x => x.status !== 'Draft').map(x => ({ id: x.id, date: x.date, what: `${x.category} · ${x.status}`, who: x.payee, kind: 'Expense recorded' as const, amount: x.amount })),
    ];
    return items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  }, [entries, data.credits, expenses, lookup]);

  return (
    <div className="space-y-4">
      <section aria-labelledby="chit-money" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="chit-money" className="text-sm font-bold text-slate-900">Actual money · Chit Funds Cashbook &amp; Bankbook</h2>
          <div className="flex gap-3 text-xs font-semibold"><button type="button" className="text-emerald-700 hover:underline" onClick={() => go('chit_cashbook')}>Cashbook</button><button type="button" className="text-emerald-700 hover:underline" onClick={() => go('chit_bankbook')}>Bankbook</button></div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          <Tile label="Total cash balance" value={inr(ledgerBalance('cash'))} hint="Chit Funds Cashbook" />
          <Tile label="Total bank balance" value={<Amount value={bank} tone="bank" />} hint={`${accounts.length} Chit Funds account(s)`} tone="bank" />
          <Tile label="Member collections" value={<Amount value={total(entries, isSubscription)} tone="in" />} hint="Actually received, cash + bank" tone="in" />
          <Tile label="Prize amounts paid" value={<Amount value={total(entries, isPrize)} tone="out" />} hint="Only prizes actually paid" tone="out" />
          <Tile label="Operational expenses paid" value={<Amount value={total(entries, e => e.category === 'Expense Payment')} tone="out" />} hint={`${expenses.filter(x => !['Draft', 'Rejected', 'Cancelled'].includes(x.status)).length} recorded`} />
        </div>
      </section>
      <section aria-labelledby="chit-ledger" className="space-y-2">
        <h2 id="chit-ledger" className="text-sm font-bold text-slate-900">Ledger allocations &amp; obligations <span className="font-normal text-slate-500">· not cash or bank movements</span></h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Tile label="Dividend credits issued" value={inr(sum(data.credits.map(c => c.amount)))} hint="Credited to member ledgers; lowers later instalments" />
          <Tile label="Foreman commission" value={inr(sum(conducted.map(a => a.commissionAmount || 0)))} hint="Scheme-level allocation, not a receipt" />
          <Tile label="Outstanding subscriptions" value={<Amount value={o.subscriptionDues} tone="out" />} hint={`${ledgerRows.filter(r => r.balance > 0).length} instalment(s) pending`} tone="warn" />
          <Tile label="Pending prize payments" value={<Amount value={o.pendingPrizes} tone="out" />} hint={`${o.prizeCount} declared, not yet paid`} tone="warn" />
        </div>
      </section>
      <section aria-labelledby="chit-ops" className="space-y-2">
        <h2 id="chit-ops" className="text-sm font-bold text-slate-900">Operations</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
          <Tile label="Active schemes" value={data.schemes.filter(s => s.status === 'active').length} />
          <Tile label="Active groups" value={running.length} />
          <Tile label="Active members" value={data.allocations.filter(a => running.some(g => g.id === a.groupId)).length} />
          <Tile label="Auctions completed" value={conducted.length} hint={`${data.auctions.filter(a => a.status === 'agent_chit').length} Agent Chit month(s)`} />
          <Tile label="Upcoming auctions" value={data.auctions.filter(a => ['not_conducted', 'postponed'].includes(a.status) && a.scheduledDate >= today).length} />
          <Tile label="Pending instalments" value={ledgerRows.filter(r => r.balance > 0).length} />
          <Tile label="Overdue collections" value={ledgerRows.filter(r => r.status === 'overdue').length} tone={ledgerRows.some(r => r.status === 'overdue') ? 'warn' : undefined} />
          <Tile label="Pending disbursements" value={o.prizeCount} hint="Prizes awaiting payment" />
        </div>
      </section>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2">
          <Section title="Recent financial activity" subtitle="Actual money, ledger credits and expenses are labelled separately">
            <div className="overflow-x-auto -mx-4 -my-4">
              <table className="w-full text-xs">
                <thead className="bg-slate-50/75 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500"><tr><th className="py-2 px-3 text-left">Date</th><th className="px-3 text-left">Activity</th><th className="px-3 text-left">Party</th><th className="px-3 text-left">Type</th><th className="px-3 text-right">Amount</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {recent.map(r => (
                    <tr key={r.id}>
                      <td className="py-2 px-3 whitespace-nowrap text-slate-600">{formatDate(r.date)}</td>
                      <td className="px-3 font-semibold text-slate-800">{r.what}</td>
                      <td className="px-3 text-slate-600">{r.who}</td>
                      <td className="px-3"><Pill tone={r.kind === 'Actual money' ? 'green' : r.kind === 'Transfer' ? 'blue' : r.kind === 'Ledger credit' ? 'purple' : 'slate'}>{r.kind}</Pill></td>
                      <td className="px-3 text-right"><Amount value={r.amount} tone={r.dir} /></td>
                    </tr>
                  ))}
                  {recent.length === 0 && <tr><td colSpan={5}><EmptyNote>No financial activity yet.</EmptyNote></td></tr>}
                </tbody>
              </table>
            </div>
          </Section>
        </div>
        <Section title="Central Treasury transfers" subtitle="Latest pull and push requests">
          <ul className="divide-y divide-slate-100 -my-2 text-xs">
            {transfers.slice(0, 6).map(t => (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                <span><span className="font-mono font-bold text-slate-900">{t.id}</span><span className="block text-slate-500">{t.direction === 'outgoing' ? 'Pull · from Central' : 'Push · to Central'}</span></span>
                <span className="text-right"><Amount value={transferDone(t) || t.requested} /><span className="block text-[10px] text-slate-500">{financeTransferLabel(t)}</span></span>
              </li>
            ))}
            {transfers.length === 0 && <li><EmptyNote>No transfers yet.</EmptyNote></li>}
          </ul>
        </Section>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Financial reports
// ---------------------------------------------------------------------------

export type Kind = 'Actual money' | 'Ledger / allocation' | 'Obligation' | 'Summary';
export type Cell = 'text' | 'mono' | 'date' | 'money' | 'in' | 'out' | 'cls';
export interface Rec { id: string; date?: string; schemeId?: string; groupId?: string; allocationId?: string; category?: string; classification?: string; [k: string]: unknown }

/** One report: a kind badge, money totals for the filtered rows, and a printable / exportable table. */
export const ReportGrid: React.FC<{ label: string; kind: Kind; cols: [string, string, Cell][]; rows: Rec[]; fileName: string }> = ({ label, kind, cols, rows, fileName }) => {
  const moneyKeys = cols.filter(c => ['money', 'in', 'out'].includes(c[2])).map(c => c[0]);
  const totals = Object.fromEntries(moneyKeys.map(k => [k, round2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0))]));
  const columns: Column<Rec>[] = cols.map(([key, header, cell]) => ({
    header, className: ['money', 'in', 'out'].includes(cell) ? 'text-right' : undefined,
    render: (_v, r) => {
      const v = r[key];
      if (cell === 'date') return <span className="whitespace-nowrap">{v ? formatDate(String(v)) : '—'}</span>;
      if (cell === 'mono') return <span className="font-mono text-[11px]">{v === undefined || v === '' ? '—' : String(v)}</span>;
      if (cell === 'cls') return v ? <ClassBadge cls={v as 'accounted' | 'non_accounted'} /> : '—';
      if (cell === 'money' || cell === 'in' || cell === 'out') return Number(v) ? <Amount value={Number(v)} tone={cell === 'money' ? undefined : cell} /> : <span className="text-slate-300">—</span>;
      return <span>{v === undefined || v === '' ? '—' : String(v)}</span>;
    },
  }));
  const kindTone = kind === 'Actual money' ? 'green' : kind === 'Obligation' ? 'amber' : kind === 'Ledger / allocation' ? 'purple' : 'slate';
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <h2 className="text-sm font-bold text-slate-900">{label}</h2>
        <Pill tone={kindTone}>{kind}</Pill>
        {moneyKeys.map(k => <span key={k} className="text-slate-600">{cols.find(c => c[0] === k)?.[1]}: <strong className="font-mono text-slate-900">{inr(totals[k])}</strong></span>)}
      </div>
      <DataTable data={rows} columns={columns} keyExtractor={r => r.id} compact printable printTitle={label} exportFileName={fileName}
        searchPlaceholder="Search report..." searchFilter={(r, q) => JSON.stringify(r).toLowerCase().includes(q.toLowerCase())}
        emptyTitle="Nothing to show" emptySubtitle="Change the filters or record activity first." />
    </>
  );
};
interface Report { id: string; label: string; kind: Kind; cols: [string, string, Cell][]; rows: Rec[] }

const REPORT_IDS = [
  ['cashbook', 'Chit Funds Cashbook Statement'], ['bankbook', 'Chit Funds Bankbook Statement'], ['scheme', 'Scheme-wise Financial Summary'],
  ['group', 'Group-wise Financial Summary'], ['collections', 'Member Subscription Collection Report'], ['outstanding', 'Subscription Outstanding Report'],
  ['auctions', 'Auction Results Summary'], ['prizes_paid', 'Prize Disbursement Report'], ['prizes_due', 'Pending Prize Payables Report'],
  ['dividends', 'Dividend Credit Distribution Report'], ['commission', 'Foreman Commission Report'], ['agent', 'Agent Chit Report'],
  ['expenses', 'Expense Report'], ['transfers', 'Central Treasury Transfer Report'], ['recon', 'Cash and Bank Reconciliation Report'],
] as const;

export const ChitFinancialReportsPage: React.FC = () => {
  const { data } = useChit();
  const { entries, accounts, expenses, transfers, checks } = useFinanceBooks();
  const lookup = useMemberLookup();
  const [reportId, setReportId] = useState<string>('cashbook');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [scheme, setScheme] = useState('all');
  const [group, setGroup] = useState('all');
  const [member, setMember] = useState('all');
  const [category, setCategory] = useState('all');
  const [cls, setCls] = useState('all');

  const schemeOf = (groupId?: string) => data.groups.find(g => g.id === groupId)?.schemeId;
  const accName = (id?: string) => accounts.find(a => a.id === id)?.bankName.split(' —')[0] || '—';

  const report: Report = useMemo(() => {
    const book = (b: 'cash' | 'bank') => entries.filter(e => e.book === b).sort((a, z) => a.date.localeCompare(z.date) || a.timestamp.localeCompare(z.timestamp)).map(e => ({
      id: e.id, date: e.date, schemeId: e.chit?.schemeId || schemeOf(e.chit?.groupId), groupId: e.chit?.groupId, allocationId: e.chit?.allocationId,
      category: e.category, classification: e.classification, party: e.partyName, account: accName(e.bankAccountId), ref: e.chit?.month ? `M${e.chit.month}` : e.reference || '—',
      receipt: e.direction === 'receipt' ? e.amount : 0, payment: e.direction === 'payment' ? e.amount : 0, status: e.reversedBy ? 'Reversed' : e.reversalOf ? 'Reversal' : '',
    }));
    const moneyBy = (f: (e: DeptBookEntry) => boolean, cat: (e: DeptBookEntry) => boolean) => total(entries.filter(f), cat);
    const summary = (key: 'scheme' | 'group'): Rec[] => (key === 'scheme' ? data.schemes.map(s => ({ id: s.id, label: s.name, groups: data.groups.filter(g => g.schemeId === s.id).map(g => g.id) }))
      : data.groups.map(g => ({ id: g.id, label: g.name, groups: [g.id] }))).map(x => {
      const inGroups = (gid?: string) => Boolean(gid && x.groups.includes(gid));
      return {
        id: x.id, schemeId: key === 'scheme' ? x.id : schemeOf(x.id), groupId: key === 'group' ? x.id : undefined, name: x.label,
        collected: moneyBy(e => inGroups(e.chit?.groupId), isSubscription), prizesPaid: moneyBy(e => inGroups(e.chit?.groupId), isPrize),
        prizesDue: sum(data.prizes.filter(p => inGroups(p.groupId) && !p.disbursed).map(p => p.amount)),
        commission: sum(data.auctions.filter(a => inGroups(a.groupId) && a.status === 'conducted').map(a => a.commissionAmount || 0)),
        dividends: sum(data.credits.filter(c => inGroups(c.groupId)).map(c => c.amount)),
        expenses: sum(expenses.filter(e => inGroups(e.groupId)).map(expensePaid)),
      };
    });
    const ticket = (allocationId?: string) => data.allocations.find(a => a.id === allocationId)?.ticketNumber;
    const auctionRows = (status: string[]) => data.auctions.filter(a => status.includes(a.status)).map(a => ({
      id: a.id, date: a.auctionDate || a.scheduledDate, schemeId: schemeOf(a.groupId), groupId: a.groupId, allocationId: a.winnerAllocationId, month: a.month,
      status: a.status === 'agent_chit' ? 'Agent Chit' : a.status, winner: a.winnerAllocationId ? `#${a.ticketNumber} ${lookup.nameOf(a.winnerAllocationId)}` : '—',
      pool: a.poolAmount, prize: a.prizeAmount || 0, discount: a.discountAmount || 0, pct: a.commissionPct ?? '', commission: a.commissionAmount || 0, dividend: a.dividendAmount || 0,
      collected: sum(data.payments.filter(p => p.groupId === a.groupId && p.month === a.month).map(p => p.amount)), remarks: a.remarks || '',
    }));

    switch (reportId) {
      case 'bankbook': return { id: reportId, label: '', kind: 'Actual money', rows: book('bank'), cols: [['date', 'Date', 'date'], ['id', 'Entry', 'mono'], ['account', 'Account', 'text'], ['party', 'Member / party', 'text'], ['category', 'Category', 'text'], ['groupId', 'Group', 'mono'], ['ref', 'Inst. / Ref', 'mono'], ['classification', 'Class', 'cls'], ['receipt', 'Credit', 'in'], ['payment', 'Debit', 'out'], ['status', 'Status', 'text']] };
      case 'scheme': return { id: reportId, label: '', kind: 'Summary', rows: summary('scheme'), cols: [['id', 'Scheme', 'mono'], ['name', 'Name', 'text'], ['collected', 'Collected (actual)', 'in'], ['prizesPaid', 'Prizes paid (actual)', 'out'], ['expenses', 'Expenses paid', 'out'], ['prizesDue', 'Prizes payable', 'money'], ['commission', 'Commission (allocation)', 'money'], ['dividends', 'Dividend credits (ledger)', 'money']] };
      case 'group': return { id: reportId, label: '', kind: 'Summary', rows: summary('group'), cols: [['id', 'Group', 'mono'], ['name', 'Name', 'text'], ['schemeId', 'Scheme', 'mono'], ['collected', 'Collected (actual)', 'in'], ['prizesPaid', 'Prizes paid (actual)', 'out'], ['expenses', 'Expenses paid', 'out'], ['prizesDue', 'Prizes payable', 'money'], ['commission', 'Commission (allocation)', 'money'], ['dividends', 'Dividend credits (ledger)', 'money']] };
      case 'collections': return { id: reportId, label: '', kind: 'Actual money', rows: data.payments.map(p => ({ id: p.id, date: p.date, schemeId: schemeOf(p.groupId), groupId: p.groupId, allocationId: p.allocationId, receipt: p.receiptNumber, member: `#${ticket(p.allocationId)} ${lookup.nameOf(p.allocationId)}`, month: p.month, mode: paymentModeText(p), amount: p.amount })), cols: [['date', 'Date', 'date'], ['receipt', 'Receipt', 'mono'], ['groupId', 'Group', 'mono'], ['member', 'Member', 'text'], ['month', 'Instalment', 'mono'], ['mode', 'Mode', 'text'], ['amount', 'Amount received', 'in']] };
      case 'outstanding': return { id: reportId, label: '', kind: 'Obligation', rows: data.groups.filter(g => g.status !== 'closed').flatMap(g => buildLedger(data, g, g.currentMonth).filter(r => r.balance > 0).map(r => ({ id: `${g.id}-${r.allocation.id}`, schemeId: g.schemeId, groupId: g.id, allocationId: r.allocation.id, member: `#${r.allocation.ticketNumber} ${lookup.nameOf(r.allocation.id)}`, month: g.currentMonth, balance: r.balance, status: r.status }))), cols: [['groupId', 'Group', 'mono'], ['member', 'Member', 'text'], ['month', 'Up to month', 'mono'], ['balance', 'Outstanding', 'out'], ['status', 'Status', 'text']] };
      case 'auctions': return { id: reportId, label: '', kind: 'Ledger / allocation', rows: auctionRows(['conducted', 'agent_chit']), cols: [['date', 'Date', 'date'], ['groupId', 'Group', 'mono'], ['month', 'Month', 'mono'], ['status', 'Status', 'text'], ['winner', 'Winner', 'text'], ['pool', 'Pool', 'money'], ['prize', 'Prize (payable)', 'money'], ['discount', 'Discount', 'money'], ['commission', 'Commission', 'money'], ['dividend', 'Dividend', 'money']] };
      case 'prizes_paid': return { id: reportId, label: '', kind: 'Actual money', rows: data.prizes.filter(p => p.disbursed).map(p => ({ id: p.id, date: p.disbursementDate, schemeId: schemeOf(p.groupId), groupId: p.groupId, allocationId: p.allocationId, month: p.month, winner: `#${ticket(p.allocationId)} ${lookup.nameOf(p.allocationId)}`, mode: payModeLabel(p.mode), account: p.mode === 'cash' ? 'Cashbook' : accName(p.bankAccountId), reference: p.reference || '—', amount: p.amount, entry: entries.find(e => e.chit?.prizeId === p.id)?.id || 'not in books' })), cols: [['date', 'Paid on', 'date'], ['groupId', 'Group', 'mono'], ['month', 'Month', 'mono'], ['winner', 'Winner', 'text'], ['mode', 'Mode', 'text'], ['account', 'Paid from', 'text'], ['reference', 'Reference', 'mono'], ['entry', 'Book entry', 'mono'], ['amount', 'Amount', 'out']] };
      case 'prizes_due': return { id: reportId, label: '', kind: 'Obligation', rows: data.prizes.filter(p => !p.disbursed).map(p => ({ id: p.id, date: data.auctions.find(a => a.groupId === p.groupId && a.month === p.month)?.auctionDate, schemeId: schemeOf(p.groupId), groupId: p.groupId, allocationId: p.allocationId, month: p.month, winner: `#${ticket(p.allocationId)} ${lookup.nameOf(p.allocationId)}`, verification: p.verification === 'verified' ? 'Verified' : 'Pending verification', amount: p.amount })), cols: [['date', 'Auction date', 'date'], ['groupId', 'Group', 'mono'], ['month', 'Month', 'mono'], ['winner', 'Winner', 'text'], ['verification', 'Verification', 'text'], ['amount', 'Payable', 'money']] };
      case 'dividends': return { id: reportId, label: '', kind: 'Ledger / allocation', rows: data.credits.map(c => ({ id: c.id, date: c.date, schemeId: schemeOf(c.groupId), groupId: c.groupId, allocationId: c.allocationId, month: c.month, member: `#${ticket(c.allocationId)} ${lookup.nameOf(c.allocationId)}`, amount: c.amount, note: c.reason || c.note || '' })), cols: [['date', 'Credited', 'date'], ['groupId', 'Group', 'mono'], ['month', 'Auction month', 'mono'], ['member', 'Member', 'text'], ['amount', 'Ledger credit', 'money'], ['note', 'Note', 'text']] };
      case 'commission': return { id: reportId, label: '', kind: 'Ledger / allocation', rows: auctionRows(['conducted']), cols: [['date', 'Date', 'date'], ['groupId', 'Group', 'mono'], ['month', 'Month', 'mono'], ['pool', 'Monthly pool', 'money'], ['pct', 'Rate %', 'mono'], ['commission', 'Commission (allocation)', 'money']] };
      case 'agent': return { id: reportId, label: '', kind: 'Summary', rows: auctionRows(['agent_chit']), cols: [['date', 'Scheduled', 'date'], ['groupId', 'Group', 'mono'], ['month', 'Month', 'mono'], ['pool', 'Agent Chit pool', 'money'], ['collected', 'Subscriptions received', 'in'], ['remarks', 'Remarks', 'text']] };
      case 'expenses': return { id: reportId, label: '', kind: 'Actual money', rows: expenses.map(x => ({ id: x.id, date: x.date, schemeId: schemeOf(x.groupId), groupId: x.groupId, category: x.category, classification: x.classification, payee: x.payee, status: x.status, amount: x.amount, paid: expensePaid(x) })), cols: [['date', 'Date', 'date'], ['id', 'Expense', 'mono'], ['category', 'Category', 'text'], ['groupId', 'Group', 'mono'], ['payee', 'Payee', 'text'], ['classification', 'Class', 'cls'], ['status', 'Status', 'text'], ['amount', 'Recorded', 'money'], ['paid', 'Paid (actual)', 'out']] };
      case 'transfers': return { id: reportId, label: '', kind: 'Actual money', rows: transfers.map(t => ({ id: t.id, date: t.date, classification: t.classification, type: t.direction === 'outgoing' ? 'Pull · from Central' : 'Push · to Central', book: t.moduleTarget === 'cash' ? 'Cashbook' : accName(t.moduleTarget), requested: t.requested, cap: transferCap(t), actual: transferDone(t), status: financeTransferLabel(t) })), cols: [['date', 'Date', 'date'], ['id', 'Transfer', 'mono'], ['type', 'Type', 'text'], ['book', 'Chit Funds book', 'text'], ['requested', 'Requested', 'money'], ['cap', 'Approved / due', 'money'], ['actual', 'Actually moved', 'money'], ['status', 'Status', 'text']] };
      case 'recon': return { id: reportId, label: '', kind: 'Summary', rows: checks.map(c => ({ id: c.id, date: c.date, book: c.target === 'cash' ? 'Cashbook' : accName(c.target), kind: c.kind === 'reconciliation' ? 'Reconciliation' : 'Actual balance', ledger: c.ledger, actual: c.actual, difference: c.difference, status: c.status, by: c.by })), cols: [['date', 'Date', 'date'], ['id', 'Check', 'mono'], ['book', 'Book', 'text'], ['kind', 'Type', 'text'], ['ledger', 'Ledger', 'money'], ['actual', 'Actual', 'money'], ['difference', 'Difference', 'money'], ['status', 'Status', 'text'], ['by', 'By', 'text']] };
      default: return { id: 'cashbook', label: '', kind: 'Actual money', rows: book('cash'), cols: [['date', 'Date', 'date'], ['id', 'Entry', 'mono'], ['party', 'Member / party', 'text'], ['category', 'Category', 'text'], ['schemeId', 'Scheme', 'mono'], ['groupId', 'Group', 'mono'], ['ref', 'Inst. / Ref', 'mono'], ['classification', 'Class', 'cls'], ['receipt', 'Receipt', 'in'], ['payment', 'Payment', 'out'], ['status', 'Status', 'text']] };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportId, data, entries, accounts, expenses, transfers, checks, lookup]);

  const rows = report.rows.filter(r => (!r.date || ((!from || r.date >= from) && (!to || r.date <= to)))
    && (scheme === 'all' || r.schemeId === scheme) && (group === 'all' || r.groupId === group) && (member === 'all' || r.allocationId === member)
    && (category === 'all' || r.category === category) && (cls === 'all' || r.classification === cls));
  const categories = [...new Set(report.rows.map(r => r.category).filter(Boolean) as string[])];
  const label = REPORT_IDS.find(r => r[0] === reportId)?.[1] || '';

  return (
    <div className="space-y-5">
      <PageHeader title="Chit Funds Financial Reports" subtitle="Actual cash and bank movements come from the Chit Funds books; dividend credits, commission and declared prizes are shown as ledger items or obligations." breadcrumbs={[{ label: 'Business Modules' }, { label: 'Chit Funds' }, { label: 'Financial Reports' }]} />
      <div className="flex flex-wrap items-end gap-2 text-xs">
        <label className="flex flex-col gap-1 font-semibold text-slate-600">Report
          <select value={reportId} onChange={e => { setReportId(e.target.value); setCategory('all'); }} className={`${filterCls} min-w-[280px]`}>{REPORT_IDS.map(([id, l], i) => <option key={id} value={id}>{i + 1}. {l}</option>)}</select>
        </label>
        <select aria-label="Scheme" value={scheme} onChange={e => setScheme(e.target.value)} className={filterCls}><option value="all">All schemes</option>{data.schemes.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select aria-label="Group" value={group} onChange={e => { setGroup(e.target.value); setMember('all'); }} className={filterCls}><option value="all">All groups</option>{data.groups.filter(g => scheme === 'all' || g.schemeId === scheme).map(g => <option key={g.id} value={g.id}>{g.id}</option>)}</select>
        <select aria-label="Member" value={member} onChange={e => setMember(e.target.value)} className={filterCls}><option value="all">All members</option>{data.allocations.filter(a => group === 'all' || a.groupId === group).map(a => <option key={a.id} value={a.id}>{a.groupId} #{a.ticketNumber} {lookup.nameOf(a.id)}</option>)}</select>
        {categories.length > 0 && <select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)} className={filterCls}><option value="all">All categories</option>{categories.map(c => <option key={c}>{c}</option>)}</select>}
        <select aria-label="Classification" value={cls} onChange={e => setCls(e.target.value)} className={filterCls}><option value="all">Accounted + Non-accounted</option><option value="accounted">Accounted Official</option><option value="non_accounted">Non-accounted Operational</option></select>
      </div>
      <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />
      <ReportGrid label={label} kind={report.kind} cols={report.cols} rows={rows} fileName={`chit_${reportId}`} />
    </div>
  );
};

// ---------------------------------------------------------------------------
// Audit trail
// ---------------------------------------------------------------------------

export const ChitAuditTrailPage: React.FC = () => <ModuleAuditTrailPage modules={['Chit Funds', 'Chit Fund']} module="Chit Funds" />;

export const ModuleAuditTrailPage: React.FC<{ modules: string[]; module: string; match?: (l: { module: string; action: string }) => boolean }> = ({ modules, module, match }) => {
  const { auditLogs } = useERP();
  const { transfers } = useFinanceBooks();
  const transferIds = new Set(transfers.map(t => t.id));
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [area, setArea] = useState('all');
  const logs = auditLogs.filter(l => (match ? match(l) : modules.includes(l.module)) || (l.module === 'Central Treasury' && transferIds.has(l.entityId || ''))).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const areas = [...new Set(logs.map(l => l.entityType || 'General'))];
  const rows = logs.filter(l => (area === 'all' || (l.entityType || 'General') === area) && (!from || l.timestamp.slice(0, 10) >= from) && (!to || l.timestamp.slice(0, 10) <= to));
  const columns: Column<typeof logs[number]>[] = [
    { header: 'Date & time', render: (_v, l) => <span className="whitespace-nowrap">{new Date(l.timestamp).toLocaleString('en-IN')}</span> },
    { header: 'User', render: (_v, l) => <span className="font-semibold text-slate-900">{l.actorName}</span> },
    { header: 'Action', render: (_v, l) => <span className="font-mono text-[11px]">{l.action}</span> },
    { header: 'Submodule', render: (_v, l) => l.entityType || '—' },
    { header: 'Reference', render: (_v, l) => <span className="font-mono text-[11px]">{l.entityId || '—'}</span> },
    { header: 'Details', render: (_v, l) => <span className="text-slate-600">{l.details}</span> },
    { header: 'Previous → Updated', render: (_v, l) => (l.beforeValues || l.afterValues ? <span className="font-mono text-[10px] text-slate-500 break-all">{l.beforeValues || '—'} → {l.afterValues || '—'}</span> : '—') },
  ];
  return (
    <div className="space-y-5">
      <PageHeader title={`${module} Audit Trail`} subtitle="Read-only history of operations, book entries, balance checks and Central Treasury transfer steps. Completed entries are corrected by reversal, never deleted." breadcrumbs={[{ label: 'Business Modules' }, { label: module }, { label: 'Audit Trail' }]} />
      <div className="flex flex-wrap items-center gap-2">
        <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />
        <select aria-label="Submodule" value={area} onChange={e => setArea(e.target.value)} className={filterCls}><option value="all">All submodules</option>{areas.map(a => <option key={a}>{a}</option>)}</select>
      </div>
      <DataTable data={rows} columns={columns} keyExtractor={l => l.id} compact printable printTitle={`${module} Audit Trail`} exportFileName={`${module.toLowerCase().replace(/ /g, '_')}_audit_trail`}
        searchPlaceholder="Search user, action, reference, details..." searchFilter={(l, q) => `${l.actorName} ${l.action} ${l.entityId || ''} ${l.details}`.toLowerCase().includes(q.toLowerCase())}
        emptyTitle="No audit records" emptySubtitle="Actions are recorded here as they happen." />
    </div>
  );
};

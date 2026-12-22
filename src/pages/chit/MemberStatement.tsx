import React, { useState } from 'react';
import { Tabs } from '../../components/common/Tabs';
import { formatDate } from '../../utils/formatters';
import { useChit } from './chitStore';
import { auctionOf, buildLedger, memberSummary, monthLabel, monthTitle, round2, sum } from './chitCalc';
import { ChitAllocation, ChitData, ChitGroupRec, payModeLabel, paymentModeText } from './chitTypes';
import { EmptyNote, Money, Pill, filterCls } from './chitUi';

type Kind =
  | 'Allocation' | 'Monthly Subscription' | 'Subscription Collection' | 'Dividend Credit' | 'Dividend Adjustment'
  | 'Credit Applied' | 'Penalty' | 'Prize Won' | 'Prize Received';

const KIND_TONE = {
  Allocation: 'slate', 'Monthly Subscription': 'slate', 'Subscription Collection': 'green', 'Dividend Credit': 'blue',
  'Dividend Adjustment': 'amber', 'Credit Applied': 'green', Penalty: 'rose', 'Prize Won': 'purple', 'Prize Received': 'green',
} as const;

interface Entry { id: string; date: string; kind: Kind; text: string; ref: string; amount?: number }

const monthsOf = (group: ChitGroupRec, a: ChitAllocation, upTo: number) =>
  Array.from({ length: Math.max(0, upTo - a.joinMonth + 1) }, (_, i) => a.joinMonth + i);

const rowFor = (data: ChitData, group: ChitGroupRec, a: ChitAllocation, month: number) =>
  buildLedger(data, group, month).find(r => r.allocation.id === a.id)!;

const entriesFor = (data: ChitData, g: ChitGroupRec, a: ChitAllocation): Entry[] => {
  const out: Entry[] = [{ id: `al-${a.id}`, date: a.allocatedOn, kind: 'Allocation', text: `Allocated to ${g.name} as Ticket #${a.ticketNumber}`, ref: g.id }];
  monthsOf(g, a, g.currentMonth).forEach(m => {
    const r = rowFor(data, g, a, m);
    out.push({ id: `sub-${m}`, date: r.dueDate, kind: 'Monthly Subscription', text: `Subscription due — ${monthTitle(g, m)}`, ref: '', amount: r.instalment });
    if (r.creditApplied > 0) out.push({ id: `app-${m}`, date: r.dueDate, kind: 'Credit Applied', text: `Dividend credit set off against ${monthTitle(g, m)}`, ref: '', amount: r.creditApplied });
  });
  data.payments.filter(p => p.allocationId === a.id).forEach(p =>
    out.push({ id: p.id, date: p.date, kind: 'Subscription Collection', text: `${monthTitle(g, p.month)} (${paymentModeText(p)})`, ref: p.receiptNumber, amount: p.amount }));
  data.penalties.filter(p => p.allocationId === a.id).forEach(p =>
    out.push({ id: p.id, date: p.date, kind: 'Penalty', text: `${monthTitle(g, p.month)} — ${p.reason}`, ref: '', amount: p.amount }));
  data.credits.filter(c => c.allocationId === a.id).forEach(c => {
    const ref = auctionOf(data, g.id, c.month)?.id || '';
    out.push({ id: c.id, date: c.date, kind: 'Dividend Credit', text: `Dividend — ${monthTitle(g, c.month)}`, ref, amount: c.amount });
    if (c.reason && c.calculatedAmount !== undefined) {
      const delta = round2(c.amount - c.calculatedAmount);
      out.push({ id: `adj-${c.id}`, date: c.date, kind: 'Dividend Adjustment', text: `${delta > 0 ? 'Increased' : 'Reduced'} from calculated share — ${c.reason}`, ref, amount: delta });
    }
  });
  data.auctions.filter(x => x.winnerAllocationId === a.id && x.status === 'conducted').forEach(x =>
    out.push({ id: x.id, date: x.auctionDate || x.scheduledDate, kind: 'Prize Won', text: `Won the ${monthTitle(g, x.month)} auction`, ref: x.id, amount: x.prizeAmount }));
  data.prizes.filter(p => p.allocationId === a.id && p.disbursed).forEach(p =>
    out.push({ id: `pd-${p.id}`, date: p.disbursementDate || '', kind: 'Prize Received', text: `Prize paid (${payModeLabel(p.mode)})`, ref: p.reference || '', amount: p.amount }));
  return out.sort((x, y) => y.date.localeCompare(x.date));
};

const th = 'px-3 py-2 font-semibold';
const headCls = 'bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500';

export const MemberStatement: React.FC<{ group: ChitGroupRec; allocation: ChitAllocation; name: string }> = ({ group, allocation: a, name }) => {
  const { data } = useChit();
  const [tab, setTab] = useState('statement');
  const [kind, setKind] = useState('all');
  const s = memberSummary(data, group, a);

  // The next month is shown as a projection so an unapplied credit is visible before the group advances.
  const last = Math.min(group.durationMonths, group.currentMonth + 1);
  const months = monthsOf(group, a, last).map(m => ({ m, r: rowFor(data, group, a, m), projected: m > group.currentMonth }));

  const credits = data.credits.filter(c => c.allocationId === a.id).sort((x, y) => x.month - y.month);
  // Credits are consumed oldest first.
  let consumed = s.creditApplied;
  const creditRows = credits.map(c => {
    let status = { label: 'Historical · not set off', tone: 'slate' as 'slate' | 'green' | 'amber' | 'blue' };
    if (c.adjustsSubscription) {
      const used = Math.min(consumed, c.amount);
      consumed = round2(consumed - used);
      status = c.amount === 0 ? { label: 'Nil credit', tone: 'slate' }
        : used >= c.amount ? { label: 'Applied', tone: 'green' }
        : used > 0 ? { label: 'Partly applied', tone: 'amber' }
        : { label: 'Available', tone: 'blue' };
    }
    return { c, status };
  });

  const entries = entriesFor(data, group, a).filter(e => kind === 'all' || e.kind === kind);

  return (
    <div className="space-y-3 text-xs">
      <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {([
          ['Subscriptions to date', s.instalments, 'default'],
          ['Credit applied', s.creditApplied, s.creditApplied ? 'good' : 'muted'],
          ['Collected', s.paid, 'good'],
          ['Outstanding balance', s.outstanding, s.outstanding > 0 ? 'bad' : 'muted'],
          ['Available dividend credit', s.availableCredit, s.availableCredit ? 'good' : 'muted'],
        ] as [string, number, 'default' | 'good' | 'bad' | 'muted'][]).map(([k, v, tone]) => (
          <div key={k} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <dt className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">{k}</dt>
            <dd className="mt-1 text-sm"><Money value={v} bold tone={tone} /></dd>
          </div>
        ))}
      </dl>

      <Tabs
        variant="pills"
        className="w-fit"
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: 'statement', label: 'Monthly Statement' },
          { id: 'credits', label: 'Dividend Credits', count: credits.length },
          { id: 'transactions', label: 'Transactions' },
        ]}
      />

      {tab === 'statement' && (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[760px]">
            <thead className={headCls}>
              <tr>
                <th className={`${th} text-left`}>Month</th>
                <th className={`${th} text-right`}>Subscription</th>
                <th className={`${th} text-right`}>Dividend Received</th>
                <th className={`${th} text-right`}>Credit Applied</th>
                <th className={`${th} text-right`}>Payable After Adjustment</th>
                <th className={`${th} text-right`}>Collected</th>
                <th className={`${th} text-right`}>Remaining Credit</th>
                <th className={`${th} text-right`}>Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {months.map(({ m, r, projected }) => {
                const received = sum(credits.filter(c => c.month === m).map(c => c.amount));
                return (
                  <tr key={m} className={projected ? 'bg-blue-50/40' : ''}>
                    <td className="px-3 py-2 whitespace-nowrap font-semibold text-slate-900">{m} · {monthLabel(group, m)} {projected && <Pill tone="blue">Projected</Pill>}</td>
                    <td className="px-3 py-2 text-right"><Money value={r.instalment} /></td>
                    <td className="px-3 py-2 text-right"><Money value={received} tone={received ? 'good' : 'muted'} /></td>
                    <td className="px-3 py-2 text-right">{r.creditApplied > 0 && <span className="text-emerald-700">−</span>}<Money value={r.creditApplied} tone={r.creditApplied ? 'good' : 'muted'} /></td>
                    <td className="px-3 py-2 text-right"><Money value={r.netPayable} bold /></td>
                    <td className="px-3 py-2 text-right"><Money value={r.received} tone={r.received ? 'good' : 'muted'} /></td>
                    <td className="px-3 py-2 text-right"><Money value={r.creditRemaining} tone={r.creditRemaining ? 'good' : 'muted'} /></td>
                    <td className="px-3 py-2 text-right">{projected ? <span className="text-slate-300">—</span> : <Money value={Math.max(0, r.balance)} tone={r.balance > 0 ? 'bad' : 'muted'} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'credits' && (creditRows.length === 0 ? (
        <EmptyNote>No dividend credits yet. They appear here after a dividend is distributed.</EmptyNote>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[760px]">
            <thead className={headCls}>
              <tr>
                <th className={`${th} text-left`}>Date</th>
                <th className={`${th} text-left`}>Member</th>
                <th className={`${th} text-left`}>Chit Group</th>
                <th className={`${th} text-left`}>Auction Month</th>
                <th className={`${th} text-left`}>Auction Reference</th>
                <th className={`${th} text-right`}>Dividend Credit</th>
                <th className={`${th} text-left`}>Credit Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {creditRows.map(({ c, status }) => (
                <tr key={c.id}>
                  <td className="px-3 py-2 whitespace-nowrap">{formatDate(c.date)}</td>
                  <td className="px-3 py-2">{name} <span className="font-mono text-slate-400">{a.profileId}</span></td>
                  <td className="px-3 py-2 font-mono">{group.id}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{monthTitle(group, c.month)}</td>
                  <td className="px-3 py-2 font-mono text-slate-500">{auctionOf(data, group.id, c.month)?.id}</td>
                  <td className="px-3 py-2 text-right">
                    <Money value={c.amount} tone="good" bold />
                    {c.reason && <p className="text-[10px] text-amber-700">Adjusted: {c.reason}</p>}
                  </td>
                  <td className="px-3 py-2"><Pill tone={status.tone}>{status.label}</Pill></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {tab === 'transactions' && (
        <>
          <select aria-label="Transaction category" value={kind} onChange={e => setKind(e.target.value)} className={filterCls}>
            <option value="all">All categories</option>
            {Object.keys(KIND_TONE).map(k => <option key={k} value={k}>{k}</option>)}
          </select>
          {entries.length === 0 ? <EmptyNote>No entries in this category.</EmptyNote> : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[640px]">
                <thead className={headCls}>
                  <tr><th className={`${th} text-left`}>Date</th><th className={`${th} text-left`}>Type</th><th className={`${th} text-left`}>Details</th><th className={`${th} text-left`}>Reference</th><th className={`${th} text-right`}>Amount</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entries.map(e => (
                    <tr key={e.id}>
                      <td className="px-3 py-2 whitespace-nowrap">{formatDate(e.date)}</td>
                      <td className="px-3 py-2"><Pill tone={KIND_TONE[e.kind]}>{e.kind}</Pill></td>
                      <td className="px-3 py-2 text-slate-700">{e.text}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">{e.ref || '—'}</td>
                      <td className="px-3 py-2 text-right">{e.amount !== undefined ? <Money value={e.amount} tone={e.kind === 'Penalty' ? 'bad' : 'default'} /> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};

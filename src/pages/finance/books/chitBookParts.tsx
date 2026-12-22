import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useERP } from '../../../context/ERPContext';
import { ChitRef, DeptBookEntry } from '../../../types';
import { useChit } from '../../chit/chitStore';
import { buildLedger, dividendCredited, sum } from '../../chit/chitCalc';
import { Amount, Field, inr, inputCls } from '../../treasury/treasuryUi';
import { r2 } from '../../treasury/treasuryStore';
import { Tile } from '../../treasury/TreasuryPages';
import { expensePaid, useFinanceBooks } from './financeBooksStore';

/**
 * Chit Funds pieces used by the shared departmental book pages: scheme / group / member context on entries,
 * and the obligations that make committed chit money visible before any surplus is sent to Central.
 */

/** Group (→ scheme), member, instalment and auction for a manual chit entry. */
export const ChitContextFields: React.FC<{ value: ChitRef; onChange: (v: ChitRef) => void; needMember: boolean; onMemberName: (name: string) => void }> = ({ value, onChange, needMember, onMemberName }) => {
  const { data } = useChit();
  const group = data.groups.find(g => g.id === value.groupId);
  const scheme = group && data.schemes.find(s => s.id === group.schemeId);
  const members = data.allocations.filter(a => a.groupId === value.groupId).sort((a, b) => a.ticketNumber - b.ticketNumber);
  const auctions = data.auctions.filter(a => a.groupId === value.groupId && a.status === 'conducted');
  const { nameOf } = useNames();
  return (
    <>
      <Field label="Chit group" required={needMember}>
        <select value={value.groupId || ''} onChange={e => { const g = data.groups.find(x => x.id === e.target.value); onChange({ groupId: g?.id, schemeId: g?.schemeId }); onMemberName(''); }} className={inputCls}>
          <option value="">{needMember ? 'Select group…' : 'Not group-specific'}</option>
          {data.groups.map(g => <option key={g.id} value={g.id}>{g.id} · {g.name}</option>)}
        </select>
      </Field>
      <Field label="Chit scheme"><div className={`${inputCls} bg-slate-50 truncate`}>{scheme ? `${scheme.id} · ${scheme.name}` : '—'}</div></Field>
      <Field label="Member" required={needMember}>
        <select value={value.allocationId || ''} disabled={!group} onChange={e => { const a = members.find(x => x.id === e.target.value); onChange({ ...value, allocationId: a?.id, ticketNumber: a?.ticketNumber }); onMemberName(a ? nameOf(a.id) : ''); }} className={inputCls}>
          <option value="">{group ? 'Select member…' : 'Choose a group first'}</option>
          {members.map(a => <option key={a.id} value={a.id}>#{a.ticketNumber} · {nameOf(a.id)}</option>)}
        </select>
      </Field>
      <Field label="Instalment no.">
        <input type="number" min={1} max={group?.durationMonths} value={value.month ?? ''} disabled={!group} onChange={e => onChange({ ...value, month: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
      </Field>
      <Field label="Auction reference">
        <select value={value.auctionId || ''} disabled={!group} onChange={e => onChange({ ...value, auctionId: e.target.value || undefined })} className={inputCls}>
          <option value="">None</option>
          {auctions.map(a => <option key={a.id} value={a.id}>Month {a.month} · #{a.ticketNumber} · {inr(a.prizeAmount || 0)}</option>)}
        </select>
      </Field>
    </>
  );
};

/** Member names from the Profile Master through the chit allocation. */
export const useNames = () => {
  const { data } = useChit();
  const { getProfileById } = useERP();
  return { nameOf: (allocationId?: string) => { const a = data.allocations.find(x => x.id === allocationId); return (a && getProfileById(a.profileId)?.name) || a?.profileId || '—'; } };
};

/** Short "scheme · group · #ticket" and "M3 · auction" texts for registers. */
export const chitRefText = (r?: ChitRef) => (r?.groupId ? `${r.groupId}${r.ticketNumber ? ` · #${r.ticketNumber}` : ''}` : '—');
export const chitStepText = (r?: ChitRef) => [r?.month && `M${r.month}`, r?.auctionId && 'auction', r?.receiptNumber].filter(Boolean).join(' · ') || '—';

export interface ChitObligations {
  available: number; pendingPrizes: number; verifiedPrizes: number; unpaidExpenses: number;
  committed: number; surplus: number; dividendOutstanding: number; subscriptionDues: number; prizeCount: number;
}

/** What chit money is already owed. Surplus = cash + bank − (unpaid prizes + approved unpaid expenses). */
export const useChitObligations = (): ChitObligations => {
  const { data } = useChit();
  const { ledgerBalance, accounts, expenses } = useFinanceBooks();
  const available = r2(ledgerBalance('cash') + accounts.reduce((s, a) => s + ledgerBalance(a.id), 0));
  const unpaid = data.prizes.filter(p => !p.disbursed);
  const pendingPrizes = sum(unpaid.map(p => p.amount));
  const verifiedPrizes = sum(unpaid.filter(p => p.verification === 'verified').map(p => p.amount));
  const unpaidExpenses = r2(expenses.filter(x => ['Approved', 'Pending Payment', 'Partially Paid'].includes(x.status)).reduce((s, x) => s + x.amount - expensePaid(x), 0));
  const committed = r2(pendingPrizes + unpaidExpenses);
  const dividendOutstanding = sum(data.dividends.filter(d => d.eligible).map(d => d.eligibleAmount - dividendCredited(data, d.id)));
  const subscriptionDues = sum(data.groups.filter(g => g.status !== 'closed').flatMap(g => buildLedger(data, g, g.currentMonth).map(r => r.balance)));
  return { available, pendingPrizes, verifiedPrizes, unpaidExpenses, committed, surplus: r2(available - committed), dividendOutstanding, subscriptionDues, prizeCount: unpaid.length };
};

export const ChitObligationsPanel: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const o = useChitObligations();
  return (
    <section aria-labelledby="chit-obl" className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3 text-xs">
      <h3 id="chit-obl" className="flex items-center gap-1.5 text-sm font-bold text-amber-900"><AlertTriangle className="w-4 h-4" aria-hidden />Committed chit money — not free surplus</h3>
      <div className={`grid gap-3 ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4 xl:grid-cols-7'}`}>
        <Tile label="Available cash + bank" value={inr(o.available)} hint="Chit Funds books today" />
        <Tile label="Prize payables" value={<Amount value={o.pendingPrizes} tone="out" />} hint={`${o.prizeCount} declared, unpaid · ${inr(o.verifiedPrizes)} verified`} tone="warn" />
        <Tile label="Approved expenses unpaid" value={<Amount value={o.unpaidExpenses} tone="out" />} hint="Operational payables" />
        <Tile label="Refunds payable" value="Not tracked" hint="Record refunds as Member Refund when paid" />
        <Tile label="Available surplus" value={<Amount value={o.surplus} tone={o.surplus < 0 ? 'out' : 'in'} bold />} hint="Available − committed" tone={o.surplus < 0 ? 'warn' : 'in'} />
        {!compact && <Tile label="Dividend credits pending" value={inr(o.dividendOutstanding)} hint="Member ledger only — not cash" />}
        {!compact && <Tile label="Subscription dues" value={inr(o.subscriptionDues)} hint="Receivable — not collected money" />}
      </div>
    </section>
  );
};

/** Chit-specific cash tiles: subscriptions, prize payouts, refunds and expenses within the selected range. */
export const ChitCashTiles: React.FC<{ entries: DeptBookEntry[] }> = ({ entries }) => {
  const live = entries.filter(e => !e.reversedBy && !e.reversalOf);
  const total = (f: (e: DeptBookEntry) => boolean) => r2(live.filter(f).reduce((s, e) => s + e.amount, 0));
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <Tile label="Member subscriptions received" value={<Amount value={total(e => /Subscription/.test(e.category || ''))} tone="in" />} hint="Actual cash collected, incl. arrears" tone="in" />
      <Tile label="Prize amounts paid in cash" value={<Amount value={total(e => e.category === 'Prize Amount Disbursement')} tone="out" />} hint="Only prizes actually paid" tone="out" />
      <Tile label="Member refunds" value={<Amount value={total(e => e.category === 'Member Refund')} tone="out" />} />
      <Tile label="Operational cash expenses" value={<Amount value={total(e => e.category === 'Expense Payment')} tone="out" />} />
    </div>
  );
};

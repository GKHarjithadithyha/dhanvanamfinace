import React, { useMemo, useState } from 'react';
import { Building2, CheckCircle2, Gavel, HandCoins, Lock, Pencil } from 'lucide-react';
import { DataTable, Column } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import { formatDate } from '../../utils/formatters';
import { useChit } from './chitStore';
import { auctionFigures, eligibleForDividend, isAuctionLocked, isDistributed, monthLabel, splitDividend, todayStr } from './chitCalc';
import { DividendDistributionModal } from './DividendDistributionModal';
import { ChitAuction, ChitGroupRec } from './chitTypes';
import { AuctionStatusPill, Field, FormError, Money, Pill, filterCls, inputCls, primaryBtn, secondaryBtn, useMemberLookup } from './chitUi';

interface Row {
  id: string;
  month: string;
  monthNo: number;
  date: string;
  status: string;
  winner: string;
  ticket: string;
  prize: number | string;
  discount: number | string;
  remarks: string;
  auction: ChitAuction;
}

type Navigate = (tabId: string, subTabId?: string) => void;

export const AuctionRegisterView: React.FC<{ group: ChitGroupRec; onNavigate?: Navigate }> = ({ group, onNavigate }) => {
  const { data } = useChit();
  const lookup = useMemberLookup();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [distributingId, setDistributingId] = useState<string | null>(null);
  const editing = data.auctions.find(a => a.id === editingId);
  const distributing = data.auctions.find(a => a.id === distributingId);
  const [monthFilter, setMonthFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const rows: Row[] = useMemo(
    () =>
      data.auctions
        .filter(a => a.groupId === group.id)
        .sort((a, b) => a.month - b.month)
        .map(a => {
          const done = a.status === 'conducted';
          return {
            id: a.id,
            month: `Month ${a.month} · ${monthLabel(group, a.month)}`,
            monthNo: a.month,
            date: formatDate(done && a.auctionDate ? a.auctionDate : a.scheduledDate),
            status: a.status,
            winner: done ? lookup.nameOf(a.winnerAllocationId) : '',
            ticket: done && a.ticketNumber ? `#${a.ticketNumber}` : '',
            prize: done ? a.prizeAmount ?? '' : '',
            discount: done && a.discountAmount !== undefined ? a.discountAmount : '',
            remarks: a.remarks || '',
            auction: a,
          };
        })
        .filter(r => (monthFilter === 'all' || r.monthNo === Number(monthFilter)) && (statusFilter === 'all' || r.status === statusFilter)),
    [data.auctions, group, lookup, monthFilter, statusFilter]
  );

  const money = (v: number | string, bold = false) => (v === '' ? <span className="text-slate-300">—</span> : <Money value={Number(v)} bold={bold} />);

  const columns: Column<Row>[] = [
    { header: 'Auction Month', accessor: 'month', render: (_v, r) => <span className="font-semibold text-slate-900 whitespace-nowrap">{r.month}</span> },
    { header: 'Auction Date', accessor: 'date', render: (_v, r) => <span className="whitespace-nowrap">{r.date}</span> },
    { header: 'Status', accessor: 'status', render: (_v, r) => <AuctionStatusPill status={r.auction.status} /> },
    { header: 'Winner Name', accessor: 'winner', render: (_v, r) => (r.winner ? <span className="font-semibold text-slate-900">{r.winner}</span> : <span className="text-slate-300">—</span>) },
    { header: 'Ticket No.', accessor: 'ticket', render: (_v, r) => (r.ticket ? <span className="font-mono font-bold">{r.ticket}</span> : <span className="text-slate-300">—</span>) },
    { header: 'Bid / Prize Amount', accessor: 'prize', className: 'text-right', render: (_v, r) => money(r.prize, true) },
    { header: 'Auction Discount', accessor: 'discount', className: 'text-right', render: (_v, r) => money(r.discount) },
    {
      header: 'Dividend',
      render: (_v, r) => {
        const a = r.auction;
        if (a.status !== 'conducted' || !(a.dividendAmount! > 0)) return <span className="text-slate-300">—</span>;
        if (isDistributed(data, group.id, a.month)) {
          return (
            <button type="button" className="hover:opacity-80" aria-label={`View distribution for month ${a.month}`} onClick={() => setDistributingId(a.id)}>
              <Pill tone="green">Distributed</Pill>
            </button>
          );
        }
        return (
          <button type="button" disabled={group.status === 'closed'} onClick={() => setDistributingId(a.id)} className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-[11px] font-semibold whitespace-nowrap disabled:opacity-40">
            <HandCoins className="w-3 h-3" /><span>Distribute</span>
          </button>
        );
      },
    },
    { header: 'Remarks', accessor: 'remarks', render: (_v, r) => <span className="text-slate-500">{r.remarks || '—'}</span> },
    {
      header: 'Action',
      className: 'text-right',
      render: (_v, r) => {
        const done = r.auction.status === 'conducted';
        const recorded = done || r.auction.status === 'agent_chit';
        const locked = done && isAuctionLocked(data, group.id, r.auction.month);
        return (
          <div className="flex justify-end">
            <button
              type="button"
              disabled={group.status === 'closed'}
              onClick={() => setEditingId(r.auction.id)}
              className={recorded
                ? 'inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700 text-[11px] font-semibold disabled:opacity-40'
                : 'inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold whitespace-nowrap disabled:opacity-40'}
            >
              {locked ? <Lock className="w-3 h-3" /> : recorded ? <Pencil className="w-3 h-3" /> : <Gavel className="w-3 h-3" />}
              <span>{locked ? 'View' : recorded ? 'Edit' : 'Enter Result'}</span>
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <>
      <p className="text-xs text-slate-500 mb-3">
        Auctions are conducted outside the software. Enter the result once it is over — every figure is stored exactly as you type it.
      </p>
      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={r => r.id}
        compact
        printable
        searchPlaceholder="Search month, winner, remarks..."
        exportFileName={`chit_${group.id}_auction_details`}
        printTitle={`${group.name} — Auction Details`}
        emptyTitle="No auction months match"
        filterComponent={
          <div className="flex items-center gap-2">
            <select aria-label="Auction month" value={monthFilter} onChange={e => setMonthFilter(e.target.value)} className={filterCls}>
              <option value="all">All months</option>
              {Array.from({ length: group.durationMonths }, (_, i) => i + 1).map(m => <option key={m} value={m}>Month {m} · {monthLabel(group, m)}</option>)}
            </select>
            <select aria-label="Auction status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className={filterCls}>
              <option value="all">All statuses</option>
              <option value="not_conducted">Not Conducted</option>
              <option value="conducted">Conducted</option>
              <option value="postponed">Postponed</option>
              <option value="agent_chit">Agent Chit</option>
            </select>
          </div>
        }
      />
      {editing && (
        <AuctionEntryModal
          group={group}
          auction={editing}
          onClose={() => setEditingId(null)}
          onDistribute={() => { setEditingId(null); setDistributingId(editing.id); }}
        />
      )}
      {distributing && <DividendDistributionModal group={group} auction={distributing} onClose={() => setDistributingId(null)} onNavigate={onNavigate} />}
    </>
  );
};

const COMMISSION_PCTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20];

const numStr = (v?: number) => (v === undefined ? '' : String(v));

/** Entry form for an auction finalised offline. Commission and dividend are a frontend preview of the entered values. */
const AuctionEntryModal: React.FC<{ group: ChitGroupRec; auction: ChitAuction; onClose: () => void; onDistribute: () => void }> = ({ group, auction, onClose, onDistribute }) => {
  const { data, recordAuction, setAuctionStatus } = useChit();
  const lookup = useMemberLookup();
  const locked = auction.status === 'conducted' && isAuctionLocked(data, group.id, auction.month);

  const [status, setStatus] = useState<ChitAuction['status']>(auction.status === 'not_conducted' ? 'conducted' : auction.status);
  const [auctionDate, setAuctionDate] = useState(auction.auctionDate || (auction.scheduledDate <= todayStr() ? auction.scheduledDate : todayStr()));
  const [winnerId, setWinnerId] = useState(auction.winnerAllocationId || '');
  const [pool, setPool] = useState(String(auction.poolAmount));
  const [prize, setPrize] = useState(numStr(auction.prizeAmount));
  const [pct, setPct] = useState(String(auction.commissionPct ?? group.foremanCommissionPct));
  const [remarks, setRemarks] = useState(auction.remarks || '');
  const [rescheduled, setRescheduled] = useState(auction.scheduledDate);
  const [error, setError] = useState<string | null>(null);

  const priorWinners = new Set(
    data.auctions.filter(a => a.groupId === group.id && a.id !== auction.id && a.winnerAllocationId).map(a => a.winnerAllocationId)
  );
  const candidates = data.allocations
    .filter(a => a.groupId === group.id && !priorWinners.has(a.id))
    .sort((a, b) => a.ticketNumber - b.ticketNumber);
  const winner = candidates.find(c => c.id === winnerId);

  // Saved results show their stored figures; any edit switches back to a live calculation.
  const dirty =
    auction.status !== 'conducted' ||
    winnerId !== auction.winnerAllocationId ||
    auctionDate !== auction.auctionDate ||
    Number(pool) !== auction.poolAmount ||
    Number(prize) !== auction.prizeAmount ||
    Number(pct) !== auction.commissionPct ||
    remarks !== (auction.remarks || '');
  const live = auctionFigures(Number(pool) || 0, Number(pct) || 0, Number(prize) || 0);
  const figs = dirty
    ? live
    : { commission: auction.commissionAmount ?? 0, netPool: auction.poolAmount - (auction.commissionAmount ?? 0), dividend: auction.dividendAmount ?? 0, discount: auction.discountAmount ?? 0 };
  const hasValues = Number(pool) > 0 && Number(prize) > 0;
  const tooHigh = hasValues && figs.dividend < 0;
  const members = eligibleForDividend(data, group.id, auction.month, winnerId || undefined);
  const eligibleCount = winnerId ? members.length : Math.max(0, members.length - 1);
  const shares = splitDividend(Math.max(0, figs.dividend), eligibleCount);
  const distributed = isDistributed(data, group.id, auction.month);
  const saved = status === 'conducted' && !dirty;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (status === 'conducted' && tooHigh) return setError('The winning amount cannot exceed the net pool.');
    const res =
      status === 'conducted'
        ? recordAuction(auction.id, {
            auctionDate, winnerAllocationId: winnerId, poolAmount: Number(pool), prizeAmount: Number(prize),
            discountAmount: Math.max(0, live.discount), commissionPct: Number(pct), commissionAmount: live.commission,
            dividendAmount: live.dividend, remarks,
          })
        : setAuctionStatus(auction.id, { status, remarks, scheduledDate: status === 'postponed' ? rescheduled : undefined });
    if (!res.ok) return setError(res.error);
    // A conducted result stays open so the dividend can be distributed next.
    if (status !== 'conducted') onClose();
    else setError(null);
  };

  const statusBtn = (s: ChitAuction['status'], label: string) => (
    <button
      key={s}
      type="button"
      onClick={() => { setStatus(s); setError(null); }}
      className={`flex-1 px-3 py-2 text-xs font-semibold border-r last:border-r-0 border-slate-200 transition-colors ${
        status === s ? (s === 'agent_chit' ? 'bg-indigo-600 text-white' : 'bg-emerald-600 text-white') : 'bg-white text-slate-600 hover:bg-slate-50'
      }`}
    >
      {label}
    </button>
  );
  const ro = `${inputCls} bg-slate-50 text-slate-700`;
  const num = `${inputCls} font-mono`;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Auction Details — Month ${auction.month} · ${monthLabel(group, auction.month)}`}
      subtitle={`${group.name} · scheduled ${formatDate(auction.scheduledDate)}`}
      maxWidth="2xl"
    >
      <form onSubmit={submit} className="text-xs">
        {locked && (
          <div className="mb-4 flex items-start space-x-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
            <Lock className="w-4 h-4 shrink-0 mt-px" />
            <span>Dividend credits or a prize payment already exist for this month, so the recorded result is locked.</span>
          </div>
        )}

        <div className="flex rounded-lg border border-slate-200 overflow-hidden mb-4" role="group" aria-label="Auction status">
          {statusBtn('conducted', 'Conducted')}
          {statusBtn('postponed', 'Postponed')}
          {statusBtn('not_conducted', 'Not Conducted')}
          {statusBtn('agent_chit', 'Agent Chit')}
        </div>

        {status === 'conducted' ? (
          <fieldset disabled={locked} className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Field label="Chit group"><input readOnly value={`${group.id}`} className={`${ro} font-mono`} /></Field>
              <Field label="Auction month"><input readOnly value={`Month ${auction.month}`} className={ro} /></Field>
              <Field label="Auction date" required><input type="date" required value={auctionDate} onChange={e => setAuctionDate(e.target.value)} className={inputCls} /></Field>
              <Field label="Winning member" required className="col-span-2">
                <select required value={winnerId} onChange={e => { setWinnerId(e.target.value); setError(null); }} className={inputCls}>
                  <option value="">Select member…</option>
                  {candidates.map(c => <option key={c.id} value={c.id}>#{c.ticketNumber} · {lookup.nameOf(c.id)}</option>)}
                </select>
              </Field>
              <Field label="Ticket number"><input readOnly value={winner ? `#${winner.ticketNumber}` : ''} placeholder="Auto from member" className={`${ro} font-mono`} /></Field>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Field label="Monthly pool amount (₹)" required><input type="number" min={0.01} step="0.01" required value={pool} onChange={e => { setPool(e.target.value); setError(null); }} className={num} /></Field>
              <Field label="Winning amount (₹)" required>
                <input type="number" min={0.01} step="0.01" required value={prize} aria-invalid={tooHigh} onChange={e => { setPrize(e.target.value); setError(null); }} className={`${num} font-bold ${tooHigh ? 'border-rose-400' : ''}`} />
                {tooHigh && <p role="alert" className="mt-1 text-[10px] text-rose-600">Cannot exceed the net pool of ₹{figs.netPool.toLocaleString('en-IN')}.</p>}
              </Field>
              <Field label="Foreman commission %">
                <select value={pct} onChange={e => setPct(e.target.value)} className={inputCls}>
                  {[...new Set([...COMMISSION_PCTS, Number(pct)])].sort((a, b) => a - b).map(p => <option key={p} value={p}>{p}%</option>)}
                </select>
              </Field>
            </div>
            <Field label="Remarks"><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} placeholder="Optional" /></Field>
          </fieldset>
        ) : status === 'agent_chit' ? (
          <div role="status" className="flex items-start space-x-3 rounded-lg border-2 border-indigo-200 bg-indigo-50 px-4 py-3">
            <Building2 className="w-5 h-5 shrink-0 text-indigo-600" aria-hidden />
            <div>
              <p className="text-sm font-bold text-indigo-900">Auction Not Conducted – Agent Chit</p>
              <p className="mt-0.5 text-indigo-800">No winning member or auction details are required. Save to mark this month as Agent Chit.</p>
            </div>
          </div>
        ) : (
          <div className="space-y-3 max-w-lg">
            <p className="text-slate-500">No winner details are needed while the auction is {status === 'postponed' ? 'postponed' : 'not conducted'}.</p>
            {status === 'postponed' && (
              <Field label="Rescheduled date"><input type="date" value={rescheduled} onChange={e => setRescheduled(e.target.value)} className={inputCls} /></Field>
            )}
            <Field label="Remarks"><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} placeholder="e.g. Postponed — quorum not available" /></Field>
          </div>
        )}

        {status === 'conducted' && (
          <section className="mt-4 rounded-lg border border-slate-200" aria-labelledby="dividend-section">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-3 py-2">
              <h4 id="dividend-section" className="text-sm font-bold text-slate-900">Dividend Distribution</h4>
              {distributed ? <Pill tone="green">Distributed</Pill> : saved ? <Pill tone="amber">Pending distribution</Pill> : <Pill tone="slate">Preview</Pill>}
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 px-3 py-2" aria-live="polite">
              {([
                ['Monthly pool', Number(pool) || 0],
                [`Foreman commission (${pct}%)`, figs.commission],
                ['Net pool', figs.netPool],
                ['Winning amount', Number(prize) || 0],
                ['Distributable dividend', hasValues && !tooHigh ? figs.dividend : null],
                ['Eligible members (excluding winner)', eligibleCount],
                ['Suggested individual dividend', hasValues && !tooHigh && shares.length ? shares[shares.length - 1] : null],
              ] as [string, number | null][]).map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-1.5">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="text-right">
                    {v === null ? <span className="text-slate-300">—</span> : k.startsWith('Eligible') ? <span className="font-mono font-semibold">{v}</span> : <Money value={v} bold={k.startsWith('Distributable') || k.startsWith('Suggested')} />}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <p className="text-[11px] text-slate-500">
                {distributed ? 'Member accounts have been credited for this auction.'
                  : !saved ? 'Save the auction result to enable distribution.'
                  : figs.dividend <= 0 ? 'There is no dividend to distribute for this result.'
                  : 'Result saved. Review the member-wise credits next.'}
              </p>
              {saved && (distributed || (figs.dividend > 0 && eligibleCount > 0 && group.status !== 'closed')) && (
                <button type="button" className={distributed ? secondaryBtn : primaryBtn} onClick={onDistribute}>
                  {distributed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <HandCoins className="w-3.5 h-3.5" />}
                  <span>{distributed ? 'View Distribution' : 'Distribute Dividend to Members'}</span>
                </button>
              )}
            </div>
          </section>
        )}

        <div className="mt-4 space-y-3">
          <FormError message={error} />
          <div className="flex justify-end space-x-2">
            <button type="button" className={secondaryBtn} onClick={onClose}>{locked || saved ? 'Close' : 'Cancel'}</button>
            {!locked && !saved && <button type="submit" className={primaryBtn}>{status === 'conducted' ? 'Save Auction Details' : 'Save Status'}</button>}
          </div>
        </div>
      </form>
    </Modal>
  );
};

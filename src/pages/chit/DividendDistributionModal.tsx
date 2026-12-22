import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, BookUser, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { formatDate } from '../../utils/formatters';
import { useChit } from './chitStore';
import { eligibleForDividend, isDistributed, monthTitle, round2, splitDividend, sum } from './chitCalc';
import { ChitAuction, ChitGroupRec } from './chitTypes';
import { FormError, Money, Pill, inr, primaryBtn, secondaryBtn, useMemberLookup } from './chitUi';

type Navigate = (tabId: string, subTabId?: string) => void;
type Step = 'edit' | 'confirm' | 'done';

interface Line {
  allocationId: string;
  calculated: number;
  value: string;
  reason: string;
}

const parse = (v: string) => (v.trim() === '' ? NaN : Number(v));

const amountError = (v: string) => {
  const n = parse(v);
  if (!Number.isFinite(n)) return 'Enter an amount (0 or more).';
  if (n < 0) return 'Cannot be negative.';
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return 'Use at most two decimals.';
  return '';
};

/** Frontend demonstration: review, reconcile and confirm member-wise dividend credits for one auction. */
export const DividendDistributionModal: React.FC<{
  group: ChitGroupRec;
  auction: ChitAuction;
  onClose: () => void;
  onNavigate?: Navigate;
}> = ({ group, auction, onClose, onNavigate }) => {
  const { data, distributeDividend, advanceMonth } = useChit();
  const lookup = useMemberLookup();

  const distributed = isDistributed(data, group.id, auction.month);
  const pool = auction.dividendAmount ?? 0;
  const credits = data.credits.filter(c => c.groupId === group.id && c.month === auction.month);

  const [step, setStep] = useState<Step>('edit');
  const [lines, setLines] = useState<Line[]>(() => {
    const eligible = eligibleForDividend(data, group.id, auction.month, auction.winnerAllocationId);
    const shares = splitDividend(pool, eligible.length);
    return eligible.map((a, i) => ({ allocationId: a.id, calculated: shares[i], value: shares[i].toFixed(2), reason: '' }));
  });
  const [error, setError] = useState<string | null>(null);

  const evenShare = useMemo(() => splitDividend(pool, lines.length), [pool, lines.length]);
  const roundingNote = evenShare.length > 1 && evenShare[0] !== evenShare[evenShare.length - 1];

  const allocated = sum(lines.map(l => parse(l.value) || 0));
  const difference = round2(pool - allocated);
  const adjusted = (l: Line) => !amountError(l.value) && parse(l.value) !== l.calculated;
  const invalidCount = lines.filter(l => amountError(l.value)).length;
  const missingReasons = lines.filter(l => adjusted(l) && !l.reason.trim()).length;
  const blockers = [
    lines.length === 0 && 'There are no eligible members.',
    invalidCount > 0 && `${invalidCount} amount(s) need correction.`,
    difference > 0 && `Allocate the remaining ${inr(difference)}.`,
    difference < 0 && `Remove the excess ${inr(-difference)}.`,
    missingReasons > 0 && `Add a reason for ${missingReasons} adjusted credit(s).`,
  ].filter(Boolean) as string[];

  const set = (id: string, change: Partial<Line>) => {
    setError(null);
    setLines(ls => ls.map(l => (l.allocationId === id ? { ...l, ...change } : l)));
  };

  const confirm = () => {
    const res = distributeDividend(
      auction.id,
      lines.map(l => ({ allocationId: l.allocationId, calculated: l.calculated, amount: round2(parse(l.value)), reason: l.reason }))
    );
    if (res.ok) setStep('done');
    else setError(res.error);
  };

  const view: Step = distributed ? 'done' : step;
  const nextMonth = auction.month + 1;
  const hasNext = nextMonth <= group.durationMonths;

  const goToCollection = () => {
    if (group.currentMonth === auction.month) {
      const res = advanceMonth(group.id);
      if (!res.ok) return setError((res as { error: string }).error);
    }
    onClose();
    onNavigate?.('chit', `group:${group.id}:collection`);
  };

  const winnerTicket = lookup.info(auction.winnerAllocationId)?.allocation.ticketNumber;
  const summary: [string, React.ReactNode][] = [
    ['Chit group', `${group.id} · ${group.name}`],
    ['Auction month', monthTitle(group, auction.month)],
    ['Auction reference', <span key="r" className="font-mono">{auction.id}</span>],
    ['Winning member', `#${winnerTicket} · ${lookup.nameOf(auction.winnerAllocationId)}`],
    ['Distributable dividend', <Money key="d" value={pool} bold />],
    ['Eligible members', distributed ? credits.length : lines.length],
    ['Suggested individual', <Money key="s" value={evenShare[evenShare.length - 1] ?? 0} />],
    ['Total allocated', <Money key="a" value={distributed ? sum(credits.map(c => c.amount)) : allocated} bold />],
    [!distributed && difference < 0 ? 'Excess allocation' : 'Remaining to allocate', <Money key="x" value={distributed ? 0 : Math.abs(difference)} bold tone={!distributed && difference !== 0 ? 'bad' : 'default'} />],
  ];

  const banner =
    difference === 0
      ? { cls: 'border-emerald-200 bg-emerald-50 text-emerald-800', icon: CheckCircle2, text: 'Reconciled: total credits equal the distributable dividend.' }
      : difference > 0
      ? { cls: 'border-amber-200 bg-amber-50 text-amber-800', icon: AlertTriangle, text: `Unallocated balance of ${inr(difference)}. Add it to one or more members before confirming.` }
      : { cls: 'border-rose-200 bg-rose-50 text-rose-700', icon: XCircle, text: `Excess allocation of ${inr(-difference)}. Reduce one or more credits before confirming.` };

  const footer =
    view === 'edit' ? (
      <>
        <span id="dist-blockers" className="mr-auto text-[11px] text-slate-500" aria-live="polite">{blockers[0] || 'Ready to review.'}</span>
        <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
        <button type="button" className={primaryBtn} disabled={blockers.length > 0} aria-describedby="dist-blockers" onClick={() => setStep('confirm')}>
          <span>Review Summary</span><ArrowRight className="w-3.5 h-3.5" />
        </button>
      </>
    ) : view === 'confirm' ? (
      <>
        <button type="button" className={secondaryBtn} onClick={() => setStep('edit')}>Back to Edit</button>
        <button type="button" className={primaryBtn} onClick={confirm}><CheckCircle2 className="w-3.5 h-3.5" /><span>Confirm Dividend Distribution</span></button>
      </>
    ) : (
      <>
        <button type="button" className={secondaryBtn} onClick={onClose}>Close</button>
        {onNavigate && (
          <button type="button" className={secondaryBtn} onClick={() => { onClose(); onNavigate('chit', 'chit_member_ledger'); }}>
            <BookUser className="w-3.5 h-3.5" /><span>Open Member Ledger</span>
          </button>
        )}
        {onNavigate && hasNext && group.status !== 'closed' && (
          <button type="button" className={primaryBtn} disabled={group.currentMonth === auction.month && group.status !== 'active'} onClick={goToCollection}>
            <span>{group.currentMonth === auction.month ? `Move to Month ${nextMonth} & Collect` : 'Open Collection'}</span><ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </>
    );

  const th = 'px-3 py-2 font-semibold';
  const rows = distributed
    ? [...credits]
        .sort((a, b) => (lookup.info(a.allocationId)?.allocation.ticketNumber ?? 0) - (lookup.info(b.allocationId)?.allocation.ticketNumber ?? 0))
        .map(c => ({ allocationId: c.allocationId, calculated: c.calculatedAmount, final: c.amount, reason: c.reason || '' }))
    : lines.map(l => ({ allocationId: l.allocationId, calculated: l.calculated as number | undefined, final: parse(l.value) || 0, reason: l.reason }));

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={view === 'done' ? 'Dividend Distribution' : view === 'confirm' ? 'Confirm Dividend Distribution' : 'Distribute Dividend to Members'}
      subtitle="Demonstration only · no cash, bank or ledger transaction is posted"
      maxWidth="4xl"
      footer={footer}
    >
      <div className="space-y-4 text-xs">
        {view === 'done' && (
          <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-px" aria-hidden />
            <span>
              <strong>Distributed.</strong> {inr(sum(credits.map(c => c.amount)))} credited to {credits.filter(c => c.amount > 0).length} member account(s)
              {credits[0] ? ` on ${formatDate(credits[0].date)}` : ''}.{hasNext ? ` The credit reduces each member's Month ${nextMonth} subscription.` : ''}
            </span>
          </div>
        )}

        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
          {summary.map(([k, v]) => (
            <div key={k}>
              <dt className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">{k}</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>

        {view === 'edit' && (
          <>
            <div role="status" className={`flex items-start gap-2 rounded-lg border px-3 py-2 ${banner.cls}`}>
              <banner.icon className="w-4 h-4 shrink-0 mt-px" aria-hidden />
              <span>{banner.text}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-slate-500">
                The winning member is excluded. Edits are never redistributed automatically.
                {roundingNote && ' Leftover paise are added one each to the first members so the split totals exactly.'}
              </p>
              <button type="button" className={secondaryBtn} onClick={() => setLines(ls => ls.map(l => ({ ...l, value: l.calculated.toFixed(2), reason: '' })))}>
                <RotateCcw className="w-3.5 h-3.5" /><span>Reset to Calculated</span>
              </button>
            </div>
          </>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[640px]">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" className={`${th} text-left`}>Member</th>
                <th scope="col" className={`${th} text-left`}>Member ID</th>
                <th scope="col" className={`${th} text-right`}>Calculated Dividend</th>
                <th scope="col" className={`${th} text-right`}>Final Dividend Credit</th>
                <th scope="col" className={`${th} text-left`}>{view === 'edit' ? 'Adjustment Reason' : 'Adjustment'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(r => {
                const info = lookup.info(r.allocationId);
                const line = lines.find(l => l.allocationId === r.allocationId);
                const err = view === 'edit' && line ? amountError(line.value) : '';
                const delta = r.calculated === undefined ? 0 : round2(r.final - r.calculated);
                const name = info?.name || '—';
                return (
                  <tr key={r.allocationId} className="align-top">
                    <td className="px-3 py-2 font-semibold text-slate-900">#{info?.allocation.ticketNumber} · {name}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">{info?.allocation.profileId}</td>
                    <td className="px-3 py-2 text-right">{r.calculated === undefined ? '—' : <Money value={r.calculated} tone="muted" />}</td>
                    <td className="px-3 py-2 text-right">
                      {view === 'edit' && line ? (
                        <>
                          <input
                            type="number" min={0} step="0.01" inputMode="decimal"
                            aria-label={`Final dividend credit for ${name}`}
                            aria-invalid={Boolean(err)}
                            aria-describedby={err ? `err-${r.allocationId}` : undefined}
                            value={line.value}
                            onChange={e => set(r.allocationId, { value: e.target.value })}
                            className={`w-32 rounded-md border p-1.5 text-right font-mono font-bold focus:outline-hidden focus:ring-2 focus:ring-emerald-500 ${err ? 'border-rose-400' : delta !== 0 ? 'border-amber-400 bg-amber-50' : 'border-slate-300 bg-white'}`}
                          />
                          {err && <p id={`err-${r.allocationId}`} role="alert" className="mt-1 text-[10px] text-rose-600">{err}</p>}
                        </>
                      ) : (
                        <Money value={r.final} tone="good" bold />
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {delta === 0 || err ? (
                        <span className="text-slate-300">—</span>
                      ) : (
                        <div className="space-y-1">
                          <Pill tone="amber">{delta > 0 ? '+' : '−'}{inr(Math.abs(delta))} adjusted</Pill>
                          {view === 'edit' ? (
                            <input
                              type="text"
                              aria-label={`Adjustment reason for ${name}`}
                              aria-invalid={!r.reason.trim()}
                              value={r.reason}
                              onChange={e => set(r.allocationId, { reason: e.target.value })}
                              placeholder="Reason (required)"
                              className={`block w-full rounded-md border p-1.5 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 ${r.reason.trim() ? 'border-slate-300' : 'border-amber-400'}`}
                            />
                          ) : (
                            <p className="text-slate-500">{r.reason}</p>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-slate-50 font-semibold">
              <tr>
                <td colSpan={2} className="px-3 py-2 text-slate-700">Total · {rows.length} members</td>
                <td className="px-3 py-2 text-right">{rows.every(r => r.calculated !== undefined) && <Money value={sum(rows.map(r => r.calculated!))} />}</td>
                <td className="px-3 py-2 text-right"><Money value={sum(rows.map(r => r.final))} bold /></td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <FormError message={error} />
      </div>
    </Modal>
  );
};

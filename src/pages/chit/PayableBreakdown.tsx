import React from 'react';
import { LedgerRow } from './chitCalc';
import { Money } from './chitUi';

/** How one month's payable amount was derived. */
export const PayableBreakdown: React.FC<{ row: LedgerRow }> = ({ row }) => {
  const lines: { label: string; value: number; sign?: '−'; strong?: boolean; tone?: 'good' | 'bad' | 'muted' }[] = [
    { label: 'Regular subscription', value: row.instalment },
    { label: 'Previous dividend credit available', value: row.creditAvailable, tone: row.creditAvailable ? 'good' : 'muted' },
    { label: 'Credit applied this month', value: row.creditApplied, sign: '−', tone: row.creditApplied ? 'good' : 'muted' },
    { label: 'Adjusted subscription payable', value: row.netPayable, strong: true },
    { label: 'Previous outstanding', value: row.previousOutstanding, tone: row.previousOutstanding ? 'bad' : 'muted' },
    { label: 'Penalty', value: row.penalty, tone: row.penalty ? 'bad' : 'muted' },
    { label: 'Total due', value: row.currentDue, strong: true },
    { label: 'Amount collected', value: row.received },
    { label: 'Outstanding balance', value: Math.max(0, row.balance), strong: true, tone: row.balance > 0 ? 'bad' : undefined },
    { label: 'Remaining credit carried forward', value: row.creditRemaining, tone: row.creditRemaining ? 'good' : 'muted' },
  ];
  return (
    <dl className="text-xs">
      {lines.map(l => (
        <div key={l.label} className={`flex items-center justify-between gap-4 py-2 border-b border-slate-100 ${l.strong ? 'font-bold text-slate-900' : 'text-slate-600'}`}>
          <dt>{l.label}</dt>
          <dd className="text-right">
            {l.sign && l.value > 0 && <span className="text-emerald-700">{l.sign}</span>}
            <Money value={l.value} tone={l.tone} bold={l.strong} />
          </dd>
        </div>
      ))}
    </dl>
  );
};

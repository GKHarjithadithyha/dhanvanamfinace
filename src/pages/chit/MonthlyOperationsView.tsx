import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, Building2, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Eye, FlaskConical, Gavel,
  HandCoins, History, Loader2, Pencil, RotateCcw, ShieldCheck, Users, Wallet, X,
} from 'lucide-react';
import { DataTable, Column } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import { StatCard } from '../../components/common/StatCard';
import { Tabs } from '../../components/common/Tabs';
import { formatDate } from '../../utils/formatters';
import { useChit } from './chitStore';
import { addMonths, monthLabel, todayStr } from './chitCalc';
import { ChitGroupRec } from './chitTypes';
import {
  AuctionCalc, DemoEntry, DemoScenario, DemoStatus, adjustmentFor, adjustmentHistory, calcAuction, calcFor,
  dividendOf, groupScenario, illustrativeScenario, isAgentChit, rupee, statusOf, winnerCandidates,
} from './chitDemo';
import { EmptyNote, Field, Pill, Section, filterCls, inputCls, primaryBtn, secondaryBtn, useMemberLookup } from './chitUi';

/*
 * Phase 1 UI preview: all state below lives in this component only. Nothing is written to the chit
 * store, collections, member ledgers or the cash/bank books.
 */

type Update = (fn: (s: DemoScenario) => DemoScenario) => void;

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------

const STATUS_META: Record<DemoStatus, { label: string; tone: 'green' | 'amber' | 'slate' | 'blue' | 'purple' }> = {
  agent_chit: { label: 'Agent Chit', tone: 'purple' },
  upcoming: { label: 'Upcoming', tone: 'slate' },
  pending_entry: { label: 'Pending Auction Entry', tone: 'amber' },
  calculated: { label: 'Calculated', tone: 'blue' },
  pending_disbursement: { label: 'Pending Disbursement', tone: 'amber' },
  disbursed: { label: 'Disbursed', tone: 'green' },
};

const StatusPill: React.FC<{ status: DemoStatus }> = ({ status }) => <Pill tone={STATUS_META[status].tone}>{STATUS_META[status].label}</Pill>;

const TypeBadge: React.FC<{ month: number }> = ({ month }) =>
  isAgentChit(month) ? (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-indigo-200 bg-indigo-50 text-indigo-700 whitespace-nowrap">
      <Building2 className="w-3 h-3" aria-hidden />Agent Chit
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-slate-200 bg-white text-slate-700 whitespace-nowrap">
      <Gavel className="w-3 h-3" aria-hidden />Regular Auction
    </span>
  );

const Amt: React.FC<{ value?: number; bold?: boolean; tone?: string }> = ({ value, bold, tone = 'text-slate-800' }) =>
  value === undefined ? <span className="text-slate-300">—</span> : <span className={`font-mono tabular-nums whitespace-nowrap ${tone} ${bold ? 'font-bold' : ''}`}>{rupee(value)}</span>;

const Toast: React.FC<{ message: string | null; onClose: () => void }> = ({ message, onClose }) => {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onClose, 4000);
    return () => clearTimeout(t);
  }, [message, onClose]);
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="fixed bottom-4 right-4 z-[60] max-w-sm">
      {message && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs text-slate-800 shadow-lg animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-px" aria-hidden />
          <span className="flex-1">{message}</span>
          <button type="button" onClick={onClose} aria-label="Dismiss notification" className="text-slate-400 hover:text-slate-600">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

export const MonthlyOperationsView: React.FC<{ group: ChitGroupRec }> = ({ group }) => {
  const { data } = useChit();
  const lookup = useMemberLookup();

  const groupMembers = useMemo(
    () =>
      data.allocations
        .filter(a => a.groupId === group.id)
        .sort((x, y) => x.ticketNumber - y.ticketNumber)
        .map(a => ({ id: a.profileId, name: lookup.nameOf(a.id), ticket: a.ticketNumber })),
    [data.allocations, group.id, lookup]
  );
  const seed = (key: string) => (key === 'group' ? groupScenario(group, groupMembers) : illustrativeScenario());

  const [s, setS] = useState<DemoScenario>(() => seed('illustrative'));
  const [month, setMonth] = useState(s.currentMonth);
  const [tab, setTab] = useState('ops');
  const [historyMember, setHistoryMember] = useState('');
  const [disburseOpen, setDisburseOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const closeToast = React.useCallback(() => setToast(null), []);

  const update: Update = fn => setS(prev => fn(prev));
  const load = (key: string) => {
    const next = seed(key);
    setS(next);
    setMonth(next.currentMonth);
    setHistoryMember('');
  };

  const pool = s.subscription * s.totalMembers;
  const disbursedTotal = Object.keys(s.entries)
    .map(Number)
    .filter(m => s.entries[m].stage === 'disbursed')
    .reduce((t, m) => { const c = calcFor(s, m)!; return t + c.individual * c.eligible; }, 0);

  const openHistory = (memberId: string) => { setHistoryMember(memberId); setTab('history'); };
  const advance = () => {
    const next = s.currentMonth + 1;
    update(p => ({ ...p, currentMonth: next }));
    setMonth(next);
    setToast(`Moved the preview to Month ${next}.`);
  };

  return (
    <div className="space-y-4">
      {/* Preview banner + scenario switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3">
        <div className="flex items-start gap-2 text-xs text-blue-900 max-w-2xl">
          <FlaskConical className="w-4 h-4 shrink-0 mt-px" aria-hidden />
          <p>
            <strong>UI preview — not live data.</strong> Figures on this tab are temporary client-side demonstrations.
            Nothing is saved to collections, member ledgers or the cash / bank books.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-white overflow-hidden text-[11px] font-semibold" role="group" aria-label="Preview scenario">
            {[
              { key: 'illustrative', label: 'Illustrative 20 × ₹5,000' },
              { key: 'group', label: `${group.id} members (${groupMembers.length})` },
            ].map(o => (
              <button
                key={o.key}
                type="button"
                aria-pressed={s.key === o.key}
                onClick={() => load(o.key)}
                className={`px-3 py-1.5 transition-colors ${s.key === o.key ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <button type="button" className={secondaryBtn} onClick={() => { load(s.key); setToast('Preview reset to its starting mock data.'); }}>
            <RotateCcw className="w-3.5 h-3.5" /><span>Reset</span>
          </button>
        </div>
      </div>

      {s.key === 'group' && groupMembers.length < 2 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          This group has {groupMembers.length} allocated member{groupMembers.length === 1 ? '' : 's'}. Allocate members from the Master Profiles under the Members tab to preview auctions and dividends.
        </div>
      )}

      {/* Monthly subscription overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard title="Monthly subscription" value={rupee(s.subscription, 0)} subtitle={`per member · ${s.members.length} of ${s.totalMembers} members`} icon={Users} />
        <StatCard title="Monthly pool amount" value={rupee(pool, 0)} subtitle={`${s.totalMembers} × ${rupee(s.subscription, 0)}`} icon={Wallet} />
        <StatCard title="Current instalment" value={`${s.currentMonth} of ${s.durationMonths}`} subtitle={monthLabel(s, s.currentMonth)} icon={CalendarClock} />
        <StatCard title="Dividends disbursed" value={rupee(disbursedTotal)} subtitle="simulated, to date" icon={HandCoins} />
      </div>

      <Tabs
        variant="pills"
        className="w-fit"
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: 'ops', label: 'Monthly Operations', icon: Gavel },
          { id: 'adjust', label: 'Subscription Adjustment', icon: Wallet },
          { id: 'history', label: 'Member Adjustment History', icon: History },
        ]}
      />

      {tab === 'ops' && (
        <>
          <MonthNavigator s={s} month={month} setMonth={setMonth} />
          {isAgentChit(month) ? (
            <AgentChitPanel s={s} onAdvance={advance} />
          ) : (
            <AuctionPanel
              key={`${s.key}-${month}`}
              s={s}
              month={month}
              update={update}
              notify={setToast}
              onDisburse={() => setDisburseOpen(true)}
              onAdvance={advance}
              goToCurrent={() => setMonth(s.currentMonth)}
            />
          )}
          <InstalmentOverview s={s} selected={month} onOpen={m => { setMonth(m); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
        </>
      )}
      {tab === 'adjust' && <SubscriptionAdjustment s={s} onHistory={openHistory} />}
      {tab === 'history' && <AdjustmentHistoryView s={s} memberId={historyMember || s.members[0]?.id || ''} setMemberId={setHistoryMember} />}

      {disburseOpen && (
        <DisbursementModal
          s={s}
          month={month}
          onClose={() => setDisburseOpen(false)}
          onDisbursed={() => {
            update(p => ({ ...p, entries: { ...p.entries, [month]: { ...p.entries[month], stage: 'disbursed', disbursedOn: todayStr() } } }));
            setToast(`Month ${month} dividends disbursed (simulated). Month ${month + 1} subscriptions now show the adjusted payable.`);
          }}
          onViewAdjustment={() => { setDisburseOpen(false); setTab('adjust'); }}
        />
      )}
      <Toast message={toast} onClose={closeToast} />
    </div>
  );
};

// ---------------------------------------------------------------------------
// Instalment navigation
// ---------------------------------------------------------------------------

const MonthNavigator: React.FC<{ s: DemoScenario; month: number; setMonth: (m: number) => void }> = ({ s, month, setMonth }) => {
  const navBtn = 'p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 shadow-xs px-4 py-3">
      <div className="flex items-center gap-2">
        <button type="button" className={navBtn} disabled={month <= 1} onClick={() => setMonth(month - 1)} aria-label="Previous instalment">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="px-1">
          <p className="text-sm font-bold text-slate-900">Instalment {month} <span className="text-slate-400 font-medium">of {s.durationMonths}</span></p>
          <p className="text-[11px] text-slate-500">{monthLabel(s, month)} · due {formatDate(addMonths(s.startDate, month - 1))}</p>
        </div>
        <button type="button" className={navBtn} disabled={month >= s.durationMonths} onClick={() => setMonth(month + 1)} aria-label="Next instalment">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <TypeBadge month={month} />
        {!isAgentChit(month) && <StatusPill status={statusOf(s, month)} />}
        <select aria-label="Jump to instalment" value={month} onChange={e => setMonth(Number(e.target.value))} className={filterCls}>
          {Array.from({ length: s.durationMonths }, (_, i) => i + 1).map(m => (
            <option key={m} value={m}>Instalment {m} · {monthLabel(s, m)} — {STATUS_META[statusOf(s, m)].label}</option>
          ))}
        </select>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Agent Chit (first instalment)
// ---------------------------------------------------------------------------

const AgentChitPanel: React.FC<{ s: DemoScenario; onAdvance: () => void }> = ({ s, onAdvance }) => {
  const pool = s.subscription * s.totalMembers;
  const settled = s.currentMonth > 1;
  const rows: [string, React.ReactNode][] = [
    ['Transaction type', <TypeBadge key="t" month={1} />],
    ['Monthly pool amount', <Amt key="p" value={pool} bold />],
    ['Collected from', `${s.totalMembers} members × ${rupee(s.subscription, 0)}`],
    ['Beneficiary', <span key="b" className="font-semibold text-indigo-800">Company (foreman)</span>],
    ['Auction', 'Not applicable — no bidding for the Agent Chit'],
    ['Dividend distribution', 'Not applicable'],
  ];
  return (
    <section className="rounded-xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50 to-white shadow-xs" aria-labelledby="agent-chit-title">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-indigo-100">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-600 text-white" aria-hidden><Building2 className="w-5 h-5" /></div>
          <div>
            <h3 id="agent-chit-title" className="text-sm font-bold text-indigo-950">Agent Chit — Instalment 1</h3>
            <p className="text-xs text-indigo-800/80 mt-0.5 max-w-xl">
              The entire pooled amount of the first instalment belongs to the company. No auction is held and no dividend is distributed to members.
            </p>
          </div>
        </div>
        <Pill tone={settled ? 'green' : 'amber'}>{settled ? 'Credited to company (simulated)' : 'Collect during Month 1'}</Pill>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 p-5">
        <dl className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-xs">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-3 border-b border-indigo-100 pb-2">
              <dt className="text-slate-500">{k}</dt>
              <dd className="font-semibold text-slate-900 text-right">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="rounded-xl bg-indigo-600 text-white p-4 flex flex-col justify-center">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-indigo-100">Amount to company</p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">{rupee(pool)}</p>
          <p className="text-[11px] text-indigo-100 mt-1">100% of the Month 1 pool · {monthLabel(s, 1)}</p>
          {!settled && s.durationMonths > 1 && (
            <button type="button" onClick={onAdvance} className="mt-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white text-indigo-700 hover:bg-indigo-50 text-xs font-semibold">
              <span>Settle &amp; Move to Month 2</span><ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

// ---------------------------------------------------------------------------
// Regular auction: entry + calculation preview
// ---------------------------------------------------------------------------

const AuctionPanel: React.FC<{
  s: DemoScenario;
  month: number;
  update: Update;
  notify: (m: string) => void;
  onDisburse: () => void;
  onAdvance: () => void;
  goToCurrent: () => void;
}> = ({ s, month, update, notify, onDisburse, onAdvance, goToCurrent }) => {
  const entry = s.entries[month];
  const status = statusOf(s, month);
  const defaultPool = s.subscription * s.totalMembers;

  const [editing, setEditing] = useState(!entry);
  const [pool, setPool] = useState(String(entry?.pool ?? defaultPool));
  const [pct, setPct] = useState(String(entry?.commissionPct ?? s.defaultCommissionPct));
  const [winning, setWinning] = useState(entry ? String(entry.winning) : '');
  const [winnerId, setWinnerId] = useState(entry?.winnerId || '');
  const [submitted, setSubmitted] = useState(false);

  if (status === 'upcoming') {
    return (
      <Section title={`Auction — Instalment ${month}`}>
        <div className="flex flex-col items-center text-center py-8 gap-3">
          <div className="p-3 rounded-full bg-slate-100 text-slate-500" aria-hidden><CalendarClock className="w-6 h-6" /></div>
          <div>
            <p className="text-sm font-semibold text-slate-800">This auction has not opened yet</p>
            <p className="text-xs text-slate-500 mt-1">Instalment {month} falls due on {formatDate(addMonths(s.startDate, month - 1))}. Values can be recorded once the group reaches this month.</p>
          </div>
          <button type="button" className={secondaryBtn} onClick={goToCurrent}>Go to current instalment ({s.currentMonth})</button>
        </div>
      </Section>
    );
  }

  const poolN = Number(pool), pctN = Number(pct), winN = Number(winning);
  const live = calcAuction(poolN > 0 ? poolN : 0, pctN >= 0 && pctN <= 100 ? pctN : 0, winN > 0 ? winN : 0, s.members.length);
  const errors: Record<string, string> = {};
  if (!(poolN > 0)) errors.pool = 'Enter the monthly pool amount.';
  if (pct === '' || !(pctN >= 0 && pctN <= 100)) errors.pct = 'Commission must be between 0% and 100%.';
  if (!(winN > 0)) errors.winning = 'Enter the finalised winning amount.';
  else if (winN > live.netPool) errors.winning = `Winning amount cannot exceed the net pool (${rupee(live.netPool)}).`;
  if (!winnerId) errors.winner = 'Select the winning member.';
  if (s.members.length < 2) errors.winner = 'At least two members are needed for an auction.';
  const showErr = (k: string) => (submitted || k !== 'winner') && errors[k] && (k !== 'winning' || winning !== '' || submitted);

  const candidates = winnerCandidates(s, month);
  const winner = s.members.find(m => m.id === winnerId);

  const record = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) return;
    const next: DemoEntry = { pool: poolN, commissionPct: pctN, winning: winN, winnerId, stage: 'calculated' };
    update(p => ({ ...p, entries: { ...p.entries, [month]: next } }));
    setEditing(false);
    notify(`Instalment ${month} auction values recorded — status: Calculated.`);
  };

  const shown: AuctionCalc = editing || !entry ? live : calcFor(s, month)!;
  const err = (k: string) => (showErr(k) ? <p className="text-[11px] text-rose-600 mt-1" role="alert">{errors[k]}</p> : null);
  const errCls = (k: string) => (showErr(k) ? 'border-rose-400 focus:ring-rose-400' : '');
  const num = `${inputCls} font-mono tabular-nums`;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
      <Section
        title="Monthly Auction Entry"
        subtitle="The auction is finalised offline — record the agreed values here."
        className="xl:col-span-2"
      >
        <form onSubmit={record} noValidate className="space-y-3 text-xs">
          <fieldset disabled={!editing} className="space-y-3">
            <Field label="Winning member" required>
              <select
                value={winnerId}
                onChange={e => setWinnerId(e.target.value)}
                className={`${inputCls} ${errCls('winner')}`}
                aria-invalid={Boolean(showErr('winner'))}
              >
                <option value="">Select member…</option>
                {candidates.map(m => <option key={m.id} value={m.id}>#{m.ticket} · {m.name} ({m.id})</option>)}
              </select>
              {err('winner')}
              <p className="text-[10px] text-slate-400 mt-1">Members who won an earlier auction are not listed.</p>
            </Field>
            <Field label="Monthly pool amount (₹)" required>
              <input type="number" min={1} inputMode="decimal" value={pool} onChange={e => setPool(e.target.value)} className={`${num} ${errCls('pool')}`} aria-invalid={Boolean(showErr('pool'))} />
              {err('pool')}
              {poolN > 0 && poolN !== defaultPool && <p className="text-[10px] text-amber-600 mt-1">Differs from the scheme pool of {rupee(defaultPool, 0)}.</p>}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Winning amount (₹)" required>
                <input type="number" min={1} inputMode="decimal" value={winning} placeholder="e.g. 80000" onChange={e => setWinning(e.target.value)} className={`${num} font-bold ${errCls('winning')}`} aria-invalid={Boolean(showErr('winning'))} />
                {err('winning')}
              </Field>
              <Field label="Foreman commission %" required>
                <input type="number" min={0} max={100} step="0.5" inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} className={`${num} ${errCls('pct')}`} aria-invalid={Boolean(showErr('pct'))} />
                {err('pct')}
              </Field>
            </div>
          </fieldset>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            {editing ? (
              <div className="flex flex-wrap justify-end gap-2">
                {entry && <button type="button" className={secondaryBtn} onClick={() => { setEditing(false); setSubmitted(false); setPool(String(entry.pool)); setPct(String(entry.commissionPct)); setWinning(String(entry.winning)); setWinnerId(entry.winnerId); }}>Cancel</button>}
                <button type="submit" className={primaryBtn}><Gavel className="w-3.5 h-3.5" /><span>Record Auction Values</span></button>
              </div>
            ) : status === 'disbursed' ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />Disbursed {entry?.disbursedOn ? `on ${formatDate(entry.disbursedOn)}` : ''} (simulated) · values locked</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={secondaryBtn} onClick={onDisburse}><Eye className="w-3.5 h-3.5" /><span>View Distribution</span></button>
                  {month === s.currentMonth && month < s.durationMonths && (
                    <button type="button" className={primaryBtn} onClick={onAdvance}><ArrowRight className="w-3.5 h-3.5" /><span>Move to Month {month + 1}</span></button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={secondaryBtn} onClick={() => setEditing(true)}><Pencil className="w-3.5 h-3.5" /><span>Edit Values</span></button>
                  {status === 'calculated' ? (
                    <button
                      type="button"
                      className={primaryBtn}
                      onClick={() => {
                        update(p => ({ ...p, entries: { ...p.entries, [month]: { ...p.entries[month], stage: 'pending_disbursement' } } }));
                        notify(`Instalment ${month} approved — ready for disbursement.`);
                      }}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" /><span>Approve for Disbursement</span>
                    </button>
                  ) : (
                    <button type="button" className={primaryBtn} onClick={onDisburse}><HandCoins className="w-3.5 h-3.5" /><span>Disbursement to Members</span></button>
                  )}
                </div>
                {status === 'calculated' && <p className="text-[11px] text-slate-500 text-right">Approve the calculation to enable Disbursement to Members. Editing values returns it to Calculated.</p>}
              </>
            )}
          </div>
        </form>
      </Section>

      <CalculationPreview calc={shown} winnerName={winner?.name} memberCount={s.members.length} live={editing} />
    </div>
  );
};

const CalculationPreview: React.FC<{ calc: AuctionCalc; winnerName?: string; memberCount: number; live: boolean }> = ({ calc, winnerName, memberCount, live }) => {
  const hasWinning = calc.winning > 0 && calc.dividendPool >= 0;
  const line = (op: string, label: string, value: React.ReactNode, opts: { strong?: boolean; tone?: string; hint?: string } = {}) => (
    <div className={`flex items-center justify-between gap-3 py-2.5 ${opts.strong ? 'border-t border-slate-200' : ''}`}>
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-5 text-center font-mono text-slate-400" aria-hidden>{op}</span>
        <div className="min-w-0">
          <p className={`${opts.strong ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>{label}</p>
          {opts.hint && <p className="text-[10px] text-slate-400">{opts.hint}</p>}
        </div>
      </div>
      <div className={`text-right ${opts.tone || ''}`}>{value}</div>
    </div>
  );
  const pct = (v: number) => (calc.pool > 0 ? `${Math.max(0, (v / calc.pool) * 100)}%` : '0%');

  return (
    <Section
      title="Calculation Preview"
      subtitle={live ? 'Updates as you type · temporary client-side figures' : 'Recorded values · temporary client-side figures'}
      className="xl:col-span-3"
      actions={<Pill tone="blue">Preview only</Pill>}
    >
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 text-xs">
        <div className="lg:col-span-3 divide-y divide-slate-100" aria-live="polite">
          {line('', 'Monthly pool amount', <Amt value={calc.pool} bold />)}
          {line('−', `Foreman commission (${calc.commissionPct}%)`, <Amt value={calc.commission} tone="text-amber-700" />)}
          {line('=', 'Net pool amount', <Amt value={calc.netPool} bold />, { strong: true })}
          {line('−', 'Winning amount', hasWinning ? <Amt value={calc.winning} tone="text-blue-700" /> : <span className="text-slate-300">—</span>, { hint: winnerName ? `Paid to ${winnerName}` : undefined })}
          {line('=', 'Remaining dividend pool', hasWinning ? <Amt value={calc.dividendPool} bold tone="text-emerald-700" /> : <span className="text-slate-300">—</span>, { strong: true })}
          {line('÷', 'Eligible member count', <span className="font-mono font-semibold">{calc.eligible}</span>, { hint: `${memberCount} members − 1 winning member` })}
        </div>

        <div className="lg:col-span-2 space-y-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-emerald-800">Individual member dividend</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-emerald-800 mt-1">{hasWinning ? rupee(calc.individual) : '—'}</p>
            <p className="text-[11px] text-emerald-700/80 mt-1">
              {hasWinning ? `${rupee(calc.dividendPool)} ÷ ${calc.eligible} members` : 'Enter the winning amount to see the dividend split.'}
            </p>
            {hasWinning && calc.roundingDiff > 0 && (
              <p className="text-[10px] text-slate-500 mt-2">{rupee(calc.roundingDiff)} remains after rounding each share down to the paisa.</p>
            )}
          </div>

          <div>
            <p className="text-[11px] font-semibold text-slate-600 mb-1.5">How the pool is split</p>
            <div className="flex h-3 rounded-full overflow-hidden bg-slate-100" role="img" aria-label={`Commission ${rupee(calc.commission)}, winning amount ${rupee(hasWinning ? calc.winning : 0)}, dividend pool ${rupee(hasWinning ? calc.dividendPool : 0)}`}>
              <div className="bg-amber-400" style={{ width: pct(calc.commission) }} />
              <div className="bg-blue-500" style={{ width: pct(hasWinning ? calc.winning : 0) }} />
              <div className="bg-emerald-500" style={{ width: pct(hasWinning ? calc.dividendPool : 0) }} />
            </div>
            <ul className="mt-2 space-y-1 text-[11px] text-slate-600">
              <li className="flex items-center justify-between"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-amber-400" aria-hidden />Commission</span><Amt value={calc.commission} /></li>
              <li className="flex items-center justify-between"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-blue-500" aria-hidden />Winning amount</span>{hasWinning ? <Amt value={calc.winning} /> : <span className="text-slate-300">—</span>}</li>
              <li className="flex items-center justify-between"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-emerald-500" aria-hidden />Dividend pool</span>{hasWinning ? <Amt value={calc.dividendPool} /> : <span className="text-slate-300">—</span>}</li>
            </ul>
          </div>
        </div>
      </div>
    </Section>
  );
};

// ---------------------------------------------------------------------------
// Disbursement to members
// ---------------------------------------------------------------------------

type Step = 'review' | 'confirm' | 'processing' | 'done';

const DisbursementModal: React.FC<{
  s: DemoScenario;
  month: number;
  onClose: () => void;
  onDisbursed: () => void;
  onViewAdjustment: () => void;
}> = ({ s, month, onClose, onDisbursed, onViewAdjustment }) => {
  const entry = s.entries[month];
  const calc = calcFor(s, month)!;
  const [already] = useState(entry.stage === 'disbursed');
  const [step, setStep] = useState<Step>(already ? 'done' : 'review');
  const [ack, setAck] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);

  const winner = s.members.find(m => m.id === entry.winnerId);
  const total = calc.individual * calc.eligible;
  const close = () => { if (step !== 'processing') onClose(); };

  const confirm = () => {
    setStep('processing');
    timer.current = setTimeout(() => { onDisbursed(); setStep('done'); }, 1400);
  };

  const info: [string, React.ReactNode][] = [
    ['Chit group', `${s.groupId} · ${s.groupName}`],
    ['Auction month', `Instalment ${month} · ${monthLabel(s, month)}`],
    ['Winning member', winner ? `#${winner.ticket} · ${winner.name}` : '—'],
    ['Total dividend pool', <Amt key="d" value={calc.dividendPool} bold />],
    ['Eligible members', `${calc.eligible} (winner excluded)`],
    ['Individual dividend', <Amt key="i" value={calc.individual} bold tone="text-emerald-700" />],
  ];

  const footer =
    step === 'review' ? (
      <>
        <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
        <button type="button" className={primaryBtn} onClick={() => setStep('confirm')}><span>Continue to Confirmation</span><ArrowRight className="w-3.5 h-3.5" /></button>
      </>
    ) : step === 'confirm' ? (
      <>
        <button type="button" className={secondaryBtn} onClick={() => setStep('review')}>Back</button>
        <button type="button" className={primaryBtn} disabled={!ack} onClick={confirm}><HandCoins className="w-3.5 h-3.5" /><span>Confirm Disbursement</span></button>
      </>
    ) : step === 'processing' ? (
      <button type="button" className={primaryBtn} disabled><Loader2 className="w-3.5 h-3.5 animate-spin" /><span>Processing…</span></button>
    ) : (
      <>
        <button type="button" className={secondaryBtn} onClick={onClose}>Close</button>
        <button type="button" className={primaryBtn} onClick={onViewAdjustment}><Wallet className="w-3.5 h-3.5" /><span>View Subscription Adjustment</span></button>
      </>
    );

  const steps: { id: Step; label: string }[] = [{ id: 'review', label: 'Review' }, { id: 'confirm', label: 'Confirm' }, { id: 'done', label: 'Disbursed' }];
  const stepIdx = step === 'processing' ? 1 : steps.findIndex(x => x.id === step);

  return (
    <Modal isOpen onClose={close} title="Disbursement to Members" subtitle={`${s.groupName} · Instalment ${month} · simulated, no ledger entries are created`} maxWidth="3xl" footer={footer}>
      <div className="space-y-4 text-xs" aria-busy={step === 'processing'}>
        <ol className="flex items-center gap-2" aria-label="Disbursement steps">
          {steps.map((x, i) => (
            <li key={x.id} className="flex items-center gap-2 flex-1 last:flex-none">
              <span className={`flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-bold ${i < stepIdx || step === 'done' ? 'bg-emerald-600 text-white' : i === stepIdx ? 'bg-emerald-100 text-emerald-800 ring-2 ring-emerald-500' : 'bg-slate-100 text-slate-500'}`} aria-current={i === stepIdx ? 'step' : undefined}>
                {i < stepIdx || step === 'done' ? <CheckCircle2 className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <span className={`font-semibold ${i === stepIdx ? 'text-slate-900' : 'text-slate-500'}`}>{x.label}</span>
              {i < steps.length - 1 && <span className="flex-1 h-px bg-slate-200" aria-hidden />}
            </li>
          ))}
        </ol>

        <dl className="grid grid-cols-2 md:grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          {info.map(([k, v]) => (
            <div key={k}>
              <dt className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">{k}</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>

        {step === 'confirm' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2 text-amber-900">
            <p className="font-semibold">You are about to credit {rupee(total)} to {calc.eligible} members.</p>
            <p>Each eligible member receives {rupee(calc.individual)}, applied against their Month {month + 1} subscription. {winner?.name} is excluded as the winning member.</p>
            <label className="flex items-start gap-2 pt-1 cursor-pointer">
              <input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} className="mt-0.5 accent-emerald-600" />
              <span>I have verified the member-wise distribution below.</span>
            </label>
          </div>
        )}
        {step === 'processing' && (
          <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-blue-900" role="status">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden /><span>Simulating disbursement to {calc.eligible} members…</span>
          </div>
        )}
        {step === 'done' && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900" role="status">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-px" aria-hidden />
            <span>
              Disbursement {already ? 'was' : 'is'} complete (simulated){entry.disbursedOn ? ` · ${formatDate(entry.disbursedOn)}` : ''}. {rupee(total)} credited to {calc.eligible} members. Month {month + 1} subscriptions show the adjusted payable.
            </span>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" className="text-left font-semibold px-3 py-2">Ticket</th>
                  <th scope="col" className="text-left font-semibold px-3 py-2">Member</th>
                  <th scope="col" className="text-left font-semibold px-3 py-2">Member ID</th>
                  <th scope="col" className="text-right font-semibold px-3 py-2">Dividend Credit</th>
                  <th scope="col" className="text-left font-semibold px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {s.members.map(m => {
                  const isWinner = m.id === entry.winnerId;
                  return (
                    <tr key={m.id} className={isWinner ? 'bg-blue-50/50' : ''}>
                      <td className="px-3 py-2 font-mono font-semibold">#{m.ticket}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">{m.name}{isWinner && <span className="ml-1.5 text-[10px] font-semibold text-blue-700">· Winning member</span>}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">{m.id}</td>
                      <td className="px-3 py-2 text-right"><Amt value={isWinner ? 0 : calc.individual} tone={isWinner ? 'text-slate-400' : 'text-emerald-700'} bold={!isWinner} /></td>
                      <td className="px-3 py-2">
                        {isWinner ? <Pill tone="slate">Excluded</Pill> : step === 'done' ? <Pill tone="green">Credited</Pill> : step === 'processing' ? <Pill tone="blue">Processing</Pill> : <Pill tone="amber">Pending</Pill>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-50 font-semibold">
                <tr>
                  <td colSpan={3} className="px-3 py-2 text-slate-700">Total dividend distribution · {calc.eligible} members</td>
                  <td className="px-3 py-2 text-right"><Amt value={total} bold /></td>
                  <td className="px-3 py-2 text-[10px] text-slate-500">{calc.roundingDiff > 0 ? `${rupee(calc.roundingDiff)} rounding` : ''}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Monthly transaction overview
// ---------------------------------------------------------------------------

interface OverviewRow {
  id: string;
  month: number;
  label: string;
  status: DemoStatus;
  pool?: number;
  commission?: number;
  winning?: number;
  dividendPool?: number;
  individual?: number;
}

const InstalmentOverview: React.FC<{ s: DemoScenario; selected: number; onOpen: (m: number) => void }> = ({ s, selected, onOpen }) => {
  const pool = s.subscription * s.totalMembers;
  const rows: OverviewRow[] = Array.from({ length: s.durationMonths }, (_, i) => {
    const month = i + 1;
    const c = calcFor(s, month);
    return {
      id: String(month),
      month,
      label: monthLabel(s, month),
      status: statusOf(s, month),
      pool: c?.pool ?? pool,
      commission: c?.commission,
      winning: isAgentChit(month) ? pool : c?.winning,
      dividendPool: c?.dividendPool,
      individual: c?.individual,
    };
  });

  const columns: Column<OverviewRow>[] = [
    { header: 'Inst.', accessor: 'month', render: (_v, r) => <span className={`font-mono font-bold ${r.month === selected ? 'text-emerald-700' : 'text-slate-900'}`}>{r.month}{r.month === selected && <span className="sr-only"> (open)</span>}</span> },
    { header: 'Month', accessor: 'label', render: (_v, r) => <span className="whitespace-nowrap">{r.label}</span> },
    { header: 'Transaction Type', render: (_v, r) => <TypeBadge month={r.month} /> },
    { header: 'Monthly Pool', accessor: 'pool', className: 'text-right', render: (_v, r) => <Amt value={r.pool} /> },
    { header: 'Foreman Commission', className: 'text-right', render: (_v, r) => <Amt value={r.commission} /> },
    {
      header: 'Winning Amount',
      className: 'text-right',
      render: (_v, r) => (isAgentChit(r.month) ? <span className="whitespace-nowrap"><Amt value={r.winning} tone="text-indigo-700" /> <span className="text-[10px] text-indigo-600">Company</span></span> : <Amt value={r.winning} />),
    },
    { header: 'Dividend Pool', className: 'text-right', render: (_v, r) => <Amt value={r.dividendPool} /> },
    { header: 'Individual Dividend', className: 'text-right', render: (_v, r) => <Amt value={r.individual} bold tone="text-emerald-700" /> },
    { header: 'Status', render: (_v, r) => <StatusPill status={r.status} /> },
    {
      header: 'Action',
      className: 'text-right',
      render: (_v, r) => (
        <button type="button" onClick={() => onOpen(r.month)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700 text-[11px] font-semibold">
          <Eye className="w-3 h-3" /><span>Open</span>
        </button>
      ),
    },
  ];

  return (
    <Section title="Monthly Transaction Overview" subtitle="Every instalment of the group with its type, figures and demonstration status.">
      <DataTable data={rows} columns={columns} keyExtractor={r => r.id} compact searchPlaceholder="Search month or status..." emptyTitle="No instalments" searchFilter={(r, q) => `${r.month} ${r.label} ${STATUS_META[r.status].label}`.toLowerCase().includes(q.toLowerCase())} />
    </Section>
  );
};

// ---------------------------------------------------------------------------
// Next-month subscription adjustment
// ---------------------------------------------------------------------------

const Legend: React.FC = () => (
  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-300" aria-hidden />Regular subscription</span>
    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" aria-hidden />Dividend credit</span>
    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-900" aria-hidden />Adjusted payable</span>
  </div>
);

const SubscriptionAdjustment: React.FC<{ s: DemoScenario; onHistory: (memberId: string) => void }> = ({ s, onHistory }) => {
  const maxMonth = Math.min(s.durationMonths, s.currentMonth + 1);
  const currentDone = s.entries[s.currentMonth]?.stage === 'disbursed';
  const [month, setMonth] = useState(currentDone ? maxMonth : s.currentMonth);

  const source = month - 1;
  const sourceEntry = s.entries[source];
  const rows = s.members.map(m => ({ m, a: adjustmentFor(s, m.id, month) }));
  const totals = rows.reduce((t, { a }) => ({ regular: t.regular + a.regular, utilized: t.utilized + a.utilized, payable: t.payable + a.payable }), { regular: 0, utilized: 0, payable: 0 });

  const note =
    month === 1 ? 'Instalment 1 is the Agent Chit — every member pays the regular subscription.'
    : isAgentChit(source) ? 'The previous instalment was the Agent Chit, so no dividend credit applies this month.'
    : !sourceEntry || sourceEntry.stage !== 'disbursed' ? `Instalment ${source} dividends have not been disbursed yet, so no new credit applies.`
    : null;

  return (
    <Section
      title={`Subscription Adjustment — Instalment ${month} · ${monthLabel(s, month)}`}
      subtitle="Previous month's dividend credit is applied against each member's regular subscription."
      actions={
        <select aria-label="Subscription month" value={month} onChange={e => setMonth(Number(e.target.value))} className={filterCls}>
          {Array.from({ length: maxMonth }, (_, i) => i + 1).map(m => <option key={m} value={m}>Instalment {m} · {monthLabel(s, m)}</option>)}
        </select>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-semibold text-slate-500">Regular subscriptions</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-800 mt-0.5">{rupee(totals.regular)}</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-[11px] font-semibold text-emerald-800">− Dividend credit applied</p>
            <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-0.5">{rupee(totals.utilized)}</p>
          </div>
          <div className="rounded-xl border-2 border-slate-800 bg-white p-3">
            <p className="text-[11px] font-semibold text-slate-700">= Adjusted payable</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">{rupee(totals.payable)}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Legend />
          {note && <p className="text-[11px] text-slate-500">{note}</p>}
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[760px]">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" className="text-left font-semibold px-3 py-2">Member</th>
                <th scope="col" className="text-right font-semibold px-3 py-2">Regular Subscription</th>
                <th scope="col" className="text-right font-semibold px-3 py-2 text-emerald-700">Previous Dividend Credit</th>
                <th scope="col" className="text-right font-semibold px-3 py-2 text-emerald-700">Credit Utilised</th>
                <th scope="col" className="text-right font-semibold px-3 py-2">Remaining Credit</th>
                <th scope="col" className="text-right font-semibold px-3 py-2 text-slate-800 bg-slate-100">Final Payable</th>
                <th scope="col" className="px-3 py-2"><span className="sr-only">History</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ m, a }) => {
                const wonSource = sourceEntry?.winnerId === m.id;
                return (
                  <tr key={m.id} className="hover:bg-slate-50/60">
                    <td className="px-3 py-2">
                      <p className="font-semibold text-slate-900">#{m.ticket} · {m.name}</p>
                      <p className="text-[10px] text-slate-400 font-mono">{m.id}{wonSource && <span className="ml-1.5 font-sans font-semibold text-blue-700">Won instalment {source} — no dividend</span>}</p>
                    </td>
                    <td className="px-3 py-2 text-right"><Amt value={a.regular} tone="text-slate-600" /></td>
                    <td className="px-3 py-2 text-right"><Amt value={a.credit} tone={a.credit > 0 ? 'text-emerald-700' : 'text-slate-300'} /></td>
                    <td className="px-3 py-2 text-right">{a.utilized > 0 ? <span className="font-mono tabular-nums text-emerald-700">−{rupee(a.utilized)}</span> : <Amt value={0} tone="text-slate-300" />}</td>
                    <td className="px-3 py-2 text-right"><Amt value={a.remaining} tone={a.remaining > 0 ? 'text-slate-700' : 'text-slate-300'} /></td>
                    <td className="px-3 py-2 text-right bg-slate-50"><Amt value={a.payable} bold tone="text-slate-900" /></td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => onHistory(m.id)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-emerald-700" aria-label={`View adjustment history for ${m.name}`}>
                        <History className="w-3 h-3" /><span>History</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={7}><EmptyNote>No members allocated to this group yet.</EmptyNote></td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  );
};

const AdjustmentHistoryView: React.FC<{ s: DemoScenario; memberId: string; setMemberId: (id: string) => void }> = ({ s, memberId, setMemberId }) => {
  const member = s.members.find(m => m.id === memberId);
  const upTo = Math.min(s.durationMonths, s.currentMonth + 1);
  const rows = member ? adjustmentHistory(s, member.id, upTo) : [];
  const earned = member ? Array.from({ length: upTo }, (_, i) => dividendOf(s, i + 1, member.id)).reduce((a, b) => a + b, 0) : 0;
  const wonMonth = member ? Object.entries(s.entries).find(([, e]) => e.winnerId === member.id)?.[0] : undefined;

  return (
    <Section
      title="Member Adjustment History"
      subtitle="Month-by-month view of how dividend credits reduced this member's subscription."
      actions={
        <select aria-label="Member" value={memberId} onChange={e => setMemberId(e.target.value)} className={`${filterCls} min-w-[240px]`}>
          {s.members.map(m => <option key={m.id} value={m.id}>#{m.ticket} · {m.name}</option>)}
        </select>
      }
    >
      {!member ? (
        <EmptyNote>No members allocated to this group yet.</EmptyNote>
      ) : (
        <div className="space-y-4 text-xs">
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            {[
              ['Member', `${member.name} · ${member.id}`],
              ['Dividends earned', rupee(earned)],
              ['Credit utilised', rupee(rows.reduce((t, r) => t + r.utilized, 0))],
              ['Auction won', wonMonth ? `Instalment ${wonMonth}` : 'Not yet'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">{k}</dt>
                <dd className="mt-0.5 font-semibold text-slate-900 font-mono tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <Legend />
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[720px]">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" className="text-left font-semibold px-3 py-2">Instalment</th>
                  <th scope="col" className="text-left font-semibold px-3 py-2">Type</th>
                  <th scope="col" className="text-right font-semibold px-3 py-2">Regular</th>
                  <th scope="col" className="text-right font-semibold px-3 py-2 text-emerald-700">Dividend Credit</th>
                  <th scope="col" className="text-right font-semibold px-3 py-2 text-emerald-700">Utilised</th>
                  <th scope="col" className="text-right font-semibold px-3 py-2">Remaining</th>
                  <th scope="col" className="text-right font-semibold px-3 py-2 text-slate-800 bg-slate-100">Final Payable</th>
                  <th scope="col" className="text-left font-semibold px-3 py-2">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(r => {
                  const prev = s.entries[r.month - 1];
                  const noteText =
                    r.month === 1 ? 'Agent Chit month'
                    : r.credit > 0 ? `Credit from instalment ${r.month - 1}`
                    : prev?.winnerId === member.id ? `Won instalment ${r.month - 1}`
                    : r.month > s.currentMonth ? 'Projected'
                    : '—';
                  return (
                    <tr key={r.month}>
                      <td className="px-3 py-2 whitespace-nowrap"><span className="font-mono font-bold">{r.month}</span> <span className="text-slate-500">· {monthLabel(s, r.month)}</span></td>
                      <td className="px-3 py-2"><TypeBadge month={r.month} /></td>
                      <td className="px-3 py-2 text-right"><Amt value={r.regular} tone="text-slate-600" /></td>
                      <td className="px-3 py-2 text-right"><Amt value={r.credit} tone={r.credit > 0 ? 'text-emerald-700' : 'text-slate-300'} /></td>
                      <td className="px-3 py-2 text-right">{r.utilized > 0 ? <span className="font-mono tabular-nums text-emerald-700">−{rupee(r.utilized)}</span> : <Amt value={0} tone="text-slate-300" />}</td>
                      <td className="px-3 py-2 text-right"><Amt value={r.remaining} tone={r.remaining > 0 ? 'text-slate-700' : 'text-slate-300'} /></td>
                      <td className="px-3 py-2 text-right bg-slate-50"><Amt value={r.payable} bold tone="text-slate-900" /></td>
                      <td className="px-3 py-2 text-slate-500">{noteText}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Section>
  );
};

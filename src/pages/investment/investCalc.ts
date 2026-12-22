import { InvestmentRecord, InvestmentTxn, InvestmentTxnStatus } from '../../types';
import { CategoryDef, categoryOf, num, r2, txnTypeOf } from './investCategories';

export const todayISO = () => new Date().toISOString().slice(0, 10);

const EXPECTATION: InvestmentTxnStatus[] = ['scheduled', 'declared', 'accrued', 'partially_settled'];
export const isOpenExpectation = (t: InvestmentTxn) => EXPECTATION.includes(t.status);
export const isExpectationRecord = (t: InvestmentTxn) => EXPECTATION.includes(t.status) || t.status === 'fulfilled' || (t.status === 'cancelled' && !t.reversalOf);
/** Only settled entries are actual events; only settled cash entries move money. */
export const isActual = (t: InvestmentTxn) => t.status === 'settled';
export const isCash = (t: InvestmentTxn) => t.status === 'settled' && t.flow !== 'non_cash';

export const settledAgainst = (txns: InvestmentTxn[], id: string) =>
  r2(txns.filter(t => t.against === id && t.status === 'settled').reduce((s, t) => s + t.amount, 0));

export const remainingOf = (txns: InvestmentTxn[], t: InvestmentTxn) => r2(t.amount - settledAgainst(txns, t.id));

export const txnLabel = (inv: InvestmentRecord, t: InvestmentTxn) => {
  const def = txnTypeOf(categoryOf(inv), t.type);
  const base = t.label || (isExpectationRecord(t) && def.expectedLabel ? def.expectedLabel : def.label);
  return t.reversalOf ? `Reversal — ${base}` : base;
};

export const classificationOf = (inv: InvestmentRecord) => inv.classification || 'accounted';

const byDate = (a: InvestmentTxn, b: InvestmentTxn) =>
  (a.settledDate || a.expectedDate || '').localeCompare(b.settledDate || b.expectedDate || '') || a.createdAt.localeCompare(b.createdAt);

export interface Position {
  invested: number;
  additional: number;
  totalInvested: number;
  expenses: number;
  income: number;
  returns: number;
  received: number;
  /** Capital still deployed (cost basis of what is held). */
  principalOutstanding: number;
  units?: number;
  avgCost?: number;
  latestPrice?: number;
  valuationDate?: string;
  /** Only from a recorded valuation; never the original cost. */
  valuation?: number;
  realized: number;
  unrealized?: number;
  expectedIn: number;
  expectedOut: number;
  /** Declared / accrued income not yet received. */
  declaredIncome: number;
  nextDue?: { date: string; label: string; amount: number; flow: InvestmentTxn['flow'] };
}

export const positionOf = (inv: InvestmentRecord, all: InvestmentTxn[]): Position => {
  const cat = categoryOf(inv);
  const txns = all.filter(t => t.investmentId === inv.id);
  const actual = txns.filter(isActual).sort(byDate);
  // Reversed entries and their reversal records are both status 'reversed', so they drop out here.
  const sumKind = (kinds: string[]) =>
    r2(actual.filter(t => t.flow !== 'non_cash' && kinds.includes(txnTypeOf(cat, t.type).kind)).reduce((s, t) => s + t.amount, 0));

  const invested = sumKind(['capital']);
  const additional = sumKind(['additional']);
  const expenses = sumKind(['expense']);
  const income = sumKind(['income']);
  const returns = sumKind(['return']);
  const totalInvested = r2(invested + additional);

  let units: number | undefined;
  let cost = 0;
  let realized = 0;
  let latestPrice: number | undefined;
  let valuation: number | undefined;
  let valuationDate: string | undefined;

  if (cat.units) {
    units = 0;
    // Average-cost method: a sale releases cost at the running average; splits and bonuses add units at no cost.
    actual.forEach(t => {
      const def = txnTypeOf(cat, t.type);
      const u = num(t.details || {}, 'units');
      if (def.kind === 'capital' || def.kind === 'additional') { cost += t.amount; units! += u; }
      else if (def.units === 'out') {
        const avg = units! > 0 ? cost / units! : 0;
        realized += t.amount - avg * u;
        cost -= avg * u;
        units! -= u;
      } else if (def.units === 'delta') units! += u;
      // Market price comes from valuation updates and sales only, so cost is never shown as current value.
      if ((def.kind === 'valuation' || def.units === 'out') && num(t.details || {}, 'price') > 0) { latestPrice = num(t.details || {}, 'price'); valuationDate = String(t.details?.asOf || t.settledDate || ''); }
    });
    units = Number(units.toFixed(4));
    cost = r2(Math.max(0, cost));
    if (latestPrice !== undefined) valuation = r2(units * latestPrice);
  } else {
    const v = [...actual].reverse().find(t => txnTypeOf(cat, t.type).kind === 'valuation');
    if (v) { valuation = v.amount; valuationDate = String(v.details?.asOf || v.settledDate || ''); }
    cost = r2(Math.max(0, totalInvested - returns));
    if (inv.status === 'closed' || inv.status === 'matured') realized = r2(income + returns - totalInvested - expenses);
  }

  const open = txns.filter(isOpenExpectation);
  const rem = (t: InvestmentTxn) => remainingOf(txns, t);
  const next = open.filter(t => t.expectedDate && t.flow !== 'non_cash').sort(byDate)[0] || open.filter(t => t.expectedDate).sort(byDate)[0];

  return {
    invested, additional, totalInvested, expenses, income, returns,
    received: r2(income + returns),
    principalOutstanding: cost,
    units,
    avgCost: units ? r2(cost / units) : undefined,
    latestPrice,
    valuationDate,
    valuation,
    realized: r2(realized),
    unrealized: valuation !== undefined ? r2(valuation - cost) : undefined,
    expectedIn: r2(open.filter(t => t.flow === 'inflow').reduce((s, t) => s + rem(t), 0)),
    expectedOut: r2(open.filter(t => t.flow === 'outflow').reduce((s, t) => s + rem(t), 0)),
    declaredIncome: r2(open.filter(t => t.flow === 'inflow' && (t.status === 'declared' || t.status === 'accrued')).reduce((s, t) => s + rem(t), 0)),
    nextDue: next ? { date: next.expectedDate!, label: txnLabel(inv, next), amount: rem(next), flow: next.flow } : undefined,
  };
};

// ---------------------------------------------------------------------------
// Schedule
// ---------------------------------------------------------------------------

export type ScheduleState = 'Upcoming' | 'Due Today' | 'Pending' | 'Overdue' | 'Partially Paid' | 'Partially Received' | 'Paid' | 'Received' | 'Done' | 'Cancelled';

export const scheduleState = (t: InvestmentTxn, today = todayISO()): ScheduleState => {
  if (t.status === 'cancelled') return 'Cancelled';
  if (t.status === 'fulfilled' || t.status === 'settled') return t.flow === 'inflow' ? 'Received' : t.flow === 'outflow' ? 'Paid' : 'Done';
  if (t.status === 'partially_settled') return t.flow === 'inflow' ? 'Partially Received' : 'Partially Paid';
  if (!t.expectedDate) return 'Pending';
  if (t.expectedDate < today) return 'Overdue';
  if (t.expectedDate === today) return 'Due Today';
  return 'Upcoming';
};

export const STATE_TONE: Record<ScheduleState, 'green' | 'amber' | 'rose' | 'slate' | 'blue' | 'purple'> = {
  Upcoming: 'blue', 'Due Today': 'amber', Pending: 'slate', Overdue: 'rose', 'Partially Paid': 'amber', 'Partially Received': 'amber',
  Paid: 'green', Received: 'green', Done: 'slate', Cancelled: 'slate',
};

export const daysUntil = (date: string, today = todayISO()) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);

// ---------------------------------------------------------------------------
// External chit: one row per installment
// ---------------------------------------------------------------------------

export interface ChitRow {
  no: number;
  dueDate?: string;
  due: number;
  paid: number;
  paidDate?: string;
  state: ScheduleState | 'Not scheduled';
  auctionDate?: string;
  outcome?: string;
  prizeWon?: number;
  dividendDeclared: number;
  dividendReceived: number;
  dividendDate?: string;
  prizeReceivable: number;
  prizeReceived: number;
  outstanding: number;
  net: number;
  txns: InvestmentTxn[];
}

export const chitRows = (inv: InvestmentRecord, all: InvestmentTxn[]): ChitRow[] => {
  const txns = all.filter(t => t.investmentId === inv.id);
  const n = num(inv.details || {}, 'installments');
  const forNo = (no: number) => {
    const direct = txns.filter(t => t.installmentNo === no);
    const ids = new Set(direct.map(t => t.id));
    return [...direct, ...txns.filter(t => t.against && ids.has(t.against) && t.installmentNo !== no)];
  };
  const sum = (xs: InvestmentTxn[]) => r2(xs.reduce((s, t) => s + t.amount, 0));
  return Array.from({ length: n }, (_, i) => {
    const no = i + 1;
    const rows = forNo(no);
    const sub = rows.find(t => t.type === 'subscription' && isExpectationRecord(t));
    const paidTx = rows.filter(t => t.type === 'subscription' && isActual(t));
    const auction = rows.find(t => t.type === 'auction' && isActual(t)) || rows.find(t => t.type === 'auction');
    const divExp = rows.filter(t => t.type === 'dividend' && isExpectationRecord(t) && t.status !== 'cancelled');
    const divAct = rows.filter(t => t.type === 'dividend' && isActual(t));
    const prizeExp = rows.filter(t => t.type === 'prize' && isExpectationRecord(t) && t.status !== 'cancelled');
    const prizeAct = rows.filter(t => t.type === 'prize' && isActual(t));
    const due = sub ? sub.amount : 0;
    const paid = sum(paidTx);
    const cash = rows.filter(isCash);
    return {
      no,
      dueDate: sub?.expectedDate,
      due,
      paid,
      paidDate: paidTx.map(t => t.settledDate || '').sort().pop(),
      state: sub ? scheduleState(sub) : 'Not scheduled',
      auctionDate: auction?.settledDate || auction?.expectedDate,
      outcome: auction && isActual(auction) ? String(auction.details?.outcome || '') : undefined,
      prizeWon: auction && isActual(auction) ? num(auction.details || {}, 'prizeAmount') || undefined : undefined,
      dividendDeclared: r2(divExp.reduce((s, t) => s + t.amount, 0)),
      dividendReceived: sum(divAct),
      dividendDate: divAct.map(t => t.settledDate || '').sort().pop(),
      prizeReceivable: r2(prizeExp.reduce((s, t) => s + t.amount, 0)),
      prizeReceived: sum(prizeAct),
      outstanding: r2(Math.max(0, due - paid)),
      net: r2(sum(cash.filter(t => t.flow === 'inflow')) - sum(cash.filter(t => t.flow === 'outflow'))),
      txns: rows.sort(byDate),
    };
  });
};

export const categoryHasSchedule = (cat: CategoryDef) => Boolean(cat.schedule) || cat.txnTypes.some(t => t.expectable);

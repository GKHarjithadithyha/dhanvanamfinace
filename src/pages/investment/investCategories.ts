import {
  Building2, CandlestickChart, CircleDollarSign, Coins, Gem, Handshake, Landmark, LucideIcon, PiggyBank, ScrollText, Shapes,
} from 'lucide-react';
import { InvestmentCategoryId, InvestmentFlow, InvestmentType } from '../../types';

/**
 * Category definitions drive the investment form, the ledger and the schedule. Adding a category or a
 * field is a data change here, not a new screen.
 */

export type Details = Record<string, string | number>;

export interface FieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'percent' | 'date' | 'select' | 'textarea';
  required?: boolean;
  options?: string[];
  hint?: string;
  placeholder?: string;
  default?: string | number;
  /** Read-only value derived from other fields (still stored with the investment). */
  compute?: (d: Details) => number | string | undefined;
  /** Pre-filled from other fields until the operator types their own value. */
  suggest?: (d: Details) => number | string | undefined;
  showIf?: (d: Details) => boolean;
}

/**
 * capital / additional: money invested · expense: costs · income: interest, dividends, rent ·
 * return: capital coming back (redemption, sale, maturity, prize) · valuation / corporate / event: non-cash.
 */
export type TxnKind = 'capital' | 'additional' | 'expense' | 'income' | 'return' | 'valuation' | 'corporate' | 'event';

export interface TxnTypeDef {
  code: string;
  label: string;
  /** Label while the entry is only expected (e.g. "Dividend Declared" before "Dividend Received"). */
  expectedLabel?: string;
  kind: TxnKind;
  /** Unit movement for unit-based assets: in = bought, out = sold, delta = split / bonus / adjustment. */
  units?: 'in' | 'out' | 'delta';
  fields?: FieldDef[];
  /** Can be recorded as an expectation first (status), then settled. */
  expectable?: 'scheduled' | 'declared' | 'accrued';
  /** Operator names the transaction and picks its direction. */
  custom?: boolean;
}

export const flowOf = (kind: TxnKind): InvestmentFlow =>
  kind === 'capital' || kind === 'additional' || kind === 'expense' ? 'outflow' : kind === 'income' || kind === 'return' ? 'inflow' : 'non_cash';

export interface PlannedTxn {
  type: string;
  amount: number;
  expectedDate: string;
  details?: Details;
  installmentNo?: number;
  /** Defaults to 'scheduled'. */
  status?: 'scheduled' | 'declared';
}

export interface CategoryDef {
  id: InvestmentCategoryId;
  label: string;
  blurb: string;
  icon: LucideIcon;
  /** Closest type in the earlier flat register, kept for older reports. */
  legacyType: InvestmentType;
  fields: FieldDef[];
  counterpartyKey: string;
  amountKey: string;
  dateKey: string;
  maturityKey?: string;
  defaultName: (d: Details) => string;
  /** Unit-based assets value holdings as units × latest price. */
  units?: { label: string; priceLabel: string };
  txnTypes: TxnTypeDef[];
  /** Money that moves when the investment is made (settled at creation, or scheduled if it starts later). */
  opening: (d: Details) => PlannedTxn[];
  /** Future expected entries: subscriptions, payouts, coupons, maturities. */
  schedule?: (d: Details) => PlannedTxn[];
  /** Category-specific transaction columns shown in the ledger. */
  ledgerColumns: { key: string; label: string }[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export const num = (d: Details, k: string) => {
  const v = Number(d[k]);
  return Number.isFinite(v) ? v : 0;
};
export const r2 = (v: number) => Math.round(v * 100) / 100;

export const addMonthsTo = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
};

/** Same month, given day (clamped to the month's length). */
const onDay = (date: string, day: number) => {
  if (!day) return date;
  const [y, m] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(Math.max(1, day), last)).padStart(2, '0')}`;
};

export const monthsBetween = (a: string, b: string) => {
  if (!a || !b) return 0;
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + (d2 >= d1 ? 0 : -1);
};

const PER_YEAR: Record<string, number> = { Monthly: 12, Quarterly: 4, 'Half-yearly': 2, Annual: 1 };

/** Splits a total into n parts that add up exactly (last part absorbs rounding). */
const spread = (total: number, n: number) => {
  const each = r2(total / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? r2(total - each * (n - 1)) : each));
};

const CUMULATIVE = 'On maturity (cumulative)';

/** Suggested FD interest from the entered terms; the operator confirms it against the bank's advice. */
export const fdInterest = (d: Details) => {
  const p = num(d, 'principal');
  const r = num(d, 'rate') / 100;
  const t = monthsBetween(String(d.depositDate || ''), String(d.maturityDate || '')) / 12;
  if (!(p > 0 && r > 0 && t > 0)) return undefined;
  if (d.payoutFrequency !== CUMULATIVE || d.compounding === 'Simple interest') return r2(p * r * t);
  const n = PER_YEAR[String(d.compounding)] || 4;
  return r2(p * (Math.pow(1 + r / n, n * t) - 1));
};

// ---------------------------------------------------------------------------
// Shared transaction fields
// ---------------------------------------------------------------------------

const unitsField = (label = 'Units'): FieldDef => ({ key: 'units', label, type: 'number', required: true });
const priceField = (label: string): FieldDef => ({ key: 'price', label, type: 'number', required: true });
const valuationTxn = (priceLabel?: string): TxnTypeDef =>
  priceLabel
    ? { code: 'valuation', label: `${priceLabel} / Valuation Update`, kind: 'valuation', fields: [priceField(priceLabel), { key: 'asOf', label: 'As of date', type: 'date' }] }
    : { code: 'valuation', label: 'Valuation Update', kind: 'valuation', fields: [{ key: 'asOf', label: 'As of date', type: 'date' }, { key: 'basis', label: 'Basis', type: 'text', placeholder: 'e.g. Valuer report, guideline value' }] };

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export const CATEGORIES: CategoryDef[] = [
  {
    id: 'external_chit',
    label: 'External Chit Funds',
    blurb: 'Company subscribes to a chit run by another chit company',
    icon: Handshake,
    legacyType: 'other',
    counterpartyKey: 'chitCompany',
    amountKey: 'monthlySubscription',
    dateKey: 'startDate',
    maturityKey: 'completionDate',
    defaultName: d => [d.schemeName, d.chitCompany].filter(Boolean).join(' — '),
    fields: [
      { key: 'chitCompany', label: 'External chit company', type: 'text', required: true },
      { key: 'schemeName', label: 'Chit scheme name', type: 'text', required: true },
      { key: 'groupId', label: 'External chit group ID', type: 'text' },
      { key: 'ticketNo', label: 'Ticket / subscriber number', type: 'text', required: true },
      { key: 'chitValue', label: 'Total chit value (₹)', type: 'number', required: true },
      { key: 'monthlySubscription', label: 'Monthly subscription (₹)', type: 'number', required: true },
      { key: 'installments', label: 'Total installments', type: 'number', required: true },
      { key: 'paymentFrequency', label: 'Payment frequency', type: 'select', options: ['Monthly', 'Quarterly'], default: 'Monthly' },
      { key: 'startDate', label: 'Start date', type: 'date', required: true },
      { key: 'dueDay', label: 'Subscription due day', type: 'number', required: true, default: 5, hint: 'Day of the month (1–28)' },
      { key: 'auctionDay', label: 'Auction day', type: 'number', hint: 'Day of the month, if fixed' },
      {
        key: 'completionDate', label: 'Expected completion', type: 'date',
        compute: d => (d.startDate && num(d, 'installments') > 0 ? addMonthsTo(String(d.startDate), (num(d, 'installments') - 1) * (d.paymentFrequency === 'Quarterly' ? 3 : 1)) : undefined),
      },
    ],
    txnTypes: [
      { code: 'subscription', label: 'Subscription Paid', expectedLabel: 'Subscription Due', kind: 'capital', expectable: 'scheduled' },
      {
        code: 'auction', label: 'Auction Result', expectedLabel: 'Auction Scheduled', kind: 'event', expectable: 'scheduled',
        fields: [
          { key: 'outcome', label: 'Outcome', type: 'select', options: ['Not won', 'Won by company', 'Not held'], required: true },
          { key: 'prizeAmount', label: 'Prize / winning amount (₹)', type: 'number', showIf: d => d.outcome === 'Won by company' },
          { key: 'auctionWinner', label: 'Winning ticket (if another member)', type: 'text', showIf: d => d.outcome === 'Not won' },
        ],
      },
      { code: 'dividend', label: 'Dividend Received', expectedLabel: 'Dividend Declared', kind: 'income', expectable: 'declared' },
      { code: 'prize', label: 'Prize Amount Received', expectedLabel: 'Prize Receivable', kind: 'return', expectable: 'declared' },
      { code: 'charges', label: 'Charges / Fees', kind: 'expense' },
    ],
    opening: () => [],
    schedule: d => {
      const n = num(d, 'installments');
      const step = d.paymentFrequency === 'Quarterly' ? 3 : 1;
      if (!(n > 0) || !d.startDate) return [];
      return Array.from({ length: n }, (_, i) => {
        const month = addMonthsTo(String(d.startDate), i * step);
        const out: PlannedTxn[] = [{ type: 'subscription', amount: num(d, 'monthlySubscription'), expectedDate: onDay(month, num(d, 'dueDay')), installmentNo: i + 1 }];
        if (num(d, 'auctionDay') > 0) out.push({ type: 'auction', amount: 0, expectedDate: onDay(month, num(d, 'auctionDay')), installmentNo: i + 1 });
        return out;
      }).flat();
    },
    ledgerColumns: [],
  },
  {
    id: 'fixed_deposit',
    label: 'Bank Fixed Deposits',
    blurb: 'Term deposits with banks and NBFCs',
    icon: Landmark,
    legacyType: 'fixed_deposit',
    counterpartyKey: 'bankName',
    amountKey: 'principal',
    dateKey: 'depositDate',
    maturityKey: 'maturityDate',
    defaultName: d => [d.bankName, 'FD', d.fdNumber].filter(Boolean).join(' '),
    fields: [
      { key: 'bankName', label: 'Bank name', type: 'text', required: true },
      { key: 'fdNumber', label: 'FD account / reference no.', type: 'text', required: true },
      { key: 'principal', label: 'Principal (₹)', type: 'number', required: true },
      { key: 'rate', label: 'Interest rate (% p.a.)', type: 'percent', required: true },
      { key: 'depositDate', label: 'Deposit date', type: 'date', required: true },
      { key: 'maturityDate', label: 'Maturity date', type: 'date', required: true },
      { key: 'tenureMonths', label: 'Tenure (months)', type: 'number', compute: d => monthsBetween(String(d.depositDate || ''), String(d.maturityDate || '')) || undefined },
      { key: 'payoutFrequency', label: 'Interest payout', type: 'select', options: [CUMULATIVE, 'Monthly', 'Quarterly', 'Half-yearly', 'Annual'], default: 'Quarterly' },
      { key: 'compounding', label: 'Compounding', type: 'select', options: ['Quarterly', 'Monthly', 'Half-yearly', 'Annual', 'Simple interest'], default: 'Quarterly', showIf: d => d.payoutFrequency === CUMULATIVE },
      { key: 'expectedInterest', label: 'Expected interest (₹)', type: 'number', required: true, suggest: fdInterest, hint: 'Calculated from the terms above. Change it to match the bank’s advice.' },
      { key: 'expectedMaturity', label: 'Expected maturity amount (₹)', type: 'number', compute: d => (num(d, 'principal') > 0 ? r2(num(d, 'principal') + (d.payoutFrequency === CUMULATIVE ? num(d, 'expectedInterest') : 0)) : undefined) },
      { key: 'renewal', label: 'Renewal instructions', type: 'select', options: ['Close on maturity', 'Auto-renew principal', 'Auto-renew principal + interest', 'Decide at maturity'], default: 'Close on maturity' },
    ],
    txnTypes: [
      { code: 'deposit', label: 'Initial Deposit', kind: 'capital' },
      { code: 'additional_deposit', label: 'Additional Deposit', kind: 'additional' },
      { code: 'interest', label: 'Interest Received', expectedLabel: 'Interest Payout Due', kind: 'income', expectable: 'scheduled' },
      { code: 'interest_accrued', label: 'Interest Accrued', expectedLabel: 'Interest Accrued', kind: 'income', expectable: 'accrued' },
      { code: 'premature_withdrawal', label: 'Premature Withdrawal', kind: 'return' },
      { code: 'principal', label: 'Principal Repaid on Maturity', expectedLabel: 'Maturity Due', kind: 'return', expectable: 'scheduled' },
      { code: 'renewal', label: 'Renewal', kind: 'event', fields: [{ key: 'newMaturityDate', label: 'New maturity date', type: 'date', required: true }, { key: 'newRate', label: 'New rate (%)', type: 'percent' }] },
      { code: 'tds', label: 'TDS / Bank Charges', kind: 'expense' },
    ],
    opening: d => [{ type: 'deposit', amount: num(d, 'principal'), expectedDate: String(d.depositDate) }],
    schedule: d => {
      const start = String(d.depositDate || ''), end = String(d.maturityDate || '');
      const interest = num(d, 'expectedInterest');
      if (!start || !end || end <= start) return [];
      const out: PlannedTxn[] = [];
      if (d.payoutFrequency === CUMULATIVE) {
        if (interest > 0) out.push({ type: 'interest', amount: interest, expectedDate: end });
      } else {
        const step = 12 / (PER_YEAR[String(d.payoutFrequency)] || 4);
        const dates: string[] = [];
        for (let i = 1; addMonthsTo(start, i * step) <= end; i++) dates.push(addMonthsTo(start, i * step));
        if (!dates.length || dates[dates.length - 1] !== end) dates.push(end);
        if (interest > 0) spread(interest, dates.length).forEach((a, i) => out.push({ type: 'interest', amount: a, expectedDate: dates[i] }));
      }
      out.push({ type: 'principal', amount: num(d, 'principal'), expectedDate: end });
      return out;
    },
    ledgerColumns: [],
  },
  {
    id: 'mutual_fund',
    label: 'Mutual Funds',
    blurb: 'Lumpsum and SIP holdings, valued on NAV',
    icon: PiggyBank,
    legacyType: 'mutual_fund',
    counterpartyKey: 'amc',
    amountKey: 'amount',
    dateKey: 'purchaseDate',
    defaultName: d => String(d.scheme || ''),
    units: { label: 'Units', priceLabel: 'NAV' },
    fields: [
      { key: 'amc', label: 'AMC name', type: 'text', required: true },
      { key: 'scheme', label: 'Scheme name', type: 'text', required: true },
      { key: 'folio', label: 'Folio number', type: 'text', required: true },
      { key: 'schemeCategory', label: 'Scheme category', type: 'select', options: ['Equity', 'Debt', 'Hybrid', 'Index / ETF', 'Liquid', 'Other'], default: 'Equity' },
      { key: 'mode', label: 'Investment mode', type: 'select', options: ['Lumpsum', 'SIP'], default: 'Lumpsum' },
      { key: 'plan', label: 'Plan', type: 'select', options: ['Direct', 'Regular'], default: 'Direct' },
      { key: 'option', label: 'Option', type: 'select', options: ['Growth', 'IDCW'], default: 'Growth' },
      { key: 'amount', label: 'Initial investment (₹)', type: 'number', required: true },
      { key: 'purchaseDate', label: 'Purchase date', type: 'date', required: true },
      { key: 'units', label: 'Units purchased', type: 'number', required: true },
      { key: 'nav', label: 'Purchase NAV', type: 'number', required: true, suggest: d => (num(d, 'amount') > 0 && num(d, 'units') > 0 ? Number((num(d, 'amount') / num(d, 'units')).toFixed(4)) : undefined) },
      { key: 'sipAmount', label: 'SIP amount (₹)', type: 'number', showIf: d => d.mode === 'SIP' },
      { key: 'sipDay', label: 'SIP day of month', type: 'number', showIf: d => d.mode === 'SIP' },
      { key: 'sipInstallments', label: 'Further SIP installments', type: 'number', showIf: d => d.mode === 'SIP' },
    ],
    txnTypes: [
      { code: 'purchase', label: 'Initial Investment', kind: 'capital', units: 'in', fields: [unitsField(), priceField('NAV')] },
      { code: 'additional', label: 'Additional Purchase', kind: 'additional', units: 'in', fields: [unitsField(), priceField('NAV')] },
      { code: 'sip', label: 'SIP Investment', expectedLabel: 'SIP Due', kind: 'additional', units: 'in', expectable: 'scheduled', fields: [unitsField(), priceField('NAV')] },
      { code: 'redemption', label: 'Redemption', kind: 'return', units: 'out', fields: [unitsField('Units redeemed'), priceField('NAV')] },
      { code: 'switch', label: 'Switch Out', kind: 'return', units: 'out', fields: [unitsField('Units switched'), priceField('NAV'), { key: 'targetScheme', label: 'Switched to scheme', type: 'text' }] },
      { code: 'dividend', label: 'IDCW / Dividend Received', expectedLabel: 'IDCW Declared', kind: 'income', expectable: 'declared' },
      { code: 'unit_adjustment', label: 'Unit Adjustment', kind: 'corporate', units: 'delta', fields: [{ key: 'units', label: 'Units (+/−)', type: 'number', required: true }, { key: 'reason', label: 'Reason', type: 'text', required: true }] },
      valuationTxn('NAV'),
    ],
    opening: d => [{ type: 'purchase', amount: num(d, 'amount'), expectedDate: String(d.purchaseDate), details: { units: num(d, 'units'), price: num(d, 'nav') } }],
    schedule: d => {
      if (d.mode !== 'SIP' || !(num(d, 'sipAmount') > 0) || !(num(d, 'sipInstallments') > 0) || !d.purchaseDate) return [];
      return Array.from({ length: num(d, 'sipInstallments') }, (_, i) => ({
        type: 'sip', amount: num(d, 'sipAmount'), expectedDate: onDay(addMonthsTo(String(d.purchaseDate), i + 1), num(d, 'sipDay')), installmentNo: i + 1,
      }));
    },
    ledgerColumns: [{ key: 'units', label: 'Units' }, { key: 'price', label: 'NAV' }],
  },
  {
    id: 'real_estate',
    label: 'Real Estate & Land',
    blurb: 'Land, plots and buildings held as investments',
    icon: Building2,
    legacyType: 'land_property',
    counterpartyKey: 'seller',
    amountKey: 'purchasePrice',
    dateKey: 'purchaseDate',
    defaultName: d => String(d.propertyName || ''),
    fields: [
      { key: 'propertyName', label: 'Property name', type: 'text', required: true },
      { key: 'propertyType', label: 'Property type', type: 'select', options: ['Land', 'Residential Plot', 'Apartment', 'Commercial', 'Agricultural Land', 'Other'], default: 'Land' },
      { key: 'location', label: 'Location', type: 'text', required: true },
      { key: 'surveyNo', label: 'Survey number', type: 'text' },
      { key: 'area', label: 'Area', type: 'number' },
      { key: 'areaUnit', label: 'Unit', type: 'select', options: ['sq.ft', 'sq.m', 'acres', 'cents', 'guntas'], default: 'sq.ft' },
      { key: 'seller', label: 'Seller / developer', type: 'text', required: true },
      { key: 'purchaseDate', label: 'Purchase date', type: 'date', required: true },
      { key: 'purchasePrice', label: 'Purchase price (₹)', type: 'number', required: true },
      { key: 'registration', label: 'Registration expenses (₹)', type: 'number' },
      { key: 'stampDuty', label: 'Stamp duty (₹)', type: 'number' },
      { key: 'brokerage', label: 'Brokerage (₹)', type: 'number' },
      { key: 'legal', label: 'Legal expenses (₹)', type: 'number' },
      { key: 'totalAcquisition', label: 'Total acquisition cost (₹)', type: 'number', compute: d => r2(['purchasePrice', 'registration', 'stampDuty', 'brokerage', 'legal'].reduce((s, k) => s + num(d, k), 0)) || undefined },
      { key: 'ownership', label: 'Ownership', type: 'text', placeholder: 'e.g. Company, joint with director' },
      { key: 'expectedRent', label: 'Expected monthly rent (₹)', type: 'number' },
      { key: 'rentStartDate', label: 'Rent from', type: 'date', showIf: d => num(d, 'expectedRent') > 0 },
      { key: 'leaseRenewalDate', label: 'Lease renewal date', type: 'date' },
    ],
    txnTypes: [
      { code: 'purchase', label: 'Property Purchase', kind: 'capital' },
      { code: 'registration', label: 'Registration Expenses', kind: 'capital' },
      { code: 'stamp_duty', label: 'Stamp Duty', kind: 'capital' },
      { code: 'brokerage', label: 'Brokerage', kind: 'capital' },
      { code: 'legal', label: 'Legal Expenses', kind: 'capital' },
      { code: 'additional', label: 'Additional Investment', kind: 'additional' },
      { code: 'maintenance', label: 'Maintenance Expense', kind: 'expense' },
      { code: 'property_tax', label: 'Property Tax', kind: 'expense' },
      { code: 'rental', label: 'Rental Income', expectedLabel: 'Rent Due', kind: 'income', expectable: 'scheduled' },
      { code: 'lease', label: 'Lease Income', expectedLabel: 'Lease Income Due', kind: 'income', expectable: 'scheduled' },
      { code: 'lease_renewal', label: 'Lease Renewed', expectedLabel: 'Lease Renewal Due', kind: 'event', expectable: 'scheduled' },
      { code: 'sale', label: 'Sale Proceeds', expectedLabel: 'Sale Proceeds Due', kind: 'return', expectable: 'scheduled' },
      valuationTxn(),
    ],
    opening: d => (['purchase', 'registration', 'stamp_duty', 'brokerage', 'legal'] as const)
      .map(t => ({ type: t, amount: num(d, { purchase: 'purchasePrice', registration: 'registration', stamp_duty: 'stampDuty', brokerage: 'brokerage', legal: 'legal' }[t]), expectedDate: String(d.purchaseDate) }))
      .filter(t => t.amount > 0),
    schedule: d => [
      ...(num(d, 'expectedRent') > 0 && d.rentStartDate
        ? Array.from({ length: 12 }, (_, i) => ({ type: 'rental', amount: num(d, 'expectedRent'), expectedDate: addMonthsTo(String(d.rentStartDate), i), installmentNo: i + 1 }))
        : []),
      ...(d.leaseRenewalDate ? [{ type: 'lease_renewal', amount: 0, expectedDate: String(d.leaseRenewalDate) }] : []),
    ],
    ledgerColumns: [],
  },
  {
    id: 'stocks',
    label: 'Stocks & Equity',
    blurb: 'Listed shares held in demat',
    icon: CandlestickChart,
    legacyType: 'shares',
    counterpartyKey: 'company',
    amountKey: 'cost',
    dateKey: 'purchaseDate',
    defaultName: d => [d.company, d.symbol && `(${d.symbol})`].filter(Boolean).join(' '),
    units: { label: 'Shares', priceLabel: 'Market price' },
    fields: [
      { key: 'company', label: 'Company name', type: 'text', required: true },
      { key: 'symbol', label: 'Stock symbol', type: 'text', required: true },
      { key: 'exchange', label: 'Exchange', type: 'select', options: ['NSE', 'BSE', 'Other'], default: 'NSE' },
      { key: 'isin', label: 'ISIN', type: 'text' },
      { key: 'demat', label: 'Demat account reference', type: 'text' },
      { key: 'purchaseDate', label: 'Purchase date', type: 'date', required: true },
      { key: 'quantity', label: 'Quantity', type: 'number', required: true },
      { key: 'price', label: 'Purchase price per share (₹)', type: 'number', required: true },
      { key: 'brokerage', label: 'Brokerage & charges (₹)', type: 'number' },
      { key: 'cost', label: 'Purchase cost (₹)', type: 'number', compute: d => r2(num(d, 'quantity') * num(d, 'price')) || undefined },
    ],
    txnTypes: [
      { code: 'buy', label: 'Buy', kind: 'capital', units: 'in', fields: [unitsField('Quantity'), priceField('Price per share')] },
      { code: 'additional', label: 'Additional Purchase', kind: 'additional', units: 'in', fields: [unitsField('Quantity'), priceField('Price per share')] },
      { code: 'charges', label: 'Brokerage & Charges', kind: 'capital' },
      { code: 'sell', label: 'Sell', kind: 'return', units: 'out', fields: [unitsField('Quantity sold'), priceField('Sale price per share')] },
      { code: 'dividend', label: 'Dividend Received', expectedLabel: 'Dividend Declared', kind: 'income', expectable: 'declared' },
      { code: 'split', label: 'Stock Split', kind: 'corporate', units: 'delta', fields: [{ key: 'units', label: 'Additional shares from split', type: 'number', required: true }, { key: 'ratio', label: 'Ratio', type: 'text', placeholder: 'e.g. 1:5' }] },
      { code: 'bonus', label: 'Bonus Shares', kind: 'corporate', units: 'delta', fields: [{ key: 'units', label: 'Bonus shares received', type: 'number', required: true }, { key: 'ratio', label: 'Ratio', type: 'text', placeholder: 'e.g. 1:1' }] },
      { code: 'corporate', label: 'Other Corporate Action', kind: 'corporate', units: 'delta', fields: [{ key: 'units', label: 'Shares (+/−)', type: 'number', required: true }, { key: 'reason', label: 'Description', type: 'text', required: true }] },
      valuationTxn('Market price'),
    ],
    opening: d => [
      { type: 'buy', amount: r2(num(d, 'quantity') * num(d, 'price')), expectedDate: String(d.purchaseDate), details: { units: num(d, 'quantity'), price: num(d, 'price') } },
      ...(num(d, 'brokerage') > 0 ? [{ type: 'charges', amount: num(d, 'brokerage'), expectedDate: String(d.purchaseDate) }] : []),
    ],
    ledgerColumns: [{ key: 'units', label: 'Qty' }, { key: 'price', label: 'Price' }],
  },
  {
    id: 'bonds',
    label: 'Bonds & Debentures',
    blurb: 'Coupon-bearing debt instruments',
    icon: ScrollText,
    legacyType: 'bond',
    counterpartyKey: 'issuer',
    amountKey: 'cost',
    dateKey: 'purchaseDate',
    maturityKey: 'maturityDate',
    defaultName: d => [d.issuer, d.instrumentType].filter(Boolean).join(' '),
    units: { label: 'Quantity', priceLabel: 'Market price' },
    fields: [
      { key: 'issuer', label: 'Issuer name', type: 'text', required: true },
      { key: 'instrumentType', label: 'Instrument type', type: 'select', options: ['Corporate Bond', 'NCD', 'Government Security', 'Tax-free Bond', 'Debenture', 'Other'], default: 'Corporate Bond' },
      { key: 'isin', label: 'ISIN', type: 'text' },
      { key: 'faceValue', label: 'Face value per unit (₹)', type: 'number', required: true },
      { key: 'quantity', label: 'Quantity', type: 'number', required: true },
      { key: 'purchasePrice', label: 'Purchase price per unit (₹)', type: 'number', required: true, suggest: d => num(d, 'faceValue') || undefined },
      { key: 'cost', label: 'Purchase cost (₹)', type: 'number', compute: d => r2(num(d, 'quantity') * num(d, 'purchasePrice')) || undefined },
      { key: 'couponRate', label: 'Coupon rate (% p.a.)', type: 'percent', required: true },
      { key: 'couponFrequency', label: 'Coupon frequency', type: 'select', options: ['Annual', 'Half-yearly', 'Quarterly', 'Monthly', 'Zero coupon'], default: 'Annual' },
      { key: 'purchaseDate', label: 'Purchase date', type: 'date', required: true },
      { key: 'maturityDate', label: 'Maturity date', type: 'date', required: true },
      { key: 'redemptionValue', label: 'Redemption value per unit (₹)', type: 'number', suggest: d => num(d, 'faceValue') || undefined },
    ],
    txnTypes: [
      { code: 'purchase', label: 'Initial Purchase', kind: 'capital', units: 'in', fields: [unitsField('Quantity'), priceField('Price per unit')] },
      { code: 'additional', label: 'Additional Purchase', kind: 'additional', units: 'in', fields: [unitsField('Quantity'), priceField('Price per unit')] },
      { code: 'coupon', label: 'Coupon Interest Received', expectedLabel: 'Coupon Due', kind: 'income', expectable: 'scheduled' },
      { code: 'partial_sale', label: 'Partial Sale', kind: 'return', units: 'out', fields: [unitsField('Quantity sold'), priceField('Sale price per unit')] },
      { code: 'redemption', label: 'Redemption', expectedLabel: 'Redemption Due', kind: 'return', units: 'out', expectable: 'scheduled', fields: [unitsField('Quantity redeemed'), priceField('Redemption price per unit')] },
      { code: 'charges', label: 'Transaction Charges', kind: 'expense' },
      valuationTxn('Market price'),
    ],
    opening: d => [{ type: 'purchase', amount: r2(num(d, 'quantity') * num(d, 'purchasePrice')), expectedDate: String(d.purchaseDate), details: { units: num(d, 'quantity'), price: num(d, 'purchasePrice') } }],
    schedule: d => {
      const start = String(d.purchaseDate || ''), end = String(d.maturityDate || '');
      const qty = num(d, 'quantity');
      if (!start || !end || end <= start || !(qty > 0)) return [];
      const out: PlannedTxn[] = [];
      const per = PER_YEAR[String(d.couponFrequency)];
      if (per) {
        const coupon = r2((qty * num(d, 'faceValue') * num(d, 'couponRate')) / 100 / per);
        for (let i = 1; addMonthsTo(start, (i * 12) / per) <= end; i++) out.push({ type: 'coupon', amount: coupon, expectedDate: addMonthsTo(start, (i * 12) / per), installmentNo: i });
      }
      const redeem = num(d, 'redemptionValue') || num(d, 'faceValue');
      out.push({ type: 'redemption', amount: r2(qty * redeem), expectedDate: end, details: { units: qty, price: redeem } });
      return out;
    },
    ledgerColumns: [{ key: 'units', label: 'Qty' }, { key: 'price', label: 'Price' }],
  },
  {
    id: 'gold',
    label: 'Gold & Physical Assets',
    blurb: 'Gold, precious metals and other physical holdings',
    icon: Gem,
    legacyType: 'other',
    counterpartyKey: 'supplier',
    amountKey: 'totalCost',
    dateKey: 'purchaseDate',
    defaultName: d => String(d.assetName || ''),
    units: { label: 'Quantity', priceLabel: 'Rate' },
    fields: [
      { key: 'assetName', label: 'Asset name', type: 'text', required: true },
      { key: 'assetType', label: 'Asset type', type: 'select', options: ['Physical Gold', 'Gold Coins / Bars', 'Silver', 'Platinum', 'Jewellery', 'Other Physical Asset'], default: 'Physical Gold' },
      { key: 'quantity', label: 'Quantity / weight', type: 'number', required: true },
      { key: 'unit', label: 'Unit', type: 'select', options: ['grams', 'kg', 'units', 'carats'], default: 'grams' },
      { key: 'purity', label: 'Purity', type: 'text', placeholder: 'e.g. 24K / 999' },
      { key: 'purchaseDate', label: 'Purchase date', type: 'date', required: true },
      { key: 'rate', label: 'Purchase rate per unit (₹)', type: 'number', required: true },
      { key: 'totalCost', label: 'Total acquisition cost (₹)', type: 'number', compute: d => r2(num(d, 'quantity') * num(d, 'rate')) || undefined },
      { key: 'supplier', label: 'Supplier', type: 'text', required: true },
      { key: 'storage', label: 'Storage location', type: 'text' },
    ],
    txnTypes: [
      { code: 'purchase', label: 'Purchase', kind: 'capital', units: 'in', fields: [unitsField('Quantity'), priceField('Rate per unit')] },
      { code: 'additional', label: 'Additional Purchase', kind: 'additional', units: 'in', fields: [unitsField('Quantity'), priceField('Rate per unit')] },
      { code: 'expense', label: 'Expense (storage, insurance)', kind: 'expense' },
      { code: 'sale', label: 'Sale', kind: 'return', units: 'out', fields: [unitsField('Quantity sold'), priceField('Sale rate per unit')] },
      valuationTxn('Rate'),
    ],
    opening: d => [{ type: 'purchase', amount: r2(num(d, 'quantity') * num(d, 'rate')), expectedDate: String(d.purchaseDate), details: { units: num(d, 'quantity'), price: num(d, 'rate') } }],
    ledgerColumns: [{ key: 'units', label: 'Qty' }, { key: 'price', label: 'Rate' }],
  },
  {
    id: 'private',
    label: 'Private / Business Investments',
    blurb: 'Startups, private companies and partnerships',
    icon: CircleDollarSign,
    legacyType: 'shares',
    counterpartyKey: 'investee',
    amountKey: 'capital',
    dateKey: 'investmentDate',
    maturityKey: 'expectedExitDate',
    defaultName: d => String(d.investee || ''),
    fields: [
      { key: 'investee', label: 'Investee company', type: 'text', required: true },
      { key: 'entityType', label: 'Entity type', type: 'select', options: ['Private Limited', 'LLP', 'Partnership', 'Proprietorship', 'Startup', 'Other'], default: 'Private Limited' },
      { key: 'instrument', label: 'Instrument', type: 'select', options: ['Equity Shares', 'CCPS', 'CCD', 'Partnership Capital', 'Convertible Note', 'Other'], default: 'Equity Shares' },
      { key: 'investmentDate', label: 'Investment date', type: 'date', required: true },
      { key: 'capital', label: 'Capital invested (₹)', type: 'number', required: true },
      { key: 'ownershipPct', label: 'Ownership (%)', type: 'percent' },
      { key: 'shareQty', label: 'Share quantity', type: 'number' },
      { key: 'entryValuation', label: 'Valuation at entry (₹)', type: 'number', hint: 'Recorded as a valuation, not as cash' },
      { key: 'agreementRef', label: 'Agreement reference', type: 'text' },
      { key: 'expectedExitDate', label: 'Expected exit date', type: 'date' },
      { key: 'expectedExitValue', label: 'Expected exit proceeds (₹)', type: 'number', showIf: d => Boolean(d.expectedExitDate) },
    ],
    txnTypes: [
      { code: 'capital', label: 'Capital Contribution', kind: 'capital' },
      { code: 'additional', label: 'Additional Investment', kind: 'additional' },
      { code: 'dividend', label: 'Dividend Received', expectedLabel: 'Dividend Declared', kind: 'income', expectable: 'declared' },
      { code: 'profit_distribution', label: 'Profit Distribution', expectedLabel: 'Distribution Expected', kind: 'income', expectable: 'declared' },
      { code: 'exit', label: 'Exit Proceeds', expectedLabel: 'Exit Expected', kind: 'return', expectable: 'scheduled' },
      valuationTxn(),
    ],
    opening: d => [{ type: 'capital', amount: num(d, 'capital'), expectedDate: String(d.investmentDate) }],
    schedule: d => (d.expectedExitDate && num(d, 'expectedExitValue') > 0 ? [{ type: 'exit', amount: num(d, 'expectedExitValue'), expectedDate: String(d.expectedExitDate) }] : []),
    ledgerColumns: [],
  },
  {
    id: 'other',
    label: 'Other / Custom',
    blurb: 'Anything that fits no other category',
    icon: Shapes,
    legacyType: 'other',
    counterpartyKey: 'counterparty',
    amountKey: 'amount',
    dateKey: 'investmentDate',
    maturityKey: 'expectedReceiptDate',
    defaultName: d => [d.customType, d.counterparty].filter(Boolean).join(' — '),
    fields: [
      { key: 'customType', label: 'Investment type', type: 'text', required: true, placeholder: 'e.g. Recurring deposit, Art, Loan to associate' },
      { key: 'counterparty', label: 'Counterparty', type: 'text', required: true },
      { key: 'amount', label: 'Investment amount (₹)', type: 'number', required: true },
      { key: 'investmentDate', label: 'Investment date', type: 'date', required: true },
      { key: 'expectedReturnAmount', label: 'Expected return (₹)', type: 'number' },
      { key: 'expectedReceiptDate', label: 'Expected receipt date', type: 'date' },
      { key: 'description', label: 'Description', type: 'textarea' },
    ],
    txnTypes: [
      { code: 'investment', label: 'Investment', kind: 'capital' },
      { code: 'additional', label: 'Additional Investment', kind: 'additional' },
      { code: 'income', label: 'Income Received', expectedLabel: 'Income Expected', kind: 'income', expectable: 'scheduled' },
      { code: 'expense', label: 'Expense', kind: 'expense' },
      { code: 'return', label: 'Return / Redemption', expectedLabel: 'Return Expected', kind: 'return', expectable: 'scheduled' },
      { code: 'custom_out', label: 'Custom Payment', kind: 'additional', custom: true },
      { code: 'custom_in', label: 'Custom Receipt', kind: 'income', custom: true, expectable: 'scheduled' },
      valuationTxn(),
    ],
    opening: d => [{ type: 'investment', amount: num(d, 'amount'), expectedDate: String(d.investmentDate) }],
    schedule: d => (d.expectedReceiptDate && num(d, 'expectedReturnAmount') > 0 ? [{ type: 'return', amount: num(d, 'expectedReturnAmount'), expectedDate: String(d.expectedReceiptDate) }] : []),
    ledgerColumns: [],
  },
];

/** Earlier flat records carry only a type; map them onto a category so they join the register. */
const LEGACY: Partial<Record<InvestmentType, InvestmentCategoryId>> = {
  fixed_deposit: 'fixed_deposit', recurring_deposit: 'other', shares: 'stocks', bond: 'bonds', mutual_fund: 'mutual_fund',
  mutual_funds: 'mutual_fund', land_property: 'real_estate', loan: 'private', other: 'other', others: 'other',
};

export const categoryOf = (inv: { categoryId?: InvestmentCategoryId; investmentType?: InvestmentType }): CategoryDef =>
  CATEGORIES.find(c => c.id === (inv.categoryId || LEGACY[inv.investmentType as InvestmentType] || 'other'))!;

export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map(c => [c.id, c])) as Record<InvestmentCategoryId, CategoryDef>;

/** Earlier records used a generic capital entry; the category's own type is used for new ones. */
export const txnTypeOf = (cat: CategoryDef, code: string): TxnTypeDef =>
  cat.txnTypes.find(t => t.code === code) ||
  ({ legacy_capital: { code, label: 'Investment (earlier record)', kind: 'capital' }, legacy_return: { code, label: 'Maturity / Closure Receipt (earlier record)', kind: 'return' } } as Record<string, TxnTypeDef>)[code] ||
  { code, label: code, kind: 'event' };

/** Rebuilds the full field set: user values plus computed fields. */
export const withComputed = (cat: CategoryDef, d: Details): Details => {
  const out = { ...d };
  cat.fields.forEach(f => {
    if (!f.compute) return;
    const v = f.compute(out);
    if (v !== undefined && v !== '') out[f.key] = v;
    else delete out[f.key];
  });
  return out;
};

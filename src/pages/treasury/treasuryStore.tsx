import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useERP } from '../../context/ERPContext';
import { BankAccount, BankBookEntry, CashBookEntry, TransactionClassification } from '../../types';
import { deptOfModule } from '../finance/books/deptConfig';

/**
 * Central Treasury, Phase 1 (frontend). Cash and bank entries live in the existing Central Cash / Bank Books,
 * so module postings appear here too. This store adds what Treasury owns: actual-balance checks,
 * reconciliations and fund transfers. Ledger balances are always derived from entries; nothing overwrites them.
 */

export type Book = 'cash' | 'bank';
export const MODULES = ['Finance', 'Personal Finance', 'Chit Funds', 'Rental'] as const;
export type TreasuryModule = (typeof MODULES)[number];

export type Side = 'receipt' | 'payment' | 'either';
export interface CategoryDef {
  id: string;
  label: string;
  side: Side;
  /** Who / what is on the other side. */
  party: 'free' | 'module' | 'bank' | 'cash' | 'self';
  /** Movement between Treasury's own books: excluded from receipts / payments so it is not counted twice. */
  contra?: boolean;
}

export const CASH_CATEGORIES: CategoryDef[] = [
  { id: 'direct_receipt', label: 'Direct Cash Receipt', side: 'receipt', party: 'free' },
  { id: 'direct_payment', label: 'Direct Cash Payment', side: 'payment', party: 'free' },
  { id: 'from_module', label: 'Cash Received from Module', side: 'receipt', party: 'module' },
  { id: 'to_module', label: 'Cash Issued to Module', side: 'payment', party: 'module' },
  { id: 'deposit', label: 'Cash Deposited into Bank', side: 'payment', party: 'bank', contra: true },
  { id: 'withdrawal', label: 'Cash Withdrawn from Bank', side: 'receipt', party: 'bank', contra: true },
  { id: 'opening', label: 'Opening Balance', side: 'receipt', party: 'self' },
  { id: 'adjustment', label: 'Cash Adjustment', side: 'either', party: 'self' },
];

export const BANK_CATEGORIES: CategoryDef[] = [
  { id: 'direct_receipt', label: 'Direct Bank Receipt', side: 'receipt', party: 'free' },
  { id: 'direct_payment', label: 'Direct Bank Payment', side: 'payment', party: 'free' },
  { id: 'from_module', label: 'Fund Received from Module', side: 'receipt', party: 'module' },
  { id: 'to_module', label: 'Fund Issued to Module', side: 'payment', party: 'module' },
  { id: 'cash_deposit', label: 'Cash Deposited into Bank', side: 'receipt', party: 'cash', contra: true },
  { id: 'cash_withdrawal', label: 'Cash Withdrawn from Bank', side: 'payment', party: 'cash', contra: true },
  { id: 'bank_transfer', label: 'Bank-to-Bank Transfer', side: 'payment', party: 'bank', contra: true },
  { id: 'charges', label: 'Bank Charges', side: 'payment', party: 'free' },
  { id: 'interest', label: 'Interest Credited', side: 'receipt', party: 'free' },
  { id: 'opening', label: 'Opening Balance', side: 'receipt', party: 'self' },
  { id: 'adjustment', label: 'Bank Adjustment', side: 'either', party: 'self' },
];

/** The other leg of a linked movement. */
const COUNTERPART: Record<string, string> = {
  'Cash Deposited into Bank': 'Cash Deposited into Bank',
  'Cash Withdrawn from Bank': 'Cash Withdrawn from Bank',
  'Bank-to-Bank Transfer': 'Bank-to-Bank Transfer',
};

const CONTRA_LABELS = new Set(['Cash Deposited into Bank', 'Cash Withdrawn from Bank', 'Bank-to-Bank Transfer']);

type Entry = CashBookEntry | BankBookEntry;

export const isOpening = (e: Entry) => e.category === 'Opening Balance' || e.sourceRecordId === 'INIT-OPENING' || e.partyName === 'Opening Balance';
export const isContra = (e: Entry) => CONTRA_LABELS.has(e.category || '');
/** Category for display; module postings made before Treasury carry their source module. */
export const categoryOf = (e: Entry) => e.category || (isOpening(e) ? 'Opening Balance' : `${e.sourceModule} posting`);
export const moduleOf = (e: Entry) => e.relatedModule || (e.sourceModule !== 'Central Treasury' && e.sourceModule !== 'General' ? e.sourceModule : '');
const net = (xs: Entry[]) => xs.reduce((s, e) => s + (e.direction === 'receipt' ? e.amount : -e.amount), 0);
const sum = (xs: Entry[]) => xs.reduce((s, e) => s + e.amount, 0);
const chrono = (a: Entry, b: Entry) => a.date.localeCompare(b.date) || a.timestamp.localeCompare(b.timestamp);
export const todayISO = () => new Date().toISOString().slice(0, 10);
export const r2 = (v: number) => Math.round(v * 100) / 100;

export interface LedgerRow<T extends Entry = Entry> { entry: T; running: number }

/** Entries oldest first with a running balance; carry-in is the brought-forward balance. */
export const withRunning = <T extends Entry>(entries: T[], carryIn = 0): LedgerRow<T>[] => {
  let bal = carryIn;
  return [...entries].sort(chrono).map(entry => {
    bal = r2(bal + (entry.direction === 'receipt' ? entry.amount : -entry.amount));
    return { entry, running: bal };
  });
};

export interface PeriodSummary { opening: number; receipts: number; payments: number; contraIn: number; contraOut: number; closing: number }

/** Closing = Opening + Receipts − Payments, with linked contra movements shown separately (counted once). */
export const periodSummary = (entries: Entry[], from: string, to: string, carryIn = 0): PeriodSummary => {
  const before = entries.filter(e => from && e.date < from);
  const inRange = entries.filter(e => (!from || e.date >= from) && (!to || e.date <= to));
  const openingIn = inRange.filter(isOpening);
  const moving = inRange.filter(e => !isOpening(e));
  return {
    opening: r2(carryIn + net(before) + net(openingIn)),
    receipts: r2(sum(moving.filter(e => e.direction === 'receipt' && !isContra(e)))),
    payments: r2(sum(moving.filter(e => e.direction === 'payment' && !isContra(e)))),
    contraIn: r2(sum(moving.filter(e => e.direction === 'receipt' && isContra(e)))),
    contraOut: r2(sum(moving.filter(e => e.direction === 'payment' && isContra(e)))),
    closing: r2(carryIn + net([...before, ...inRange])),
  };
};

// ---------------------------------------------------------------------------
// Treasury-owned records
// ---------------------------------------------------------------------------

export type CheckStatus = 'Reconciled' | 'Difference Found' | 'Pending Verification' | 'Adjustment Required';

export interface BalanceCheck {
  id: string;
  kind: 'actual_balance' | 'reconciliation';
  /** 'cash' or a bank account id. */
  target: string;
  ledger: number;
  actual: number;
  difference: number;
  date: string;
  source: string;
  reference?: string;
  remarks?: string;
  status: CheckStatus;
  by: string;
  at: string;
}

export type TransferStatus =
  | 'Draft' | 'Requested' | 'Pending Approval' | 'Approved' | 'Partially Approved' | 'Transfer Initiated'
  | 'Partially Completed' | 'Completed' | 'Rejected' | 'Cancelled';

export interface TransferSettlement { id: string; date: string; amount: number; reference: string; remarks?: string; entryId: string; by: string; /** Module-side entry (Finance or Personal Finance books). */ moduleEntryId?: string }
export interface TransferEvent { at: string; by: string; action: string; note?: string; amount?: number }

export interface FundTransfer {
  id: string;
  direction: 'incoming' | 'outgoing';
  module: TreasuryModule;
  moduleBook: 'Cashbook' | 'Bankbook';
  /** Module-side book that receives or sends the money: 'cash' or a module bank account id (Finance and Personal Finance). */
  moduleTarget?: string;
  /** Who raised it: Central Treasury, or the module (pull / push). */
  origin?: 'central' | 'module';
  /** Personal Finance: who owns the money, and why it crosses between Central and personal-owned books. */
  fundOwner?: string;
  ownershipBasis?: string;
  method: 'cash' | 'bank';
  /** 'cash' or a central bank account id. */
  centralTarget: string;
  classification: TransactionClassification;
  requested: number;
  approved?: number;
  date: string;
  purpose: string;
  remarks?: string;
  status: TransferStatus;
  settlements: TransferSettlement[];
  history: TransferEvent[];
  createdBy: string;
  createdAt: string;
}

/** What may still move: approved amount for outgoing, requested amount for incoming. */
export const transferCap = (t: FundTransfer) => (t.direction === 'outgoing' ? t.approved ?? 0 : t.requested);
export const transferDone = (t: FundTransfer) => r2(t.settlements.reduce((s, x) => s + x.amount, 0));

interface TreasuryState {
  carryIn: Record<string, { amount: number; date: string }>;
  checks: BalanceCheck[];
  transfers: FundTransfer[];
}

const KEY = 'pbms_treasury_v1';
const load = (): TreasuryState => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* fall through */ }
  return { carryIn: {}, checks: [], transfers: [] };
};

type Res<T = string> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T,>(value: T): Res<T> => ({ ok: true, value });
const fail = (error: string): Res<never> => ({ ok: false, error });

export interface VoucherInput {
  book: Book;
  bankAccountId?: string;
  category: CategoryDef;
  direction: 'receipt' | 'payment';
  date: string;
  party: string;
  purpose: string;
  amount: number;
  classification: TransactionClassification;
  relatedModule?: string;
  /** Other leg: bank account for cash↔bank, destination account for bank↔bank. */
  counterAccountId?: string;
  reference?: string;
  remarks?: string;
  attachmentName?: string;
}

export interface AccountInput {
  bankName: string; accountName: string; accountNumber: string; ifsc: string; accountType: BankAccount['accountType'];
  ownership: string; openingBalance: number; openingBalanceDate: string; status: BankAccount['status']; remarks?: string;
}

interface TreasuryStore extends TreasuryState {
  ledgerBalance: (target: string) => number;
  bankRows: (accountId: string) => LedgerRow<BankBookEntry>[];
  cashRows: LedgerRow<CashBookEntry>[];
  latestCheck: (target: string, kind?: BalanceCheck['kind']) => BalanceCheck | undefined;
  entryReconciled: (e: Entry) => boolean;
  postVoucher: (v: VoucherInput) => Res<string[]>;
  addAccount: (a: AccountInput) => Res<BankAccount>;
  recordCheck: (c: Omit<BalanceCheck, 'id' | 'ledger' | 'difference' | 'status' | 'by' | 'at'> & { status?: CheckStatus }) => Res<BalanceCheck>;
  createTransfer: (t: Omit<FundTransfer, 'id' | 'status' | 'settlements' | 'history' | 'createdBy' | 'createdAt' | 'approved'>, submit: boolean) => Res<FundTransfer>;
  submitTransfer: (id: string) => Res;
  approveTransfer: (id: string, amount: number, note: string) => Res;
  initiateTransfer: (id: string) => Res;
  settleTransfer: (id: string, s: { amount: number; date: string; reference: string; remarks?: string }) => Res;
  rejectTransfer: (id: string, reason: string) => Res;
  cancelTransfer: (id: string, reason: string) => Res;
}

const Ctx = createContext<TreasuryStore | null>(null);
export const useTreasury = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useTreasury must be used inside <TreasuryProvider>');
  return c;
};

const suffix = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

export const TreasuryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { cashBook, bankBook, bankAccounts, postTreasuryEntry, logTreasuryAudit, addBankAccount, userName, userRole, postDeptEntry, financeAccounts, personalAccounts, chitAccounts, rentalAccounts } = useERP();
  const [state, setState] = useState<TreasuryState>(load);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(state)); }, [state]);

  // Balance brought forward: accounts whose recorded balance predates their bank-book entries.
  useEffect(() => {
    const missing = bankAccounts.filter(a => !state.carryIn[a.id]);
    if (!missing.length) return;
    setState(s => {
      const carryIn = { ...s.carryIn };
      missing.forEach(a => {
        if (carryIn[a.id]) return;
        const entries = bankBook.filter(b => b.bankAccountId === a.id);
        const first = [...entries].sort(chrono)[0]?.date || a.openingBalanceDate || todayISO();
        carryIn[a.id] = { amount: r2(a.currentBalance - net(entries)), date: first };
      });
      return { ...s, carryIn };
    });
  }, [bankAccounts, bankBook, state.carryIn]);

  const carry = (id: string) => state.carryIn[id]?.amount || 0;
  const cashRows = useMemo(() => withRunning(cashBook), [cashBook]);
  const bankRows = (id: string) => withRunning(bankBook.filter(b => b.bankAccountId === id), carry(id));
  const ledgerBalance = (target: string) =>
    target === 'cash' ? r2(net(cashBook)) : r2(carry(target) + net(bankBook.filter(b => b.bankAccountId === target)));
  const latestCheck = (target: string, kind?: BalanceCheck['kind']) =>
    [...state.checks].filter(c => c.target === target && (!kind || c.kind === kind)).sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at))[0];
  const entryReconciled = (e: Entry) => {
    const target = 'bankAccountId' in e ? e.bankAccountId : 'cash';
    const last = state.checks.filter(c => c.target === target && c.status === 'Reconciled').sort((a, b) => b.date.localeCompare(a.date))[0];
    return Boolean(last && e.date <= last.date);
  };
  const accName = (id: string) => (id === 'cash' ? 'Central Cash' : bankAccounts.find(a => a.id === id)?.bankName || id);

  const postVoucher: TreasuryStore['postVoucher'] = v => {
    if (!(v.amount > 0)) return fail('Enter an amount greater than zero.');
    if (Math.abs(v.amount * 100 - Math.round(v.amount * 100)) > 1e-6) return fail('Use at most two decimals.');
    if (!v.date) return fail('Select the transaction date.');
    if (v.book === 'bank' && !v.bankAccountId) return fail('Select the bank account.');
    if (v.category.party === 'module' && !v.relatedModule) return fail('Select the related module.');
    if (v.category.party === 'free' && !v.party.trim()) return fail('Enter who the money was received from / paid to.');
    if (!v.purpose.trim()) return fail('Enter the source / purpose.');
    if (v.category.party === 'bank' && !v.counterAccountId) return fail('Select the bank account for the other side.');
    if (v.category.label === 'Bank-to-Bank Transfer' && v.counterAccountId === v.bankAccountId) return fail('Choose a different destination account.');
    const ref = v.reference?.trim();
    if (ref && [...cashBook, ...bankBook].some(e => e.sourceModule === 'Central Treasury' && e.reference?.toLowerCase() === ref.toLowerCase() && e.category === v.category.label)) {
      return fail(`Reference "${ref}" is already recorded for ${v.category.label}. Duplicate entries are not allowed.`);
    }
    const link = v.category.contra ? `CTR-${suffix()}` : undefined;
    const base = {
      amount: r2(v.amount), date: v.date, classification: v.classification, category: v.category.label, purpose: v.purpose.trim(),
      relatedModule: v.relatedModule, reference: ref, remarks: v.remarks?.trim(), attachmentName: v.attachmentName, transferId: link,
    };
    const party = v.category.party === 'module' ? `${v.relatedModule} module` : v.category.party === 'self' ? 'Central Treasury' : v.category.party === 'free' ? v.party.trim() : '';
    const ids: string[] = [];
    if (v.book === 'cash') {
      ids.push(postTreasuryEntry({ ...base, book: 'cash', direction: v.direction, party: party || accName(v.counterAccountId || '') }));
      if (link) ids.push(postTreasuryEntry({ ...base, category: COUNTERPART[v.category.label], book: 'bank', bankAccountId: v.counterAccountId, direction: v.direction === 'receipt' ? 'payment' : 'receipt', party: 'Central Cash' }));
    } else {
      const other = v.category.party === 'cash' ? 'Central Cash' : accName(v.counterAccountId || '');
      ids.push(postTreasuryEntry({ ...base, book: 'bank', bankAccountId: v.bankAccountId, direction: v.direction, party: party || other }));
      if (link && v.category.party === 'cash') ids.push(postTreasuryEntry({ ...base, category: COUNTERPART[v.category.label], book: 'cash', direction: v.direction === 'receipt' ? 'payment' : 'receipt', party: accName(v.bankAccountId!) }));
      if (link && v.category.party === 'bank') ids.push(postTreasuryEntry({ ...base, book: 'bank', bankAccountId: v.counterAccountId, direction: 'receipt', party: accName(v.bankAccountId!) }));
    }
    return ok(ids);
  };

  const addAccount: TreasuryStore['addAccount'] = a => {
    if (!a.bankName.trim() || !a.accountName.trim()) return fail('Enter the bank name and account name.');
    if (!/^\d{6,18}$/.test(a.accountNumber.replace(/\s/g, ''))) return fail('Account number must be 6–18 digits.');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(a.ifsc.trim().toUpperCase())) return fail('Enter a valid 11-character IFSC (e.g. HDFC0001234).');
    if (bankAccounts.some(b => b.accountNumber.replace(/\s/g, '') === a.accountNumber.replace(/\s/g, ''))) return fail('This account number is already registered.');
    if (!(a.openingBalance >= 0)) return fail('Opening balance must be zero or more.');
    if (!a.openingBalanceDate) return fail('Enter the opening balance date.');
    const acc = addBankAccount({
      bankName: a.bankName.trim(), accountName: a.accountName.trim(), accountNumber: a.accountNumber.replace(/\s/g, ''), ifsc: a.ifsc.trim().toUpperCase(),
      accountType: a.accountType, ownership: a.ownership.trim(), openingBalance: a.openingBalance, openingBalanceDate: a.openingBalanceDate, status: a.status, remarks: a.remarks?.trim(),
    });
    setState(s => ({ ...s, carryIn: { ...s.carryIn, [acc.id]: { amount: 0, date: a.openingBalanceDate } } }));
    if (a.openingBalance > 0) {
      postTreasuryEntry({
        book: 'bank', account: acc, bankAccountId: acc.id, direction: 'receipt', amount: a.openingBalance, date: a.openingBalanceDate,
        classification: 'accounted', category: 'Opening Balance', party: 'Opening Balance', purpose: 'Opening balance on registration', affectsAccountBalance: false,
      });
    }
    logTreasuryAudit('BANK_ACCOUNT_ADDED', 'Bank Account', acc.id, `${acc.bankName} · ${a.accountName} · ending ${acc.accountNumber.slice(-4)} · opening ₹${a.openingBalance.toLocaleString('en-IN')}`);
    return ok(acc);
  };

  const recordCheck: TreasuryStore['recordCheck'] = c => {
    if (!Number.isFinite(c.actual) || c.actual < 0) return fail('Enter the actual balance (0 or more).');
    if (!c.date) return fail('Enter the balance date.');
    if (c.date > todayISO()) return fail('The balance date cannot be in the future.');
    const ledger = ledgerBalance(c.target);
    const difference = r2(c.actual - ledger);
    const status: CheckStatus = c.status || (Math.abs(difference) < 0.005 ? 'Reconciled' : 'Difference Found');
    if (status === 'Reconciled' && Math.abs(difference) >= 0.005) return fail('A balance with a difference cannot be marked Reconciled.');
    const check: BalanceCheck = { ...c, id: `${c.kind === 'reconciliation' ? 'RCN' : 'ABV'}-${suffix()}`, ledger, difference, status, by: userName, at: new Date().toISOString() };
    setState(s => ({ ...s, checks: [check, ...s.checks] }));
    logTreasuryAudit(
      c.kind === 'reconciliation' ? 'RECONCILIATION_COMPLETED' : 'ACTUAL_BALANCE_UPDATED',
      'Reconciliation', `${check.id} · ${accName(c.target)}`,
      `${status} · ledger ₹${ledger.toLocaleString('en-IN')} vs actual ₹${c.actual.toLocaleString('en-IN')} (difference ₹${difference.toLocaleString('en-IN')}) · ${c.source}${c.remarks ? ` — ${c.remarks}` : ''}`,
      String(latestCheck(c.target)?.actual ?? ''), String(c.actual)
    );
    return ok(check);
  };

  // ---- Fund transfers ------------------------------------------------------

  const patchTransfer = (id: string, fn: (t: FundTransfer) => FundTransfer) => setState(s => ({ ...s, transfers: s.transfers.map(t => (t.id === id ? fn(t) : t)) }));
  const ev = (action: string, note?: string, amount?: number): TransferEvent => ({ at: new Date().toISOString(), by: userName, action, note, amount });
  const find = (id: string) => state.transfers.find(t => t.id === id);

  const createTransfer: TreasuryStore['createTransfer'] = (t, submit) => {
    if (!(t.requested > 0)) return fail('Enter the requested amount.');
    if (!t.purpose.trim()) return fail('Enter the purpose.');
    if (t.method === 'bank' && t.centralTarget === 'cash') return fail('Select the central bank account.');
    const dept = deptOfModule(t.module);
    if (dept && !t.moduleTarget) return fail(`Select the ${t.module} cashbook or bank account.`);
    if (dept && t.moduleTarget !== 'cash' && !({ finance: financeAccounts, personal: personalAccounts, chit: chitAccounts, rental: rentalAccounts }[dept]).some(a => a.id === t.moduleTarget)) return fail(`Select a valid ${t.module} bank account.`);
    // Personal funds never cross with company funds without a stated owner and basis.
    if (dept === 'personal' && (!t.fundOwner?.trim() || !t.ownershipBasis)) return fail('Name the fund owner and the ownership basis for a Personal Finance transfer.');
    const year = new Date().getFullYear();
    const prefix = `TRF-${year}-`;
    const seq = Math.max(0, ...state.transfers.filter(x => x.id.startsWith(prefix)).map(x => Number(x.id.slice(prefix.length)) || 0)) + 1;
    const status: TransferStatus = !submit ? 'Draft' : t.direction === 'outgoing' ? 'Pending Approval' : 'Requested';
    const rec: FundTransfer = {
      ...t, purpose: t.purpose.trim(), id: `${prefix}${String(seq).padStart(4, '0')}`, status, settlements: [],
      history: [ev(submit ? 'Requested' : 'Saved as draft', t.purpose.trim(), t.requested)], createdBy: userName, createdAt: new Date().toISOString(),
    };
    setState(s => ({ ...s, transfers: [rec, ...s.transfers] }));
    logTreasuryAudit('FUND_TRANSFER_REQUESTED', 'Fund Transfer', rec.id, `${t.direction === 'incoming' ? `${t.module} → Central` : `Central → ${t.module}`} · ₹${t.requested.toLocaleString('en-IN')} · ${status}`);
    return ok(rec);
  };

  const submitTransfer: TreasuryStore['submitTransfer'] = id => {
    const t = find(id);
    if (!t || t.status !== 'Draft') return fail('Only a draft can be submitted.');
    const status: TransferStatus = t.direction === 'outgoing' ? 'Pending Approval' : 'Requested';
    patchTransfer(id, x => ({ ...x, status, history: [...x.history, ev('Requested')] }));
    logTreasuryAudit('FUND_TRANSFER_REQUESTED', 'Fund Transfer', id, `Submitted · ${status}`);
    return ok(id);
  };

  const approveTransfer: TreasuryStore['approveTransfer'] = (id, amount, note) => {
    if (userRole !== 'admin') return fail('Approval requires the Administrator role.');
    const t = find(id);
    if (!t || t.direction !== 'outgoing' || t.status !== 'Pending Approval') return fail('This transfer is not awaiting approval.');
    if (!(amount > 0) || amount > t.requested) return fail(`Approve between ₹1 and the requested ₹${t.requested.toLocaleString('en-IN')}.`);
    const status: TransferStatus = amount < t.requested ? 'Partially Approved' : 'Approved';
    patchTransfer(id, x => ({ ...x, approved: r2(amount), status, history: [...x.history, ev(status, note, amount)] }));
    logTreasuryAudit('FUND_TRANSFER_APPROVED', 'Fund Transfer', id, `${status} ₹${amount.toLocaleString('en-IN')} of ₹${t.requested.toLocaleString('en-IN')}${note ? ` — ${note}` : ''}`, String(t.requested), String(amount));
    return ok(id);
  };

  const initiateTransfer: TreasuryStore['initiateTransfer'] = id => {
    const t = find(id);
    if (!t || !['Approved', 'Partially Approved'].includes(t.status)) return fail('Approve the transfer first.');
    patchTransfer(id, x => ({ ...x, status: 'Transfer Initiated', history: [...x.history, ev('Transfer Initiated', 'No balance changes until the transfer is recorded')] }));
    logTreasuryAudit('FUND_TRANSFER_INITIATED', 'Fund Transfer', id, 'Marked as initiated');
    return ok(id);
  };

  const settleTransfer: TreasuryStore['settleTransfer'] = (id, s) => {
    const t = find(id);
    if (!t) return fail('Transfer not found.');
    const allowed = t.direction === 'incoming' ? ['Requested', 'Partially Completed'] : ['Approved', 'Partially Approved', 'Transfer Initiated', 'Partially Completed'];
    if (!allowed.includes(t.status)) return fail(t.direction === 'outgoing' ? 'The transfer must be approved before money moves.' : 'This transfer cannot receive money now.');
    const remaining = r2(transferCap(t) - transferDone(t));
    if (!(s.amount > 0)) return fail('Enter the actual amount.');
    if (s.amount - remaining > 0.004) return fail(`Only ₹${remaining.toLocaleString('en-IN')} remains on this transfer.`);
    if (!s.reference.trim()) return fail('Enter the transaction reference.');
    if (t.settlements.some(x => x.reference.toLowerCase() === s.reference.trim().toLowerCase())) return fail('This reference is already recorded on the transfer. Duplicate posting is not allowed.');
    if (!s.date) return fail('Enter the transfer date.');
    const incoming = t.direction === 'incoming';
    const settlementId = `TS-${suffix()}`;
    const entryId = postTreasuryEntry({
      book: t.method, bankAccountId: t.method === 'bank' ? t.centralTarget : undefined,
      direction: incoming ? 'receipt' : 'payment', amount: r2(s.amount), date: s.date, classification: t.classification,
      category: t.method === 'cash' ? (incoming ? 'Cash Received from Module' : 'Cash Issued to Module') : incoming ? 'Fund Received from Module' : 'Fund Issued to Module',
      party: `${t.module} module`, purpose: t.ownershipBasis ? `${t.purpose} (${t.ownershipBasis})` : t.purpose, relatedModule: t.module, reference: s.reference.trim(),
      remarks: s.remarks, transferId: t.id, fundOwner: t.fundOwner,
    });
    const done = r2(transferDone(t) + s.amount);
    const status: TransferStatus = done >= transferCap(t) - 0.004 ? 'Completed' : 'Partially Completed';
    // The module side of the same movement, under the same transfer reference (never income or expense).
    const dept = deptOfModule(t.module);
    const moduleEntryId = dept && t.moduleTarget
      ? postDeptEntry(dept, {
          book: t.moduleTarget === 'cash' ? 'cash' : 'bank', bankAccountId: t.moduleTarget === 'cash' ? undefined : t.moduleTarget,
          direction: incoming ? 'payment' : 'receipt', amount: r2(s.amount), date: s.date, classification: t.classification,
          category: incoming ? 'Funds Remitted to Central' : 'Funds Received from Central', party: 'Central Treasury', purpose: t.purpose,
          reference: s.reference.trim(), remarks: [t.ownershipBasis, s.remarks].filter(Boolean).join(' · ') || undefined, transferId: t.id,
          sourceKey: `TRF:${t.id}:${settlementId}`, origin: 'transfer', fundOwner: t.fundOwner,
        }) || undefined
      : undefined;
    const settlement: TransferSettlement = { id: settlementId, date: s.date, amount: r2(s.amount), reference: s.reference.trim(), remarks: s.remarks, entryId, moduleEntryId, by: userName };
    patchTransfer(id, x => ({ ...x, status, settlements: [...x.settlements, settlement], history: [...x.history, ev(incoming ? 'Receipt recorded' : 'Transfer recorded', `${s.reference.trim()} · entry ${entryId}`, s.amount)] }));
    logTreasuryAudit(status === 'Completed' ? 'TRANSFER_COMPLETED' : 'TRANSFER_PARTIALLY_COMPLETED', 'Fund Transfer', id, `₹${s.amount.toLocaleString('en-IN')} ${incoming ? 'received' : 'sent'} · ref ${s.reference.trim()} · central entry ${entryId} · ${done.toLocaleString('en-IN')} of ${transferCap(t).toLocaleString('en-IN')}`);
    return ok(entryId);
  };

  const rejectTransfer: TreasuryStore['rejectTransfer'] = (id, reason) => {
    if (userRole !== 'admin') return fail('Rejection requires the Administrator role.');
    const t = find(id);
    if (!t || !['Requested', 'Pending Approval'].includes(t.status)) return fail('Only a requested transfer can be rejected.');
    if (!reason.trim()) return fail('Give a reason.');
    patchTransfer(id, x => ({ ...x, status: 'Rejected', history: [...x.history, ev('Rejected', reason.trim())] }));
    logTreasuryAudit('FUND_TRANSFER_REJECTED', 'Fund Transfer', id, reason.trim());
    return ok(id);
  };

  const cancelTransfer: TreasuryStore['cancelTransfer'] = (id, reason) => {
    const t = find(id);
    if (!t || ['Completed', 'Rejected', 'Cancelled', 'Partially Completed'].includes(t.status)) return fail('This transfer can no longer be cancelled.');
    if (!reason.trim()) return fail('Give a reason.');
    patchTransfer(id, x => ({ ...x, status: 'Cancelled', history: [...x.history, ev('Cancelled', reason.trim())] }));
    logTreasuryAudit('FUND_TRANSFER_CANCELLED', 'Fund Transfer', id, reason.trim());
    return ok(id);
  };

  const value: TreasuryStore = {
    ...state, ledgerBalance, bankRows, cashRows, latestCheck, entryReconciled,
    postVoucher, addAccount, recordCheck, createTransfer, submitTransfer, approveTransfer, initiateTransfer, settleTransfer, rejectTransfer, cancelTransfer,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

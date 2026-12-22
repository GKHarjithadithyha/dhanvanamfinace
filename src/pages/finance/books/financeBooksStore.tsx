import React, { createContext, useContext, useEffect, useState } from 'react';
import { useERP } from '../../../context/ERPContext';
import { categoriesFor, categoryIdFor, deptOfExpense, paymentsOf } from '../../../utils/expenseRecord';
import { BankAccount, ChitRef, DeptBookEntry, ExpenseRecord, RentalRef, PaymentMode, TransactionClassification, UserRole } from '../../../types';
import { BalanceCheck, CheckStatus, FundTransfer, TransferStatus, r2, todayISO, useTreasury } from '../../treasury/treasuryStore';
import { DEPTS, DeptConfig, DeptId } from './deptConfig';

/**
 * Departmental books (Finance, Personal Finance). Cash and bank entries live in ERPContext because the loan
 * workflows post there directly. This store adds what the department manages around them: manual vouchers,
 * balance checks, expenses, and pull / push fund requests that run through Central Treasury's Fund Transfers.
 * Each department mounts its own provider, so records, balances and expenses never mix.
 */

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export interface FinCategory {
  id: string;
  label: string;
  side: 'receipt' | 'payment' | 'either';
  /** member = a Chit Funds member (group + ticket) chosen from the chit allocations. */
  party: 'free' | 'loan' | 'bank' | 'cash' | 'self' | 'member' | 'tenant';
  /** Movement between Finance's own books (counted once, never income or expense). */
  contra?: boolean;
}

export const FIN_CASH_CATEGORIES: FinCategory[] = [
  { id: 'receipt', label: 'Cash Receipt', side: 'receipt', party: 'free' },
  { id: 'payment', label: 'Cash Payment', side: 'payment', party: 'free' },
  { id: 'interest', label: 'Interest Receipt', side: 'receipt', party: 'loan' },
  { id: 'penalty', label: 'Penalty Receipt', side: 'receipt', party: 'loan' },
  { id: 'deposit', label: 'Cash Deposited into Bank', side: 'payment', party: 'bank', contra: true },
  { id: 'withdrawal', label: 'Cash Withdrawn from Bank', side: 'receipt', party: 'bank', contra: true },
  { id: 'adjustment', label: 'Cash Adjustment', side: 'either', party: 'self' },
  { id: 'opening', label: 'Opening Balance', side: 'receipt', party: 'self' },
];

export const FIN_BANK_CATEGORIES: FinCategory[] = [
  { id: 'receipt', label: 'Direct Bank Receipt', side: 'receipt', party: 'free' },
  { id: 'payment', label: 'Direct Bank Payment', side: 'payment', party: 'free' },
  { id: 'interest', label: 'Interest Receipt', side: 'receipt', party: 'loan' },
  { id: 'penalty', label: 'Penalty Receipt', side: 'receipt', party: 'loan' },
  { id: 'charges', label: 'Bank Charges', side: 'payment', party: 'free' },
  { id: 'bank_interest', label: 'Bank Interest', side: 'receipt', party: 'free' },
  { id: 'cash_deposit', label: 'Cash Deposited into Bank', side: 'receipt', party: 'cash', contra: true },
  { id: 'cash_withdrawal', label: 'Cash Withdrawn from Bank', side: 'payment', party: 'cash', contra: true },
  { id: 'bank_transfer', label: 'Bank-to-Bank Transfer', side: 'payment', party: 'bank', contra: true },
  { id: 'adjustment', label: 'Bank Adjustment', side: 'either', party: 'self' },
  { id: 'opening', label: 'Opening Balance', side: 'receipt', party: 'self' },
];

/** Chit Funds manual categories. Subscriptions and prize payments are posted by Collections and Prize Disbursement. */
export const CHIT_CASH_CATEGORIES: FinCategory[] = [
  { id: 'receipt', label: 'Direct Cash Receipt', side: 'receipt', party: 'free' },
  { id: 'member_receipt', label: 'Other Member Receipts', side: 'receipt', party: 'member' },
  { id: 'refund_reversal', label: 'Member Refund Reversal', side: 'receipt', party: 'member' },
  { id: 'refund', label: 'Member Refund', side: 'payment', party: 'member' },
  { id: 'payment', label: 'Other Cash Payments', side: 'payment', party: 'free' },
  { id: 'deposit', label: 'Cash Deposited into Bank', side: 'payment', party: 'bank', contra: true },
  { id: 'withdrawal', label: 'Cash Withdrawn from Bank', side: 'receipt', party: 'bank', contra: true },
  { id: 'adjustment', label: 'Cash Adjustment', side: 'either', party: 'self' },
  { id: 'opening', label: 'Opening Balance', side: 'receipt', party: 'self' },
];

export const CHIT_BANK_CATEGORIES: FinCategory[] = [
  { id: 'receipt', label: 'Direct Bank Receipt', side: 'receipt', party: 'free' },
  { id: 'prize_reversal', label: 'Prize Refund / Reversal', side: 'receipt', party: 'member' },
  { id: 'bank_interest', label: 'Bank Interest Credited', side: 'receipt', party: 'free' },
  { id: 'refund', label: 'Member Refund', side: 'payment', party: 'member' },
  { id: 'charges', label: 'Bank Charges', side: 'payment', party: 'free' },
  { id: 'payment', label: 'Other Bank Payments', side: 'payment', party: 'free' },
  { id: 'cash_deposit', label: 'Cash Deposited into Bank', side: 'receipt', party: 'cash', contra: true },
  { id: 'cash_withdrawal', label: 'Cash Withdrawn from Bank', side: 'payment', party: 'cash', contra: true },
  { id: 'bank_transfer', label: 'Bank-to-Bank Transfer', side: 'payment', party: 'bank', contra: true },
  { id: 'adjustment', label: 'Bank Adjustment', side: 'either', party: 'self' },
  { id: 'opening', label: 'Opening Balance', side: 'receipt', party: 'self' },
];

/**
 * Rental manual categories. Rent, deposits, advance, exit refunds and expense payments are posted by the existing
 * Rental workflows (Collections, Tenant allocation, Settlement, Expense Management), so their records stay in step.
 */
export const RENTAL_CASH_CATEGORIES: FinCategory[] = [
  { id: 'tenant_receipt', label: 'Other Tenant Receipts', side: 'receipt', party: 'tenant' },
  { id: 'receipt', label: 'Direct Cash Receipt', side: 'receipt', party: 'free' },
  { id: 'tenant_refund', label: 'Tenant Refund', side: 'payment', party: 'tenant' },
  { id: 'payment', label: 'Other Cash Payments', side: 'payment', party: 'free' },
  { id: 'deposit', label: 'Cash Deposited into Bank', side: 'payment', party: 'bank', contra: true },
  { id: 'withdrawal', label: 'Cash Withdrawn from Bank', side: 'receipt', party: 'bank', contra: true },
  { id: 'adjustment', label: 'Cash Adjustment', side: 'either', party: 'self' },
  { id: 'opening', label: 'Opening Balance', side: 'receipt', party: 'self' },
];

export const RENTAL_BANK_CATEGORIES: FinCategory[] = [
  { id: 'tenant_receipt', label: 'Tenant Receipts', side: 'receipt', party: 'tenant' },
  { id: 'receipt', label: 'Direct Bank Receipt', side: 'receipt', party: 'free' },
  { id: 'bank_interest', label: 'Bank Interest Credited', side: 'receipt', party: 'free' },
  { id: 'tenant_refund', label: 'Tenant Refund', side: 'payment', party: 'tenant' },
  { id: 'property_payment', label: 'Property-related Payments', side: 'payment', party: 'free' },
  { id: 'charges', label: 'Bank Charges', side: 'payment', party: 'free' },
  { id: 'payment', label: 'Other Bank Payments', side: 'payment', party: 'free' },
  { id: 'cash_deposit', label: 'Cash Deposited into Bank', side: 'receipt', party: 'cash', contra: true },
  { id: 'cash_withdrawal', label: 'Cash Withdrawn from Bank', side: 'payment', party: 'cash', contra: true },
  { id: 'bank_transfer', label: 'Bank-to-Bank Transfer', side: 'payment', party: 'bank', contra: true },
  { id: 'adjustment', label: 'Bank Adjustment', side: 'either', party: 'self' },
  { id: 'opening', label: 'Opening Balance', side: 'receipt', party: 'self' },
];

export const RENTAL_AUTOMATIC_CATEGORIES = [
  { label: 'Rent Received / Rent Arrears Received', from: 'Rental → Collection Management (actual amount, per rent period)' },
  { label: 'Security Deposit Received', from: 'Rental → Tenant allocation (refundable, not rental income)' },
  { label: 'Advance Rent Received', from: 'Rental → Tenant allocation (kept apart from monthly rent)' },
  { label: 'Security Deposit Refund', from: 'Rental → Exit settlement refunds (linked to the settlement)' },
  { label: 'Other Tenant Receipts', from: 'Rental → Exit settlement dues paid by the tenant' },
  { label: 'Expense Payment', from: 'Rental → Expense Management (cash or the chosen Rental bank account)' },
  { label: 'Funds Received from Central / Remitted to Central', from: 'Fund Transfers (recorded by Central Treasury)' },
];

export const CATEGORIES: Record<DeptId, { cash: FinCategory[]; bank: FinCategory[] }> = {
  rental: { cash: RENTAL_CASH_CATEGORIES, bank: RENTAL_BANK_CATEGORIES },
  finance: { cash: FIN_CASH_CATEGORIES, bank: FIN_BANK_CATEGORIES },
  personal: { cash: FIN_CASH_CATEGORIES, bank: FIN_BANK_CATEGORIES },
  chit: { cash: CHIT_CASH_CATEGORIES, bank: CHIT_BANK_CATEGORIES },
};

export const CHIT_AUTOMATIC_CATEGORIES = [
  { label: 'Member Subscription', from: 'Chit Funds → Payment Collection (current month, actual amount received)' },
  { label: 'Subscription Arrears Collection', from: 'Chit Funds → Payment Collection (an earlier month)' },
  { label: 'Prize Amount Disbursement', from: 'Chit Funds → Prize Disbursement (when the prize is actually paid)' },
  { label: 'Expense Payment', from: 'Chit Funds → Expenses' },
  { label: 'Funds Received from Central', from: 'Request Funds from Central (recorded by Central Treasury)' },
  { label: 'Funds Remitted to Central', from: 'Transfer Funds to Central (confirmed by Central Treasury)' },
];
/** Never posted to the books: dividend credits and next-month adjustments stay in member ledgers, commission in the auction record. */
export const CHIT_LEDGER_ONLY = ['Dividend credits (member ledger)', 'Next-month subscription adjustment', 'Foreman commission allocation', 'Auction result / prize declared (payable)'];

/** Posted only by their own workflow, so loan balances, expenses and transfers stay consistent. */
export const AUTOMATIC_CATEGORIES = [
  { label: 'Loan Collection', from: 'Finance → Collections (principal, interest and penalty breakup)' },
  { label: 'Loan Disbursement', from: 'Finance → Loan Register / Disbursement' },
  { label: 'Loan Top-Up Disbursement', from: 'Finance → Top-Up' },
  { label: 'Expense Payment', from: 'Finance → Expenses' },
  { label: 'Funds Received from Central', from: 'Request Funds from Central (recorded by Central Treasury)' },
  { label: 'Funds Remitted to Central', from: 'Transfer Funds to Central (confirmed by Central Treasury)' },
];

const INTERNAL = new Set(['Cash Deposited into Bank', 'Cash Withdrawn from Bank', 'Bank-to-Bank Transfer']);
const CENTRAL_IN = 'Funds Received from Central';
const CENTRAL_OUT = 'Funds Remitted to Central';
export const isOpeningEntry = (e: DeptBookEntry) => e.category === 'Opening Balance';
/** Reversed entries and their reversals cancel out; they never count as receipts or payments. */
const isCancelled = (e: DeptBookEntry) => Boolean(e.reversedBy || e.reversalOf);
const net = (xs: DeptBookEntry[]) => xs.reduce((s, e) => s + (e.direction === 'receipt' ? e.amount : -e.amount), 0);
const sum = (xs: DeptBookEntry[]) => r2(xs.reduce((s, e) => s + e.amount, 0));
const chrono = (a: DeptBookEntry, b: DeptBookEntry) => a.date.localeCompare(b.date) || a.timestamp.localeCompare(b.timestamp);

export interface FinSummary {
  opening: number; receipts: number; payments: number; fromCentral: number; toCentral: number;
  internalIn: number; internalOut: number; closing: number; credits: number; debits: number;
}

/** Closing = Opening + Receipts − Payments, with Central and cash↔bank movements shown separately. */
export const finSummary = (entries: DeptBookEntry[], from: string, to: string): FinSummary => {
  const before = entries.filter(e => from && e.date < from);
  const range = entries.filter(e => (!from || e.date >= from) && (!to || e.date <= to));
  const moving = range.filter(e => !isOpeningEntry(e) && !isCancelled(e));
  const pick = (dir: 'receipt' | 'payment', f: (e: DeptBookEntry) => boolean) => sum(moving.filter(e => e.direction === dir && f(e)));
  const ordinary = (e: DeptBookEntry) => !INTERNAL.has(e.category || '') && e.category !== CENTRAL_IN && e.category !== CENTRAL_OUT;
  return {
    opening: r2(net(before) + net(range.filter(isOpeningEntry))),
    receipts: pick('receipt', ordinary),
    payments: pick('payment', ordinary),
    fromCentral: pick('receipt', e => e.category === CENTRAL_IN),
    toCentral: pick('payment', e => e.category === CENTRAL_OUT),
    internalIn: pick('receipt', e => INTERNAL.has(e.category || '')),
    internalOut: pick('payment', e => INTERNAL.has(e.category || '')),
    credits: pick('receipt', () => true),
    debits: pick('payment', () => true),
    closing: r2(net([...before, ...range])),
  };
};

export interface FinRow { entry: DeptBookEntry; running: number }
export const finRunning = (entries: DeptBookEntry[]): FinRow[] => {
  let bal = 0;
  return [...entries].sort(chrono).map(entry => { bal = r2(bal + (entry.direction === 'receipt' ? entry.amount : -entry.amount)); return { entry, running: bal }; });
};

// ---------------------------------------------------------------------------
// Permissions (on the ERP's Administrator / Employee roles)
// ---------------------------------------------------------------------------

export type FinPermission =
  | 'viewCashbook' | 'addCash' | 'viewBankbook' | 'manageBankAccounts' | 'addBank' | 'createExpense' | 'approveExpense'
  | 'requestFunds' | 'returnFunds' | 'reconcile' | 'reverse';
const PERMS: Record<FinPermission, UserRole[]> = {
  viewCashbook: ['admin', 'employee'], addCash: ['admin', 'employee'], viewBankbook: ['admin', 'employee'],
  manageBankAccounts: ['admin'], addBank: ['admin', 'employee'], createExpense: ['admin', 'employee'], approveExpense: ['admin'],
  requestFunds: ['admin', 'employee'], returnFunds: ['admin', 'employee'], reconcile: ['admin'], reverse: ['admin'],
};

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export type ExpenseStatus = 'Draft' | 'Submitted' | 'Approved' | 'Pending Payment' | 'Partially Paid' | 'Paid' | 'Rejected' | 'Cancelled';

export interface ExpensePayment { id: string; date: string; amount: number; mode: PaymentMode; accountId?: string; reference?: string; entryId: string; by: string }

export interface FinExpense {
  id: string;
  date: string;
  category: string;
  description: string;
  payee: string;
  invoiceNo?: string;
  amount: number;
  classification: TransactionClassification;
  status: ExpenseStatus;
  remarks?: string;
  attachmentName?: string;
  /** Chit Funds: related chit group, where applicable. */
  groupId?: string;
  schemeId?: string;
  /** Finance / Personal Finance: related loan, where applicable. */
  loanId?: string;
  /** Rental: property, unit, agreement and tenant, where applicable. */
  parentPropertyId?: string;
  childPropertyId?: string;
  agreementId?: string;
  tenantProfileId?: string;
  /** Personal Finance: owner of the funds. */
  fundOwner?: string;
  payments: ExpensePayment[];
  history: { at: string; by: string; action: string; note?: string }[];
  createdBy: string;
  createdAt: string;
  updatedBy?: string;
  updatedAt?: string;
}

export const expensePaid = (x: FinExpense) => r2(x.payments.reduce((s, p) => s + p.amount, 0));

/** Department view of the shared Master Expense record. */
export const toFinExpense = (e: ExpenseRecord): FinExpense => ({
  id: e.id, date: e.date, category: e.categoryName || 'General', description: e.description || e.remarks || '', payee: e.payeeName || e.paidTo || '',
  invoiceNo: e.invoiceNumber, amount: e.amount, classification: e.classification, status: e.status || 'Paid', remarks: e.remarks,
  attachmentName: e.attachmentName || e.supportingDocName, groupId: e.groupId, schemeId: e.schemeId, loanId: e.loanId,
  parentPropertyId: e.parentPropertyId, childPropertyId: e.childPropertyId, agreementId: e.agreementId, tenantProfileId: e.tenantProfileId,
  fundOwner: e.fundOwner, payments: paymentsOf(e), history: e.history || [], createdBy: e.createdBy || e.enteredBy, createdAt: e.createdAt || e.postedAt,
  updatedBy: e.updatedBy, updatedAt: e.updatedAt,
});

/** Writes a department view back onto the shared record, keeping fields the department screen does not know about. */
export const fromFinExpense = (x: FinExpense, department: ExpenseRecord['department'], base?: ExpenseRecord): ExpenseRecord => {
  const last = x.payments[x.payments.length - 1];
  return {
    ...base, id: x.id, department, categoryId: base?.categoryName === x.category ? base.categoryId : categoryIdFor(x.category), categoryName: x.category,
    amount: x.amount, date: x.date, description: x.description, remarks: x.remarks, payeeName: x.payee, paidTo: base?.paidTo ?? x.payee,
    invoiceNumber: x.invoiceNo, classification: x.classification, status: x.status, payments: x.payments, history: x.history,
    paymentMode: last?.mode || base?.paymentMode || 'cash', bankAccountId: last?.accountId ?? base?.bankAccountId, transactionRef: last?.reference ?? base?.transactionRef,
    isRecurring: base?.isRecurring ?? false, attachmentName: x.attachmentName, groupId: x.groupId, schemeId: x.schemeId, loanId: x.loanId,
    parentPropertyId: x.parentPropertyId, childPropertyId: x.childPropertyId, agreementId: x.agreementId, tenantProfileId: x.tenantProfileId,
    fundOwner: x.fundOwner, createdBy: x.createdBy, createdAt: x.createdAt, updatedBy: x.updatedBy, updatedAt: x.updatedAt,
    enteredBy: base?.enteredBy || x.createdBy, postedAt: base?.postedAt || x.createdAt,
  };
};

export const CHIT_EXPENSE_CATEGORIES = [
  'Office Expenses', 'Employee Expenses', 'Collection Expenses', 'Auction Administration', 'Travel Expenses',
  'Legal Expenses', 'Bank Charges', 'Maintenance Expenses', 'Administrative Expenses', 'Other Expenses',
];

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Office Expenses', 'Employee Expenses', 'Legal Expenses', 'Loan Recovery Expenses', 'Travel Expenses',
  'Administrative Expenses', 'Maintenance', 'Bank Charges', 'Other Operating Expenses',
];

export interface PaymentInput { amount: number; date: string; mode: PaymentMode; accountId?: string; reference?: string }

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

interface FinState { checks: BalanceCheck[]; expenses: FinExpense[]; categories: string[] }
const load = (key: string, categories: string[]): FinState => {
  try { const raw = localStorage.getItem(key); if (raw) return JSON.parse(raw); } catch { /* fall through */ }
  return { checks: [], expenses: [], categories };
};

export const PERSONAL_EXPENSE_CATEGORIES = [
  'Office Expenses', 'Employee Expenses', 'Administrative Expenses', 'Loan Recovery Expenses', 'Travel Expenses',
  'Operational Expenses', 'Legal Expenses', 'Bank Charges', 'Other Expenses',
];

type Res<T = string> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T,>(value: T): Res<T> => ({ ok: true, value });
const fail = (error: string): Res<never> => ({ ok: false, error });
const suffix = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

export interface FinVoucher {
  book: 'cash' | 'bank';
  bankAccountId?: string;
  category: FinCategory;
  direction: 'receipt' | 'payment';
  date: string;
  party: string;
  purpose: string;
  amount: number;
  classification: TransactionClassification;
  loanId?: string;
  counterAccountId?: string;
  reference?: string;
  remarks?: string;
  attachmentName?: string;
  /** Personal Finance: who owns the money. */
  fundOwner?: string;
  chit?: ChitRef;
  rental?: RentalRef;
}

export interface FundRequest {
  kind: 'pull' | 'push';
  amount: number;
  /** 'cash' or a Central bank account id. */
  centralTarget: string;
  /** 'cash' or a department bank account id. */
  financeTarget: string;
  date: string;
  purpose: string;
  classification: TransactionClassification;
  reference?: string;
  remarks?: string;
  /** Personal Finance: fund owner and why the money crosses between Central and personal-owned books. */
  fundOwner?: string;
  ownershipBasis?: string;
  /** Chit Funds: related group, where applicable. */
  groupId?: string;
  /** Rental: related property, where applicable. */
  propertyId?: string;
}

interface FinStore extends FinState {
  dept: DeptConfig;
  entries: DeptBookEntry[];
  accounts: BankAccount[];
  updateEntry: (id: string, patch: Partial<Pick<DeptBookEntry, 'partyName' | 'purpose' | 'reference' | 'remarks'>>, reason: string) => { ok: boolean; message?: string; id?: string };
  reverseEntry: (id: string, reason: string) => { ok: boolean; message?: string; id?: string };
  can: (p: FinPermission) => boolean;
  ledgerBalance: (target: string) => number;
  latestCheck: (target: string) => BalanceCheck | undefined;
  entryReconciled: (e: DeptBookEntry) => boolean;
  transfers: FundTransfer[];
  postVoucher: (v: FinVoucher) => Res<string[]>;
  addAccount: (a: { bankName: string; accountName: string; accountNumber: string; ifsc: string; accountType: BankAccount['accountType']; ownership: string; openingBalance: number; openingBalanceDate: string; status: BankAccount['status']; remarks?: string }) => Res<BankAccount>;
  recordCheck: (c: Omit<BalanceCheck, 'id' | 'ledger' | 'difference' | 'status' | 'by' | 'at'> & { status?: CheckStatus }) => Res<BalanceCheck>;
  requestFunds: (r: FundRequest, submit: boolean) => Res<FundTransfer>;
  addCategory: (name: string) => Res;
  createExpense: (x: Omit<FinExpense, 'id' | 'status' | 'payments' | 'history' | 'createdBy' | 'createdAt'>, action: 'draft' | 'submit' | 'pay_now', pay?: PaymentInput) => Res<FinExpense>;
  updateExpense: (id: string, patch: Partial<Pick<FinExpense, 'date' | 'category' | 'description' | 'payee' | 'invoiceNo' | 'amount' | 'classification' | 'remarks' | 'groupId' | 'schemeId' | 'loanId' | 'parentPropertyId' | 'childPropertyId' | 'agreementId' | 'tenantProfileId' | 'fundOwner'>>) => Res;
  moveExpense: (id: string, to: 'Submitted' | 'Approved' | 'Pending Payment' | 'Rejected' | 'Cancelled', note?: string) => Res;
  payExpense: (id: string, p: PaymentInput) => Res<string>;
}

const Ctx = createContext<FinStore | null>(null);
export const useFinanceBooks = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useFinanceBooks must be used inside <DeptBooksProvider>');
  return c;
};

export const FinanceBooksProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => <DeptBooksProvider dept="finance">{children}</DeptBooksProvider>;

export const DeptBooksProvider: React.FC<{ dept: DeptId; children: React.ReactNode }> = ({ dept: deptId, children }) => {
  const erp = useERP();
  const { logAudit, userName, userRole, postDeptEntry, addDeptAccount } = erp;
  const cfg = DEPTS[deptId];
  const personal = deptId === 'personal';
  const financeEntries = { finance: erp.financeEntries, personal: erp.personalEntries, chit: erp.chitEntries, rental: erp.rentalEntries }[deptId];
  const financeAccounts = { finance: erp.financeAccounts, personal: erp.personalAccounts, chit: erp.chitAccounts, rental: erp.rentalAccounts }[deptId];
  const postFinanceEntry = (e: Parameters<typeof postDeptEntry>[1]) => postDeptEntry(deptId, e);
  const { transfers, createTransfer } = useTreasury();
  const [state, setState] = useState<FinState>(() => load(cfg.storageKey, personal ? PERSONAL_EXPENSE_CATEGORIES : deptId === 'chit' ? CHIT_EXPENSE_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES));
  useEffect(() => { localStorage.setItem(cfg.storageKey, JSON.stringify(state)); }, [state, cfg.storageKey]);

  const can = (p: FinPermission) => PERMS[p].includes(userRole);
  const ledgerBalance = (target: string) =>
    r2(net(financeEntries.filter(e => (target === 'cash' ? e.book === 'cash' : e.book === 'bank' && e.bankAccountId === target))));
  const latestCheck = (target: string) =>
    [...state.checks].filter(c => c.target === target).sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at))[0];
  const entryReconciled = (e: DeptBookEntry) => {
    const target = e.book === 'cash' ? 'cash' : e.bankAccountId || '';
    const last = state.checks.filter(c => c.target === target && c.status === 'Reconciled').sort((a, b) => b.date.localeCompare(a.date))[0];
    return Boolean(last && e.date <= last.date);
  };
  const accName = (id: string) => (id === 'cash' ? cfg.cashLabel : financeAccounts.find(a => a.id === id)?.bankName || id);
  const audit = (action: string, entity: string, id: string, details: string, before?: string, after?: string) =>
    logAudit(cfg.module, `${cfg.auditPrefix}_${action}`, entity, id, details, before, after);

  const postVoucher: FinStore['postVoucher'] = v => {
    if (!can(v.book === 'cash' ? 'addCash' : 'addBank')) return fail('You do not have permission to add entries.');
    if (!(v.amount > 0)) return fail('Enter an amount greater than zero.');
    if (Math.abs(v.amount * 100 - Math.round(v.amount * 100)) > 1e-6) return fail('Use at most two decimals.');
    if (!v.date) return fail('Select the transaction date.');
    if (v.date > todayISO()) return fail('The transaction date cannot be in the future.');
    if (v.book === 'bank' && !v.bankAccountId) return fail('Select the bank account.');
    if (v.category.party === 'free' && !v.party.trim()) return fail('Enter who the money was received from / paid to.');
    if (v.category.party === 'loan' && !v.loanId) return fail('Select the related loan.');
    if (v.category.party === 'member' && (!v.chit?.groupId || !v.chit?.allocationId)) return fail('Select the chit group and member.');
    if (v.category.party === 'tenant' && !v.rental?.agreementId) return fail('Select the property and the rental agreement / tenant.');
    if (!v.purpose.trim()) return fail('Enter the source / purpose.');
    if (v.category.party === 'bank' && !v.counterAccountId) return fail('Select the bank account for the other side.');
    if (cfg.ownership && !v.fundOwner?.trim()) return fail('Enter the fund owner.');
    if (v.category.label === 'Bank-to-Bank Transfer' && v.counterAccountId === v.bankAccountId) return fail('Choose a different destination account.');
    if (v.category.label === 'Opening Balance' && financeEntries.some(e => isOpeningEntry(e) && (v.book === 'cash' ? e.book === 'cash' : e.bankAccountId === v.bankAccountId))) {
      return fail('An opening balance already exists for this book. Use an adjustment instead.');
    }
    const ref = v.reference?.trim();
    if (ref && financeEntries.some(e => e.origin === 'manual' && !isCancelled(e) && e.reference?.toLowerCase() === ref.toLowerCase() && e.category === v.category.label)) {
      return fail(`Reference "${ref}" is already recorded for ${v.category.label}. Duplicate entries are not allowed.`);
    }
    const link = v.category.contra ? `FTR-${suffix()}` : undefined;
    const key = `MAN:${suffix()}`;
    const base = {
      amount: r2(v.amount), date: v.date, classification: v.classification, category: v.category.label, purpose: v.purpose.trim(),
      loanId: v.loanId, reference: ref, remarks: v.remarks?.trim(), attachmentName: v.attachmentName, transferId: link, origin: 'manual' as const,
      fundOwner: v.fundOwner?.trim() || undefined, chit: v.chit, rental: v.rental,
    };
    const party = v.category.party === 'free' || v.category.party === 'member' || v.category.party === 'tenant' ? v.party.trim() : v.category.party === 'loan' ? v.party.trim() || `Borrower · ${v.loanId}` : v.category.party === 'self' ? cfg.selfParty : '';
    const flip = (d: 'receipt' | 'payment') => (d === 'receipt' ? 'payment' : 'receipt');
    const ids: (string | null)[] = [];
    if (v.book === 'cash') {
      ids.push(postFinanceEntry({ ...base, book: 'cash', direction: v.direction, party: party || accName(v.counterAccountId || ''), sourceKey: `${key}:1` }));
      if (link) ids.push(postFinanceEntry({ ...base, book: 'bank', bankAccountId: v.counterAccountId, direction: flip(v.direction), party: cfg.cashLabel, sourceKey: `${key}:2` }));
    } else {
      ids.push(postFinanceEntry({ ...base, book: 'bank', bankAccountId: v.bankAccountId, direction: v.direction, party: party || (v.category.party === 'cash' ? cfg.cashLabel : accName(v.counterAccountId || '')), sourceKey: `${key}:1` }));
      if (link && v.category.party === 'cash') ids.push(postFinanceEntry({ ...base, book: 'cash', direction: flip(v.direction), party: accName(v.bankAccountId!), sourceKey: `${key}:2` }));
      if (link && v.category.party === 'bank') ids.push(postFinanceEntry({ ...base, book: 'bank', bankAccountId: v.counterAccountId, direction: 'receipt', party: accName(v.bankAccountId!), sourceKey: `${key}:2` }));
    }
    return ok(ids.filter(Boolean) as string[]);
  };

  const addAccount: FinStore['addAccount'] = a => {
    if (!can('manageBankAccounts')) return fail(`Only an Administrator can add ${cfg.module} bank accounts.`);
    if (cfg.ownership && (!a.ownership.trim() || /^company$/i.test(a.ownership.trim()))) return fail('Name the person who owns this account. Personal Finance accounts hold personal funds, not company funds.');
    // Company accounts belong to Central Treasury or Finance; they are not personal-fund accounts.
    if (cfg.ownership && [...erp.bankAccounts, ...erp.financeAccounts].some(b => b.accountNumber === a.accountNumber.replace(/\s/g, ''))) {
      return fail('This account is registered as a company account. Company accounts cannot be used as personal-fund accounts.');
    }
    if (!a.bankName.trim() || !a.accountName.trim()) return fail('Enter the bank name and account name.');
    if (!/^\d{6,18}$/.test(a.accountNumber.replace(/\s/g, ''))) return fail('Account number must be 6–18 digits.');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(a.ifsc.trim().toUpperCase())) return fail('Enter a valid 11-character IFSC (e.g. HDFC0001234).');
    if (financeAccounts.some(b => b.accountNumber === a.accountNumber.replace(/\s/g, ''))) return fail('This account number is already registered.');
    if (!(a.openingBalance >= 0)) return fail('Opening balance must be zero or more.');
    if (!a.openingBalanceDate) return fail('Enter the opening balance date.');
    const acc = addDeptAccount(deptId, { ...a, bankName: a.bankName.trim(), accountName: a.accountName.trim(), accountNumber: a.accountNumber.replace(/\s/g, ''), ifsc: a.ifsc.trim().toUpperCase() });
    if (a.openingBalance > 0) {
      postFinanceEntry({
        book: 'bank', account: acc, bankAccountId: acc.id, direction: 'receipt', amount: a.openingBalance, date: a.openingBalanceDate, classification: 'accounted',
        category: 'Opening Balance', party: 'Opening Balance', purpose: 'Opening balance on registration', sourceKey: `OPEN:${acc.id}`, origin: 'manual', fundOwner: a.ownership.trim() || undefined,
      });
    }
    return ok(acc);
  };

  const recordCheck: FinStore['recordCheck'] = c => {
    if (!can('reconcile') && c.kind === 'reconciliation') return fail('Only an Administrator can reconcile balances.');
    if (!Number.isFinite(c.actual) || c.actual < 0) return fail('Enter the actual balance (0 or more).');
    if (!c.date) return fail('Enter the balance date.');
    if (c.date > todayISO()) return fail('The balance date cannot be in the future.');
    const ledger = ledgerBalance(c.target);
    const difference = r2(c.actual - ledger);
    const status: CheckStatus = c.status || (Math.abs(difference) < 0.005 ? 'Reconciled' : 'Difference Found');
    if (status === 'Reconciled' && Math.abs(difference) >= 0.005) return fail('A balance with a difference cannot be marked Reconciled.');
    const check: BalanceCheck = { ...c, id: `${cfg.checkPrefix}${c.kind === 'reconciliation' ? 'RCN' : 'ABV'}-${suffix()}`, ledger, difference, status, by: userName, at: new Date().toISOString() };
    setState(s => ({ ...s, checks: [check, ...s.checks] }));
    audit(c.kind === 'reconciliation' ? 'RECONCILIATION' : 'ACTUAL_BALANCE', 'Reconciliation', `${check.id} · ${accName(c.target)}`,
      `${status} · ledger ₹${ledger.toLocaleString('en-IN')} vs actual ₹${c.actual.toLocaleString('en-IN')} (difference ₹${difference.toLocaleString('en-IN')})${c.remarks ? ` — ${c.remarks}` : ''}`,
      String(latestCheck(c.target)?.actual ?? ''), String(c.actual));
    return ok(check);
  };

  // Pull = Central sends to the department (outgoing for Central); push = the department returns to Central (incoming for Central).
  const requestFunds: FinStore['requestFunds'] = (r, submit) => {
    if (!can(r.kind === 'pull' ? 'requestFunds' : 'returnFunds')) return fail('You do not have permission for fund transfers.');
    if (cfg.ownership && (!r.fundOwner?.trim() || !r.ownershipBasis)) return fail('Name the fund owner and the ownership basis for this movement.');
    if (r.kind === 'push' && r.amount > ledgerBalance(r.financeTarget)) return fail(`Only ${ledgerBalance(r.financeTarget).toLocaleString('en-IN')} is available in ${accName(r.financeTarget)}.`);
    const res = createTransfer({
      direction: r.kind === 'pull' ? 'outgoing' : 'incoming', module: cfg.module, moduleBook: r.financeTarget === 'cash' ? 'Cashbook' : 'Bankbook',
      moduleTarget: r.financeTarget, origin: 'module', method: r.centralTarget === 'cash' ? 'cash' : 'bank', centralTarget: r.centralTarget,
      classification: r.classification, requested: r.amount, date: r.date, purpose: r.purpose,
      fundOwner: r.fundOwner?.trim() || undefined, ownershipBasis: r.ownershipBasis || undefined,
      remarks: [r.groupId && `Group ${r.groupId}`, r.propertyId && `Property ${r.propertyId}`, r.reference && `Ref: ${r.reference}`, r.remarks].filter(Boolean).join(' · ') || undefined,
    }, submit);
    if (!res.ok) return res;
    audit(r.kind === 'pull' ? 'FUNDS_REQUESTED' : 'FUNDS_RETURN_REQUESTED', 'Fund Transfer', res.value.id, `${r.kind === 'pull' ? 'Requested from' : 'Returning to'} Central ₹${r.amount.toLocaleString('en-IN')} · ${accName(r.financeTarget)}${r.fundOwner ? ` · owner ${r.fundOwner} · ${r.ownershipBasis}` : ''}`);
    return res;
  };

  // Expenses and categories live in the shared Master Expense record; this department sees its own slice.
  const expenses = erp.expenses.filter(e => deptOfExpense(e) === deptId).map(toFinExpense);
  const categories = categoriesFor(erp.expenseCategories, deptId).map(c => c.name);

  const addCategory: FinStore['addCategory'] = name => {
    if (!can('approveExpense')) return fail('Only an Administrator can add expense categories.');
    const n = name.trim();
    if (!n) return fail('Enter a category name.');
    if (categories.some(c => c.toLowerCase() === n.toLowerCase())) return fail('That category already exists.');
    erp.createExpenseCategory(n, deptId);
    audit('EXPENSE_CATEGORY_ADDED', 'Expense', n, `Added category ${n}`);
    return ok(n);
  };

  const ev = (action: string, note?: string) => ({ at: new Date().toISOString(), by: userName, action, note });

  const postPayment = (x: FinExpense, p: PaymentInput, payId: string) =>
    postFinanceEntry({
      book: p.mode === 'cash' ? 'cash' : 'bank', bankAccountId: p.mode === 'cash' ? undefined : p.accountId, direction: 'payment', amount: r2(p.amount),
      date: p.date, classification: x.classification, category: 'Expense Payment', party: x.payee, purpose: `${x.category}: ${x.description}`,
      expenseId: x.id, loanId: x.loanId, reference: p.reference?.trim(), sourceKey: `EXP:${x.id}:${payId}`, origin: 'expense', fundOwner: x.fundOwner,
      chit: x.groupId ? { groupId: x.groupId, schemeId: x.schemeId } : undefined,
      rental: x.parentPropertyId ? { parentPropertyId: x.parentPropertyId, childPropertyId: x.childPropertyId, agreementId: x.agreementId, tenantProfileId: x.tenantProfileId, expenseId: x.id } : undefined,
    });

  const validatePayment = (p: PaymentInput, remaining: number) => {
    if (!(p.amount > 0)) return 'Enter the amount paid.';
    if (p.amount - remaining > 0.004) return `Only ₹${remaining.toLocaleString('en-IN')} remains payable.`;
    if (!p.date) return 'Enter the payment date.';
    if (p.date > todayISO()) return 'The payment date cannot be in the future.';
    if (p.mode !== 'cash' && !p.accountId) return `Select the ${cfg.module} bank account.`;
    return null;
  };

  const createExpense: FinStore['createExpense'] = (x, action, pay) => {
    if (!can('createExpense')) return fail('You do not have permission to create expenses.');
    if (!x.description.trim() || !x.payee.trim()) return fail('Enter the description and vendor / payee.');
    if (!(x.amount > 0)) return fail('Enter the expense amount.');
    if (!x.date) return fail('Enter the expense date.');
    if (action === 'pay_now' && !can('approveExpense')) return fail('Only an Administrator can record and pay an expense in one step.');
    if (deptId === 'rental' && !x.parentPropertyId) return fail('Select the property the expense belongs to.');
    if (cfg.ownership && !(x.fundOwner || cfg.defaultOwner)) return fail('Enter the fund owner.');
    const year = new Date().getFullYear();
    const prefix = `${cfg.expensePrefix}-${year}-`;
    const seq = Math.max(0, ...erp.expenses.filter(e => e.id.startsWith(prefix)).map(e => Number(e.id.slice(prefix.length)) || 0)) + 1;
    const id = `${prefix}${String(seq).padStart(4, '0')}`;
    let rec: FinExpense = {
      ...x, fundOwner: cfg.ownership ? x.fundOwner || cfg.defaultOwner : x.fundOwner, amount: r2(x.amount), id, status: action === 'draft' ? 'Draft' : action === 'submit' ? 'Submitted' : 'Approved', payments: [],
      history: [ev(action === 'draft' ? 'Saved as draft' : action === 'submit' ? 'Submitted' : 'Recorded and approved')], createdBy: userName, createdAt: new Date().toISOString(),
    };
    if (action === 'pay_now') {
      const err = validatePayment(pay!, rec.amount);
      if (err) return fail(err);
      const payId = `EP-${suffix()}`;
      const entryId = postPayment(rec, pay!, payId);
      if (!entryId) return fail('This payment was already posted.');
      const payment: ExpensePayment = { id: payId, ...pay!, amount: r2(pay!.amount), entryId, by: userName };
      const paid = payment.amount;
      rec = { ...rec, payments: [payment], status: paid >= rec.amount - 0.004 ? 'Paid' : 'Partially Paid', history: [...rec.history, ev(`Paid ${paid.toLocaleString('en-IN')}`, `entry ${entryId}`)] };
    }
    erp.addDeptExpense(fromFinExpense(rec, deptId));
    audit('EXPENSE_CREATED', 'Expense', id, `${x.category} · ${x.payee} · ₹${x.amount.toLocaleString('en-IN')} · ${rec.status}`);
    return ok(rec);
  };

  const find = (id: string) => expenses.find(e => e.id === id);
  const patch = (id: string, fn: (x: FinExpense) => FinExpense) => erp.patchExpense(id, e => fromFinExpense(fn(toFinExpense(e)), deptId, e));

  const updateExpense: FinStore['updateExpense'] = (id, p) => {
    const x = find(id);
    if (!x || !['Draft', 'Submitted'].includes(x.status)) return fail('Only draft or submitted expenses can be edited.');
    if (p.amount !== undefined && !(p.amount > 0)) return fail('Enter the expense amount.');
    const before = Object.fromEntries(Object.keys(p).map(k => [k, (x as unknown as Record<string, unknown>)[k] ?? '']));
    patch(id, e => ({ ...e, ...p, updatedBy: userName, updatedAt: new Date().toISOString(), history: [...e.history, ev('Edited')] }));
    audit('EXPENSE_UPDATED', 'Expense', id, 'Expense details edited', JSON.stringify(before), JSON.stringify(p));
    return ok(id);
  };

  const MOVES: Record<string, ExpenseStatus[]> = {
    Submitted: ['Draft'], Approved: ['Submitted'], 'Pending Payment': ['Approved'], Rejected: ['Submitted'],
    Cancelled: ['Draft', 'Submitted', 'Approved', 'Pending Payment'],
  };
  const moveExpense: FinStore['moveExpense'] = (id, to, note) => {
    const x = find(id);
    if (!x) return fail('Expense not found.');
    if (!MOVES[to].includes(x.status)) return fail(`An expense cannot move from ${x.status} to ${to}.`);
    if ((to === 'Approved' || to === 'Rejected') && !can('approveExpense')) return fail('Approval requires the Administrator role.');
    if ((to === 'Rejected' || to === 'Cancelled') && !note?.trim()) return fail('Give a reason.');
    if (to === 'Cancelled' && x.payments.length) return fail('This expense has payments recorded and cannot be cancelled.');
    patch(id, e => ({ ...e, status: to, history: [...e.history, ev(to, note?.trim())] }));
    audit(`EXPENSE_${to.toUpperCase().replace(/ /g, '_')}`, 'Expense', id, `${x.status} → ${to}${note ? ` — ${note.trim()}` : ''}`, x.status, to);
    return ok(id);
  };

  const payExpense: FinStore['payExpense'] = (id, p) => {
    const x = find(id);
    if (!x || !['Approved', 'Pending Payment', 'Partially Paid'].includes(x.status)) return fail('Only an approved expense can be paid.');
    const remaining = r2(x.amount - expensePaid(x));
    const err = validatePayment(p, remaining);
    if (err) return fail(err);
    if (p.reference?.trim() && x.payments.some(q => q.reference?.toLowerCase() === p.reference!.trim().toLowerCase())) return fail('This reference is already recorded for this expense.');
    const payId = `EP-${suffix()}`;
    const entryId = postPayment(x, p, payId);
    if (!entryId) return fail('This payment was already posted.');
    const payment: ExpensePayment = { id: payId, ...p, amount: r2(p.amount), entryId, by: userName };
    const paid = r2(expensePaid(x) + payment.amount);
    const status: ExpenseStatus = paid >= x.amount - 0.004 ? 'Paid' : 'Partially Paid';
    patch(id, e => ({ ...e, payments: [...e.payments, payment], status, history: [...e.history, ev(`Paid ${payment.amount.toLocaleString('en-IN')}`, `entry ${entryId}`)] }));
    audit('EXPENSE_PAID', 'Expense', id, `₹${payment.amount.toLocaleString('en-IN')} via ${p.mode === 'cash' ? cfg.cashLabel : accName(p.accountId || '')} · entry ${entryId} · ${status}`);
    return ok(entryId);
  };

  const value: FinStore = {
    ...state, expenses, categories, dept: cfg, entries: financeEntries, accounts: financeAccounts,
    updateEntry: (id, p, reason) => erp.updateDeptEntry(deptId, id, p, reason),
    reverseEntry: (id, reason) => erp.reverseDeptEntry(deptId, id, reason),
    can, ledgerBalance, latestCheck, entryReconciled,
    transfers: transfers.filter(t => t.module === cfg.module),
    postVoucher, addAccount, recordCheck, requestFunds, addCategory, createExpense, updateExpense, moveExpense, payExpense,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

/** How a Central transfer reads from the department's side. */
export const financeTransferLabel = (t: FundTransfer): string => {
  const pull = t.direction === 'outgoing';
  const map: Partial<Record<TransferStatus, string>> = {
    Requested: 'Submitted',
    'Partially Completed': pull ? 'Partially Received' : 'Partially Transferred',
  };
  return map[t.status] || t.status;
};

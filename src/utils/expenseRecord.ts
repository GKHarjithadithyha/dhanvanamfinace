import { ExpenseCategory, ExpenseDept, ExpensePaymentRec, ExpenseRecord } from '../types';
import { DEPT_EXPENSE_CATEGORIES } from '../pages/finance/books/deptConfig';

/**
 * The shared Master Expense record. Every expense — whichever screen created it — is one ExpenseRecord with one
 * payment history. Department screens read and write it through these helpers; nothing is copied between stores.
 */

export const DEPT_LABEL: Record<ExpenseDept | 'central', string> = {
  finance: 'Finance', personal: 'Personal Finance', chit: 'Chit Funds', rental: 'Rental', central: 'Central (earlier)',
};
export const deptOfExpense = (e: ExpenseRecord): ExpenseDept | 'central' => e.department || (e.parentPropertyId ? 'rental' : 'central');

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Earlier records were recorded and paid in one step, so they carry one implicit full payment. */
export const paymentsOf = (e: ExpenseRecord): ExpensePaymentRec[] =>
  e.payments ?? (e.status ? [] : [{ id: `${e.id}-P1`, date: e.date, amount: e.amount, mode: e.paymentMode, accountId: e.bankAccountId, reference: e.transactionRef, entryId: '', by: e.enteredBy }]);
export const statusOf = (e: ExpenseRecord) => e.status || 'Paid';
export const paidOf = (e: ExpenseRecord) => round2(paymentsOf(e).reduce((s, p) => s + p.amount, 0));
/** Drafts, rejected and cancelled expenses are not payable and are left out of totals. */
export const isLive = (e: ExpenseRecord) => !['Draft', 'Rejected', 'Cancelled'].includes(statusOf(e));
export const methodOf = (e: ExpenseRecord) => {
  const modes = new Set(paymentsOf(e).map(p => (p.mode === 'cash' ? 'Cash' : 'Bank')));
  return modes.size === 0 ? '—' : modes.size > 1 ? 'Multiple' : [...modes][0];
};

export const categoryIdFor = (name: string) => `EXP-CAT-${name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

/** Department expense as saved before the shared record existed (Finance / Personal Finance / Chit books). */
interface LegacyDeptExpense {
  id: string; date: string; category: string; description: string; payee: string; invoiceNo?: string; amount: number;
  classification: ExpenseRecord['classification']; status: ExpenseRecord['status']; remarks?: string; attachmentName?: string; groupId?: string;
  payments: ExpensePaymentRec[]; history: NonNullable<ExpenseRecord['history']>; createdBy: string; createdAt: string; updatedBy?: string; updatedAt?: string;
}

export const fromLegacy = (x: LegacyDeptExpense, department: ExpenseDept): ExpenseRecord => {
  const last = x.payments[x.payments.length - 1];
  return {
    id: x.id, department, categoryId: categoryIdFor(x.category), categoryName: x.category, amount: x.amount, date: x.date,
    paymentMode: last?.mode || 'cash', bankAccountId: last?.accountId, remarks: x.remarks, description: x.description, payeeName: x.payee,
    invoiceNumber: x.invoiceNo, isRecurring: false, classification: x.classification, groupId: x.groupId, status: x.status, payments: x.payments,
    history: x.history, attachmentName: x.attachmentName, createdBy: x.createdBy, createdAt: x.createdAt, updatedBy: x.updatedBy, updatedAt: x.updatedAt,
    enteredBy: x.createdBy, postedAt: x.createdAt,
  };
};

const DEPT_BOOK_KEYS: [ExpenseDept, string][] = [['finance', 'pbms_finance_books_v1'], ['personal', 'pbms_personal_books_v1'], ['chit', 'pbms_chit_books_v1']];
const readBook = (key: string): { expenses?: LegacyDeptExpense[]; categories?: string[] } => {
  try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; }
};

/**
 * One-time consolidation, run on load and safe to repeat: department expenses saved in the department books join
 * the shared record (matched by Expense ID, so nothing is added twice), and earlier Rental expenses get their
 * department. Source data is left untouched.
 */
export const consolidateExpenses = (saved: ExpenseRecord[]): ExpenseRecord[] => {
  const ids = new Set(saved.map(e => e.id));
  const moved = DEPT_BOOK_KEYS.flatMap(([dept, key]) => (readBook(key).expenses || []).filter(x => !ids.has(x.id)).map(x => fromLegacy(x, dept)));
  return [...saved.map(e => (!e.department && e.parentPropertyId ? { ...e, department: 'rental' as const } : e)), ...moved];
};

/**
 * Category master with a department scope. A name used by two or more departments becomes one common category;
 * a name already in the master is reused, so no category is duplicated.
 */
export const consolidateCategories = (stored: ExpenseCategory[], rentalIds: Set<string>): ExpenseCategory[] => {
  // Earlier duplicates (same name added twice) collapse to the first entry; records keep their category name.
  const seen = new Set<string>();
  const saved = stored.filter(c => { const k = c.name.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const usedBy = new Map<string, Set<ExpenseDept>>();
  DEPT_BOOK_KEYS.forEach(([dept, key]) => {
    const names = readBook(key).categories || DEPT_EXPENSE_CATEGORIES[dept as 'finance' | 'personal' | 'chit'];
    names.forEach(n => { const k = n.trim(); if (k) usedBy.set(k, new Set([...(usedBy.get(k) || []), dept])); });
  });
  const usersOf = (name: string) => [...usedBy.entries()].find(([n]) => n.toLowerCase() === name.toLowerCase())?.[1];
  // A department-scoped name that another department also uses becomes common rather than being duplicated.
  const scoped = saved.map(c => {
    const scope = c.scope || (rentalIds.has(c.id) ? 'rental' : 'common');
    const users = usersOf(c.name);
    return { ...c, scope: scope !== 'common' && users && [...users].some(d => d !== scope) ? 'common' : scope } as ExpenseCategory;
  });
  const known = new Set(scoped.map(c => c.name.toLowerCase()));
  const added: ExpenseCategory[] = [...usedBy.entries()]
    .filter(([name]) => !known.has(name.toLowerCase()))
    .map(([name, depts]) => ({ id: categoryIdFor(name), name, isSystemDefault: true, createdAt: '2026-11-26', scope: depts.size > 1 ? 'common' : [...depts][0], active: true }));
  return [...scoped, ...added];
};

/** Categories a department may choose from: active common ones plus its own. */
export const categoriesFor = (cats: ExpenseCategory[], dept: ExpenseDept) =>
  cats.filter(c => c.active !== false && (!c.scope || c.scope === 'common' || c.scope === dept));

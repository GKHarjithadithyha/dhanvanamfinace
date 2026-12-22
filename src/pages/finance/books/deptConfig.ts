/**
 * Departments that keep their own Cashbook / Bankbook / Expenses. Finance holds company funds;
 * Personal Finance holds personal funds, so its entries and Central transfers always carry a fund owner.
 */
export type DeptId = 'finance' | 'personal' | 'chit' | 'rental';

export interface DeptConfig {
  id: DeptId;
  module: 'Finance' | 'Personal Finance' | 'Chit Funds' | 'Rental';
  /** Sidebar tab id, used for breadcrumbs and navigation. */
  tabId: 'finance' | 'personal_finance' | 'chit' | 'rental';
  cashLabel: string;
  bankLabel: string;
  /** Party name used for the department's own entries (opening balances, adjustments). */
  selfParty: string;
  cashPrefix: string;
  bankPrefix: string;
  accountPrefix: string;
  expensePrefix: string;
  checkPrefix: string;
  auditPrefix: string;
  storageKey: string;
  /** Personal funds: ownership is tracked separately from the accounting classification. */
  ownership: boolean;
  defaultOwner?: string;
}

export const DEPTS: Record<DeptId, DeptConfig> = {
  finance: {
    id: 'finance', module: 'Finance', tabId: 'finance', cashLabel: 'Finance Cashbook', bankLabel: 'Finance Bankbook', selfParty: 'Finance Department',
    cashPrefix: 'FCB', bankPrefix: 'FBB', accountPrefix: 'FBA', expensePrefix: 'FEX', checkPrefix: 'F', auditPrefix: 'FINANCE',
    storageKey: 'pbms_finance_books_v1', ownership: false,
  },
  personal: {
    id: 'personal', module: 'Personal Finance', tabId: 'personal_finance', cashLabel: 'Personal Finance Cashbook', bankLabel: 'Personal Finance Bankbook', selfParty: 'Personal Finance',
    cashPrefix: 'PCB', bankPrefix: 'PBB', accountPrefix: 'PBA', expensePrefix: 'PEX', checkPrefix: 'P', auditPrefix: 'PF',
    storageKey: 'pbms_personal_books_v1', ownership: true, defaultOwner: 'Proprietor (personal funds)',
  },
  chit: {
    id: 'chit', module: 'Chit Funds', tabId: 'chit', cashLabel: 'Chit Funds Cashbook', bankLabel: 'Chit Funds Bankbook', selfParty: 'Chit Funds Department',
    cashPrefix: 'CCB', bankPrefix: 'CBB', accountPrefix: 'CBA', expensePrefix: 'CEX', checkPrefix: 'C', auditPrefix: 'CHIT',
    storageKey: 'pbms_chit_books_v1', ownership: false,
  },
  // Rental keeps its existing Expense Management; its payments post here, so the books have no expense register.
  rental: {
    id: 'rental', module: 'Rental', tabId: 'rental', cashLabel: 'Rental Cashbook', bankLabel: 'Rental Bankbook', selfParty: 'Rental Department',
    cashPrefix: 'RCB', bankPrefix: 'RBB', accountPrefix: 'RBA', expensePrefix: 'REX', checkPrefix: 'R', auditPrefix: 'RENTAL',
    storageKey: 'pbms_rental_books_v1', ownership: false,
  },
};

/** Default expense categories each department started with (merged into the shared category master by name). */
export const DEPT_EXPENSE_CATEGORIES: Record<'finance' | 'personal' | 'chit', string[]> = {
  finance: ['Office Expenses', 'Employee Expenses', 'Legal Expenses', 'Loan Recovery Expenses', 'Travel Expenses', 'Administrative Expenses', 'Maintenance', 'Bank Charges', 'Other Operating Expenses'],
  personal: ['Office Expenses', 'Employee Expenses', 'Administrative Expenses', 'Loan Recovery Expenses', 'Travel Expenses', 'Operational Expenses', 'Legal Expenses', 'Bank Charges', 'Other Expenses'],
  chit: ['Office Expenses', 'Employee Expenses', 'Collection Expenses', 'Auction Administration', 'Travel Expenses', 'Legal Expenses', 'Bank Charges', 'Maintenance Expenses', 'Administrative Expenses', 'Other Expenses'],
};

export const deptOfModule = (m: string): DeptId | undefined =>
  m === 'Finance' ? 'finance' : m === 'Personal Finance' ? 'personal' : m === 'Chit Funds' ? 'chit' : m === 'Rental' ? 'rental' : undefined;

/**
 * Why money crosses between Central Treasury and personal-owned books. A Personal Finance transfer must name one,
 * so a transfer from Central is never read as company funds becoming personal (or the reverse) by default.
 */
export const OWNERSHIP_BASES: Record<'pull' | 'push', string[]> = {
  pull: [
    "Owner's personal funds held by Central Treasury",
    'Company funds advanced to Personal Finance (repayable to company)',
    'Owner capital routed through Central Treasury',
  ],
  push: [
    "Return of owner's personal funds held by Central",
    'Repayment of company advance',
    'Personal funds placed with Central Treasury (owner keeps ownership)',
  ],
};

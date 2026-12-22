import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react';
import {
  UserRole,
  Profile,
  BankAccount,
  Loan,
  LoanCollectionEntry,
  TopUpEntry,
  ChitScheme,
  ChitGroup,
  ChitMember,
  AuctionRecord,
  ParentProperty,
  ChildProperty,
  RentalAgreement,
  RentCollection,
  RentalDue,
  RentalSettlement,
  RentalSettlementPayment,
  SettlementRefundInput,
  TenantAllocationInput,
  AgreementRenewalInput,
  RentalPaymentInput,
  OccupancyExitInput,
  ActionResult,
  ExpenseCategory,
  ExpenseRecord,
  InvestmentRecord,
  DeptBookEntry,
  InvestmentTxn,
  InvestmentFlow,
  InvestmentClassification,
  ReceivableItem,
  PayableItem,
  CashBookEntry,
  BankBookEntry,
  CentralLedgerEntry,
  DocumentItem,
  AuditLogEntry,
  NotificationItem,
  MasterDataConfig,
  PaymentMode,
  TransactionClassification,
} from '../types';

import {
  INITIAL_PROFILES,
  INITIAL_BANK_ACCOUNTS,
  INITIAL_PERSONAL_ACCOUNTS,
  INITIAL_FINANCE_ACCOUNTS,
  INITIAL_FINANCE_ENTRIES,
  INITIAL_CHIT_ACCOUNTS,
  INITIAL_CHIT_ENTRIES,
  INITIAL_RENTAL_ACCOUNTS,
  INITIAL_RENTAL_ENTRIES,
  INITIAL_LOANS,
  INITIAL_CHIT_SCHEMES,
  INITIAL_CHIT_GROUPS,
  INITIAL_CHIT_MEMBERS,
  INITIAL_PARENT_PROPERTIES,
  INITIAL_CHILD_PROPERTIES,
  INITIAL_AGREEMENTS,
  INITIAL_EXPENSE_CATEGORIES,
  INITIAL_EXPENSES,
  INITIAL_INVESTMENTS,
  INITIAL_RECEIVABLES,
  INITIAL_PAYABLES,
  INITIAL_CASH_BOOK,
  INITIAL_BANK_BOOK,
  INITIAL_CENTRAL_LEDGER,
  INITIAL_DOCUMENTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_NOTIFICATIONS,
  INITIAL_MASTER_DATA,
} from '../mock/initialData';
import {
  RENTAL_EXPENSE_CATEGORIES,
  buildMissingDues,
  allocatePayment,
  dueOutstanding,
  monthOf,
  occupancyKey,
  dueDateFor,
} from '../utils/rentalUtils';
import { categoryOf, txnTypeOf } from '../pages/investment/investCategories';
import { DEPTS, DeptId } from '../pages/finance/books/deptConfig';
import { consolidateCategories, consolidateExpenses } from '../utils/expenseRecord';
import { daysUntil, isCash, isExpectationRecord, isOpenExpectation, positionOf, remainingOf, settledAgainst, txnLabel } from '../pages/investment/investCalc';

/** One ledger line to record against an investment (see InvestmentTxn for the status model). */
export interface FinanceEntryInput {
  book: 'cash' | 'bank';
  bankAccountId?: string;
  /** A Finance bank account created in the same action. */
  account?: BankAccount;
  direction: 'receipt' | 'payment';
  amount: number;
  date: string;
  classification: TransactionClassification;
  category: string;
  party: string;
  purpose: string;
  loanId?: string;
  expenseId?: string;
  breakup?: DeptBookEntry['breakup'];
  reference?: string;
  remarks?: string;
  transferId?: string;
  attachmentName?: string;
  sourceKey: string;
  origin: DeptBookEntry['origin'];
  reversalOf?: string;
  /** Personal Finance: who owns the money (defaults to the account owner, then the department owner). */
  fundOwner?: string;
  chit?: DeptBookEntry['chit'];
  rental?: DeptBookEntry['rental'];
}

export interface TreasuryEntryInput {
  book: 'cash' | 'bank';
  bankAccountId?: string;
  direction: 'receipt' | 'payment';
  amount: number;
  date: string;
  classification: TransactionClassification;
  category: string;
  party: string;
  purpose: string;
  relatedModule?: string;
  reference?: string;
  remarks?: string;
  transferId?: string;
  attachmentName?: string;
  /** False for an opening balance already included in a new account's balance. */
  affectsAccountBalance?: boolean;
  /** A bank account created in the same action (not yet in state). */
  account?: BankAccount;
  /** Recorded when the money belongs to someone other than the company (Personal Finance transfers). */
  fundOwner?: string;
}

export interface InvestmentEntryInput {
  type: string;
  flow: InvestmentFlow;
  amount: number;
  label?: string;
  status: 'settled' | 'scheduled' | 'declared' | 'accrued';
  expectedDate?: string;
  settledDate?: string;
  installmentNo?: number;
  details?: Record<string, string | number>;
  mode?: PaymentMode;
  bankAccountId?: string;
  reference?: string;
  remarks?: string;
  against?: string;
}

/** Time-based suffix that stays unique when several postings happen in the same millisecond (e.g. cash + bank parts of one receipt). */
let idSequence = 0;
const uniqueSuffix = () => `${Date.now().toString().slice(-6)}${String(++idSequence % 1000).padStart(3, '0')}`;

interface CTETransactionPayload {
  amount: number;
  direction: 'receipt' | 'payment';
  mode: PaymentMode;
  bankAccountId?: string;
  classification: TransactionClassification;
  sourceModule: 'Finance' | 'Personal Finance' | 'Chit Fund' | 'Rental' | 'Expense' | 'Investment' | 'Receivables & Payables' | 'General';
  sourceRecordId: string;
  partyName: string;
  description: string;
  remarks?: string;
  /** Transaction date (YYYY-MM-DD); defaults to today. */
  date?: string;
}

interface ERPContextType {
  // Authentication & RBAC
  isAuthenticated: boolean;
  currentUser: { username: string; name: string; role: UserRole; email?: string } | null;
  login: (username: string, password: string) => boolean;
  logout: () => void;
  userRole: UserRole;
  userName: string;
  setUserRole: (role: UserRole) => void;
  toggleRole: () => void;
  isTelegramVerified: boolean;
  verifyTelegramOtp: (otp: string) => boolean;

  // Master Data
  masterData: MasterDataConfig;
  updateMasterData: (newData: Partial<MasterDataConfig>) => void;

  // Profiles
  profiles: Profile[];
  createProfile: (data: Omit<Profile, 'id' | 'createdAt'>) => Profile;
  updateProfile: (id: string, data: Partial<Profile>) => boolean;
  getProfileById: (id?: string) => Profile | undefined;

  // Central Financial Core
  bankAccounts: BankAccount[];
  cashBook: CashBookEntry[];
  bankBook: BankBookEntry[];
  centralLedger: CentralLedgerEntry[];
  totalCashBalance: number;
  totalBankBalance: number;
  postCentralTransaction: (payload: CTETransactionPayload) => void;
  updateBankAccount: (id: string, data: Partial<BankAccount>) => boolean;
  addBankAccount: (data: Omit<BankAccount, 'id' | 'currentBalance'>) => BankAccount;
  /** Central Treasury voucher: one cash or bank entry plus its Central Ledger line. Returns the entry id. */
  postTreasuryEntry: (input: TreasuryEntryInput) => string;
  /** Descriptive fields only (party, purpose, reference, remarks) of a Treasury-made entry; amounts never change. */
  updateTreasuryEntry: (book: 'cash' | 'bank', id: string, patch: Partial<Pick<CashBookEntry, 'partyName' | 'purpose' | 'reference' | 'remarks'>>, reason: string) => boolean;
  /** Audit record for Central Treasury actions. */
  logTreasuryAudit: (action: string, submodule: string, reference: string, details: string, before?: string, after?: string) => void;
  reverseTransaction: (module: string, recordId: string, reason: string) => boolean;

  // Finance Module
  loans: Loan[];
  createLoanApplication: (data: Partial<Loan>) => Loan;
  updateLoan: (id: string, data: Partial<Loan>) => boolean;
  sanctionLoan: (loanId: string, remarks: string) => boolean;
  rejectLoan: (loanId: string, remarks: string) => boolean;
  disburseLoan: (loanId: string, mode: PaymentMode, bankAccountId?: string) => boolean;
  collectLoanPayment: (loanId: string, payload: {
    principal: number;
    officialInterest: number;
    nonAccountedInterest: number;
    penalty: number;
    otherCharges: number;
    mode: PaymentMode;
    bankAccountId?: string;
    remarks?: string;
  }) => string; // returns receiptNumber
  topUpLoan: (loanId: string, amount: number, mode: PaymentMode, bankAccountId?: string, remarks?: string) => boolean;
  closeLoan: (loanId: string) => boolean;

  // Personal Finance: same loan engine, separate book. `loans` above is company Finance only.
  personalLoans: Loan[];

  // Finance department books (Finance Cashbook / Bankbook). Company loan money posts here, not to Central.
  financeEntries: DeptBookEntry[];
  financeAccounts: BankAccount[];
  financeCashBalance: number;
  /** Posts one Finance book entry; returns null when its sourceKey was already posted. */
  postFinanceEntry: (input: FinanceEntryInput) => string | null;
  addFinanceAccount: (data: Omit<BankAccount, 'id' | 'currentBalance'>) => BankAccount;
  /** Reverses a manually recorded entry (and its linked leg) with a contra entry. Administrator only. */
  reverseFinanceEntry: (id: string, reason: string) => ActionResult;
  updateFinanceEntry: (id: string, patch: Partial<Pick<DeptBookEntry, 'partyName' | 'purpose' | 'reference' | 'remarks'>>, reason: string) => ActionResult;
  logAudit: (module: string, action: string, entityType: string, entityId: string, details: string, before?: string, after?: string) => void;
  /** Personal Finance books (personal funds). Never posted to company Cash Book, Bank Book, Central Ledger or Finance books. */
  personalEntries: DeptBookEntry[];
  personalAccounts: BankAccount[];
  personalCashBalance: number;
  /** Chit Funds department books (actual chit money only; dividend credits and commission stay in the chit ledgers). */
  chitEntries: DeptBookEntry[];
  chitAccounts: BankAccount[];
  chitCashBalance: number;
  /** Rental department books: rent, deposits, advance, refunds and rental expense payments (actual money only). */
  rentalEntries: DeptBookEntry[];
  rentalAccounts: BankAccount[];
  rentalCashBalance: number;
  /** The same book operations for either department (the Finance-named functions above are the 'finance' case). */
  postDeptEntry: (dept: DeptId, input: FinanceEntryInput) => string | null;
  addDeptAccount: (dept: DeptId, data: Omit<BankAccount, 'id' | 'currentBalance'>) => BankAccount;
  reverseDeptEntry: (dept: DeptId, id: string, reason: string) => ActionResult;
  updateDeptEntry: (dept: DeptId, id: string, patch: Partial<Pick<DeptBookEntry, 'partyName' | 'purpose' | 'reference' | 'remarks'>>, reason: string) => ActionResult;

  // Chit Fund Module
  chitSchemes: ChitScheme[];
  chitGroups: ChitGroup[];
  chitMembers: ChitMember[];
  auctionRecords: AuctionRecord[];
  createChitScheme: (data: Omit<ChitScheme, 'id'>) => ChitScheme;
  updateChitScheme: (id: string, data: Partial<ChitScheme>) => boolean;
  deleteChitScheme: (id: string) => boolean;
  createChitGroup: (data: Partial<ChitGroup>) => ChitGroup;
  updateChitGroup: (id: string, data: Partial<ChitGroup>) => boolean;
  activateChitGroup: (groupId: string) => boolean;
  enrollChitMember: (groupId: string, profileId: string) => boolean;
  collectChitInstallment: (memberId: string, amount: number, penalty: number, mode: PaymentMode, bankAccountId?: string) => string;
  recordAuctionWinner: (groupId: string, winnerProfileId: string, bidPrize: number, mode: PaymentMode, bankAccountId?: string) => boolean;
  closeChitGroup: (groupId: string) => boolean;

  // Rental Module
  parentProperties: ParentProperty[];
  childProperties: ChildProperty[];
  rentalAgreements: RentalAgreement[];
  rentCollections: RentCollection[];
  rentalDues: RentalDue[];
  rentalSettlements: RentalSettlement[];
  allocateTenant: (data: TenantAllocationInput) => ActionResult;
  uploadAgreementDocument: (agreementId: string, fileName: string, fileSize: string) => void;
  renewAgreement: (agreementId: string, data: AgreementRenewalInput) => ActionResult;
  collectRentalPayment: (data: RentalPaymentInput) => ActionResult;
  exitOccupancy: (agreementId: string, data: OccupancyExitInput) => ActionResult;
  confirmHandover: (settlementId: string) => ActionResult;
  recordSettlementPayment: (settlementId: string, payment: Omit<RentalSettlementPayment, 'direction'>) => ActionResult;
  /** Pays part or all of a deposit refund in cash, bank or both; each leg posts to its own book under one refund id. */
  processSettlementRefund: (settlementId: string, input: SettlementRefundInput) => ActionResult;
  reviseSettlement: (settlementId: string, input: { otherDues: number; deductions: number; deductionDescription: string }) => ActionResult;
  setSettlementHold: (settlementId: string, onHold: boolean, reason?: string) => ActionResult;
  createParentProperty: (data: Partial<ParentProperty>) => ParentProperty;
  createProperty: (data: Partial<ChildProperty>) => void;
  updateParentProperty: (id: string, data: Partial<ParentProperty>) => boolean;
  deleteParentProperty: (id: string) => boolean;
  updateChildProperty: (id: string, data: Partial<ChildProperty>) => boolean;
  deleteChildProperty: (id: string) => boolean;
  createRentalAgreement: (data: Omit<RentalAgreement, 'id' | 'status'>) => void;
  updateRentalAgreement: (id: string, data: Partial<RentalAgreement>) => boolean;
  reviseRent: (agreementId: string, newRentAmount: number, newMaintenanceAmount?: number) => boolean;
  renewLease: (agreementId: string, newEndDate: string, newRentAmount?: number) => boolean;
  collectRent: (agreementId: string, rentAmount: number, maintenanceAmount: number, mode: PaymentMode, bankAccountId?: string) => string;
  closeLease: (agreementId: string) => void;

  // Expense Module
  expenseCategories: ExpenseCategory[];
  expenses: ExpenseRecord[];
  createExpenseCategory: (name: string, scope?: ExpenseCategory['scope']) => ExpenseCategory;
  updateExpenseCategory: (id: string, name: string) => boolean;
  setExpenseCategoryActive: (id: string, active: boolean) => void;
  recordExpense: (data: Omit<ExpenseRecord, 'id' | 'postedAt' | 'enteredBy'>) => string;
  /** Shared Master Expense record: department screens add and update expenses here (never a second copy). */
  addDeptExpense: (rec: ExpenseRecord) => void;
  patchExpense: (id: string, fn: (e: ExpenseRecord) => ExpenseRecord) => void;

  // Investment Module
  investments: InvestmentRecord[];
  updateInvestment: (id: string, data: Partial<InvestmentRecord>) => boolean;
  /** Investment transaction ledger: expectations and actuals for every investment. */
  investmentTxns: InvestmentTxn[];
  createInvestment: (master: Omit<InvestmentRecord, 'id' | 'totalInstalmentsPaid' | 'createdAt' | 'createdBy'>, entries: InvestmentEntryInput[]) => ActionResult;
  recordInvestmentEntries: (investmentId: string, entries: InvestmentEntryInput[]) => ActionResult;
  cancelInvestmentEntry: (txnId: string, reason: string) => ActionResult;
  reverseInvestmentEntry: (txnId: string, reason: string) => ActionResult;
  changeInvestmentClassification: (investmentId: string, classification: InvestmentClassification, reason: string) => ActionResult;
  setInvestmentStatus: (investmentId: string, status: InvestmentRecord['status'], reason?: string) => ActionResult;
  /** Default days before a due date to remind (per-investment value overrides it). */
  investmentReminderDays: number;
  setInvestmentReminderDays: (days: number) => void;

  // Receivables & Payables Module
  receivables: ReceivableItem[];
  payables: PayableItem[];
  recordReceivable: (data: Omit<ReceivableItem, 'id' | 'accruedPenalty' | 'totalDue' | 'paidAmount' | 'balanceOutstanding' | 'status' | 'createdAt'>) => void;
  updateReceivable: (id: string, data: Partial<ReceivableItem>) => boolean;
  recordReceivablePayment: (id: string, amount: number, mode: PaymentMode, bankAccountId?: string) => void;
  recordPayable: (data: Omit<PayableItem, 'id' | 'paidAmount' | 'balanceOutstanding' | 'status' | 'createdAt'>) => void;
  updatePayable: (id: string, data: Partial<PayableItem>) => boolean;
  recordPayablePayment: (id: string, amount: number, mode: PaymentMode, bankAccountId?: string) => void;

  // Shared Services: Documents, Audit, Notifications
  documents: DocumentItem[];
  uploadDocument: (doc: Omit<DocumentItem, 'id' | 'uploadedAt' | 'uploadedBy'>) => void;
  deleteDocument: (docId: string) => boolean;
  auditLogs: AuditLogEntry[];
  notifications: NotificationItem[];
  markNotificationAsRead: (id: string) => void;
  clearAllNotifications: () => void;
  sendTelegramSimulatedAlert: (title: string, message: string, module: string) => void;

  // Reset demo data
  resetAllData: () => void;
}

const ERPContext = createContext<ERPContextType | undefined>(undefined);

export const ERPProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Role State
  const [userRoleState, setUserRoleState] = useState<UserRole>(() => {
    return (localStorage.getItem('pbms_role') as UserRole) || 'admin';
  });
  const [isTelegramVerified, setIsTelegramVerified] = useState<boolean>(true);

  // Data Collections with LocalStorage hydration
  const [masterData, setMasterData] = useState<MasterDataConfig>(() => {
    const saved = localStorage.getItem('pbms_master_data');
    return saved ? JSON.parse(saved) : INITIAL_MASTER_DATA;
  });

  const [profiles, setProfiles] = useState<Profile[]>(() => {
    const saved = localStorage.getItem('pbms_profiles');
    return saved ? JSON.parse(saved) : INITIAL_PROFILES;
  });

  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() => {
    const saved = localStorage.getItem('pbms_bank_accounts');
    return saved ? JSON.parse(saved) : INITIAL_BANK_ACCOUNTS;
  });

  const [cashBook, setCashBook] = useState<CashBookEntry[]>(() => {
    const saved = localStorage.getItem('pbms_cash_book');
    return saved ? JSON.parse(saved) : INITIAL_CASH_BOOK;
  });

  const [bankBook, setBankBook] = useState<BankBookEntry[]>(() => {
    const saved = localStorage.getItem('pbms_bank_book');
    return saved ? JSON.parse(saved) : INITIAL_BANK_BOOK;
  });

  const [centralLedger, setCentralLedger] = useState<CentralLedgerEntry[]>(() => {
    const saved = localStorage.getItem('pbms_central_ledger');
    return saved ? JSON.parse(saved) : INITIAL_CENTRAL_LEDGER;
  });

  const [loans, setLoans] = useState<Loan[]>(() => {
    const saved = localStorage.getItem('pbms_loans');
    return saved ? JSON.parse(saved) : INITIAL_LOANS;
  });

  const [personalEntries, setPersonalEntries] = useState<DeptBookEntry[]>(() => {
    const saved = localStorage.getItem('pbms_personal_entries');
    if (saved) return JSON.parse(saved);
    // One-time move of the earlier Personal Ledger (and account opening balances) into the Personal Finance books.
    const legacy: CentralLedgerEntry[] = JSON.parse(localStorage.getItem('pbms_personal_ledger') || '[]');
    const accounts: BankAccount[] = JSON.parse(localStorage.getItem('pbms_personal_accounts') || 'null') || INITIAL_PERSONAL_ACCOUNTS;
    const owner = DEPTS.personal.defaultOwner;
    const first = [...legacy.map(l => l.date)].sort()[0] || new Date().toISOString().slice(0, 10);
    const opening: DeptBookEntry[] = accounts.filter(a => a.openingBalance > 0).map(a => ({
      id: `PBB-OPEN-${a.id}`, book: 'bank', bankAccountId: a.id, bankName: a.bankName, date: a.openingBalanceDate || first, amount: a.openingBalance,
      direction: 'receipt', classification: 'accounted', sourceModule: 'Personal Finance', sourceRecordId: a.id, partyName: 'Opening Balance',
      enteredBy: 'System', timestamp: new Date(0).toISOString(), runningBalance: 0, category: 'Opening Balance', purpose: 'Opening balance',
      sourceKey: `OPEN:${a.id}`, origin: 'manual', fundOwner: a.ownership || owner,
    }));
    const moved: DeptBookEntry[] = legacy.map(l => ({
      id: l.id, book: l.mode === 'bank' ? 'bank' : 'cash', bankAccountId: l.mode === 'bank' ? l.bankAccountId : undefined, bankName: l.bankName || undefined,
      date: l.date, amount: l.amount, direction: l.direction, classification: l.classification, sourceModule: 'Personal Finance',
      sourceRecordId: l.sourceRecordId, partyName: l.partyName, enteredBy: l.enteredBy, timestamp: l.timestamp, runningBalance: 0,
      category: l.direction === 'payment' ? 'Loan Disbursement' : 'Loan Collection', purpose: l.description, loanId: l.sourceRecordId,
      sourceKey: `LEGACY:${l.id}`, origin: 'loan', fundOwner: owner,
    }));
    return [...opening, ...moved];
  });

  const [financeEntries, setFinanceEntries] = useState<DeptBookEntry[]>(() => {
    const saved = localStorage.getItem('pbms_finance_entries');
    return saved ? JSON.parse(saved) : INITIAL_FINANCE_ENTRIES;
  });
  const [financeAccountsRaw, setFinanceAccounts] = useState<BankAccount[]>(() => {
    const saved = localStorage.getItem('pbms_finance_accounts');
    return saved ? JSON.parse(saved) : INITIAL_FINANCE_ACCOUNTS;
  });

  const [chitEntries, setChitEntries] = useState<DeptBookEntry[]>(() => {
    const saved = localStorage.getItem('pbms_chit_entries');
    return saved ? JSON.parse(saved) : INITIAL_CHIT_ENTRIES;
  });
  const [chitAccountsRaw, setChitAccounts] = useState<BankAccount[]>(() => {
    const saved = localStorage.getItem('pbms_chit_accounts');
    return saved ? JSON.parse(saved) : INITIAL_CHIT_ACCOUNTS;
  });

  const [rentalEntries, setRentalEntries] = useState<DeptBookEntry[]>(() => {
    const saved = localStorage.getItem('pbms_rental_entries');
    return saved ? JSON.parse(saved) : INITIAL_RENTAL_ENTRIES;
  });
  const [rentalAccountsRaw, setRentalAccounts] = useState<BankAccount[]>(() => {
    const saved = localStorage.getItem('pbms_rental_accounts');
    return saved ? JSON.parse(saved) : INITIAL_RENTAL_ACCOUNTS;
  });

  const [personalAccountsRaw, setPersonalAccounts] = useState<BankAccount[]>(() => {
    const saved = localStorage.getItem('pbms_personal_accounts');
    return saved ? JSON.parse(saved) : INITIAL_PERSONAL_ACCOUNTS;
  });

  const [chitSchemes, setChitSchemes] = useState<ChitScheme[]>(() => {
    const saved = localStorage.getItem('pbms_chit_schemes');
    return saved ? JSON.parse(saved) : INITIAL_CHIT_SCHEMES;
  });

  const [chitGroups, setChitGroups] = useState<ChitGroup[]>(() => {
    const saved = localStorage.getItem('pbms_chit_groups');
    return saved ? JSON.parse(saved) : INITIAL_CHIT_GROUPS;
  });

  const [chitMembers, setChitMembers] = useState<ChitMember[]>(() => {
    const saved = localStorage.getItem('pbms_chit_members');
    return saved ? JSON.parse(saved) : INITIAL_CHIT_MEMBERS;
  });

  const [auctionRecords, setAuctionRecords] = useState<AuctionRecord[]>(() => {
    const saved = localStorage.getItem('pbms_auction_records');
    return saved ? JSON.parse(saved) : [];
  });

  const [parentProperties, setParentProperties] = useState<ParentProperty[]>(() => {
    const saved = localStorage.getItem('pbms_parent_properties');
    return saved ? JSON.parse(saved) : INITIAL_PARENT_PROPERTIES;
  });

  const [childProperties, setChildProperties] = useState<ChildProperty[]>(() => {
    const saved = localStorage.getItem('pbms_child_properties');
    return saved ? JSON.parse(saved) : INITIAL_CHILD_PROPERTIES;
  });

  const [rentalAgreements, setRentalAgreements] = useState<RentalAgreement[]>(() => {
    const saved = localStorage.getItem('pbms_rental_agreements');
    return saved ? JSON.parse(saved) : INITIAL_AGREEMENTS;
  });

  const [rentCollections, setRentCollections] = useState<RentCollection[]>(() => {
    const saved = localStorage.getItem('pbms_rent_collections');
    return saved ? JSON.parse(saved) : [];
  });

  const [rentalDues, setRentalDues] = useState<RentalDue[]>(() => {
    const saved = localStorage.getItem('pbms_rental_dues');
    return saved ? JSON.parse(saved) : [];
  });

  const [rentalSettlements, setRentalSettlements] = useState<RentalSettlement[]>(() => {
    const saved = localStorage.getItem('pbms_rental_settlements');
    return saved ? JSON.parse(saved) : [];
  });

  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>(() => {
    const saved = localStorage.getItem('pbms_expense_categories');
    return consolidateCategories(saved ? JSON.parse(saved) : INITIAL_EXPENSE_CATEGORIES, new Set(RENTAL_EXPENSE_CATEGORIES.map(c => c.id)));
  });

  // One shared expense record for Master Expense and every department (department books' expenses join it once).
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => {
    const saved = localStorage.getItem('pbms_expenses');
    return consolidateExpenses(saved ? JSON.parse(saved) : INITIAL_EXPENSES);
  });

  const [investments, setInvestments] = useState<InvestmentRecord[]>(() => {
    const saved = localStorage.getItem('pbms_investments');
    return saved ? JSON.parse(saved) : INITIAL_INVESTMENTS;
  });

  const [receivables, setReceivables] = useState<ReceivableItem[]>(() => {
    const saved = localStorage.getItem('pbms_receivables');
    return saved ? JSON.parse(saved) : INITIAL_RECEIVABLES;
  });

  const [payables, setPayables] = useState<PayableItem[]>(() => {
    const saved = localStorage.getItem('pbms_payables');
    return saved ? JSON.parse(saved) : INITIAL_PAYABLES;
  });

  const [documents, setDocuments] = useState<DocumentItem[]>(() => {
    const saved = localStorage.getItem('pbms_documents');
    return saved ? JSON.parse(saved) : INITIAL_DOCUMENTS;
  });

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() => {
    const saved = localStorage.getItem('pbms_audit_logs');
    return saved ? JSON.parse(saved) : INITIAL_AUDIT_LOGS;
  });

  const [notifications, setNotifications] = useState<NotificationItem[]>(() => {
    const saved = localStorage.getItem('pbms_notifications');
    return saved ? JSON.parse(saved) : INITIAL_NOTIFICATIONS;
  });

  // Sync to local storage
  useEffect(() => { localStorage.setItem('pbms_role', userRoleState); }, [userRoleState]);
  useEffect(() => { localStorage.setItem('pbms_profiles', JSON.stringify(profiles)); }, [profiles]);
  useEffect(() => { localStorage.setItem('pbms_bank_accounts', JSON.stringify(bankAccounts)); }, [bankAccounts]);
  useEffect(() => { localStorage.setItem('pbms_cash_book', JSON.stringify(cashBook)); }, [cashBook]);
  useEffect(() => { localStorage.setItem('pbms_bank_book', JSON.stringify(bankBook)); }, [bankBook]);
  useEffect(() => { localStorage.setItem('pbms_central_ledger', JSON.stringify(centralLedger)); }, [centralLedger]);
  useEffect(() => { localStorage.setItem('pbms_loans', JSON.stringify(loans)); }, [loans]);
  useEffect(() => { localStorage.setItem('pbms_personal_entries', JSON.stringify(personalEntries)); }, [personalEntries]);
  useEffect(() => { localStorage.setItem('pbms_personal_accounts', JSON.stringify(personalAccountsRaw)); }, [personalAccountsRaw]);
  useEffect(() => { localStorage.setItem('pbms_finance_entries', JSON.stringify(financeEntries)); }, [financeEntries]);
  useEffect(() => { localStorage.setItem('pbms_finance_accounts', JSON.stringify(financeAccountsRaw)); }, [financeAccountsRaw]);
  const financeNet = (xs: DeptBookEntry[]) => xs.reduce((s, e) => s + (e.direction === 'receipt' ? e.amount : -e.amount), 0);
  const financeCashBalance = Math.round(financeNet(financeEntries.filter(e => e.book === 'cash')) * 100) / 100;
  // Ledger balances are always derived from entries (opening balance is an entry).
  const financeAccounts = useMemo(
    () => financeAccountsRaw.map(a => ({ ...a, currentBalance: Math.round(financeNet(financeEntries.filter(e => e.book === 'bank' && e.bankAccountId === a.id)) * 100) / 100 })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [financeAccountsRaw, financeEntries]
  );
  // Personal balances are derived the same way, from personal entries only.
  const personalCashBalance = Math.round(financeNet(personalEntries.filter(e => e.book === 'cash')) * 100) / 100;
  const personalAccounts = useMemo(
    () => personalAccountsRaw.map(a => ({ ...a, currentBalance: Math.round(financeNet(personalEntries.filter(e => e.book === 'bank' && e.bankAccountId === a.id)) * 100) / 100 })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [personalAccountsRaw, personalEntries]
  );
  useEffect(() => { localStorage.setItem('pbms_chit_entries', JSON.stringify(chitEntries)); }, [chitEntries]);
  useEffect(() => { localStorage.setItem('pbms_chit_accounts', JSON.stringify(chitAccountsRaw)); }, [chitAccountsRaw]);
  const chitCashBalance = Math.round(financeNet(chitEntries.filter(e => e.book === 'cash')) * 100) / 100;
  const chitAccounts = useMemo(
    () => chitAccountsRaw.map(a => ({ ...a, currentBalance: Math.round(financeNet(chitEntries.filter(e => e.book === 'bank' && e.bankAccountId === a.id)) * 100) / 100 })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chitAccountsRaw, chitEntries]
  );
  useEffect(() => { localStorage.setItem('pbms_rental_entries', JSON.stringify(rentalEntries)); }, [rentalEntries]);
  useEffect(() => { localStorage.setItem('pbms_rental_accounts', JSON.stringify(rentalAccountsRaw)); }, [rentalAccountsRaw]);
  const rentalCashBalance = Math.round(financeNet(rentalEntries.filter(e => e.book === 'cash')) * 100) / 100;
  const rentalAccounts = useMemo(
    () => rentalAccountsRaw.map(a => ({ ...a, currentBalance: Math.round(financeNet(rentalEntries.filter(e => e.book === 'bank' && e.bankAccountId === a.id)) * 100) / 100 })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rentalAccountsRaw, rentalEntries]
  );

  const companyLoans = useMemo(() => loans.filter(l => l.book !== 'personal'), [loans]);
  // Personal Finance activity is visible to Administrators only, including in shared services.
  const notPersonal = <T extends { module?: string }>(xs: T[]) => (userRole === 'admin' ? xs : xs.filter(x => x.module !== 'Personal Finance'));
  const personalLoans = useMemo(() => loans.filter(l => l.book === 'personal'), [loans]);
  useEffect(() => { localStorage.setItem('pbms_chit_groups', JSON.stringify(chitGroups)); }, [chitGroups]);
  useEffect(() => { localStorage.setItem('pbms_chit_members', JSON.stringify(chitMembers)); }, [chitMembers]);
  useEffect(() => { localStorage.setItem('pbms_auction_records', JSON.stringify(auctionRecords)); }, [auctionRecords]);
  useEffect(() => { localStorage.setItem('pbms_parent_properties', JSON.stringify(parentProperties)); }, [parentProperties]);
  useEffect(() => { localStorage.setItem('pbms_child_properties', JSON.stringify(childProperties)); }, [childProperties]);
  useEffect(() => { localStorage.setItem('pbms_rental_agreements', JSON.stringify(rentalAgreements)); }, [rentalAgreements]);
  useEffect(() => { localStorage.setItem('pbms_rent_collections', JSON.stringify(rentCollections)); }, [rentCollections]);
  useEffect(() => { localStorage.setItem('pbms_rental_dues', JSON.stringify(rentalDues)); }, [rentalDues]);
  useEffect(() => { localStorage.setItem('pbms_rental_settlements', JSON.stringify(rentalSettlements)); }, [rentalSettlements]);

  // Rental: generate any missing monthly dues (idempotent, so renewals/reloads never duplicate them)
  useEffect(() => {
    const missing = buildMissingDues(rentalAgreements, rentalDues);
    if (missing.length > 0) setRentalDues(prev => [...prev, ...missing]);
  }, [rentalAgreements, rentalDues]);

  // Rental: make sure the property-expense categories exist in the shared expense category master
  useEffect(() => {
    // Checked inside the updater: a repeated effect run must not add the same category twice.
    const has = (list: ExpenseCategory[], c: ExpenseCategory) => list.some(e => e.id === c.id || e.name.toLowerCase() === c.name.toLowerCase());
    if (RENTAL_EXPENSE_CATEGORIES.some(c => !has(expenseCategories, c))) {
      setExpenseCategories(prev => {
        const missing = RENTAL_EXPENSE_CATEGORIES.filter(c => !has(prev, c));
        return missing.length ? [...prev, ...missing.map(c => ({ ...c, scope: 'rental' as const }))] : prev;
      });
    }
  }, [expenseCategories]);

  useEffect(() => { localStorage.setItem('pbms_expense_categories', JSON.stringify(expenseCategories)); }, [expenseCategories]);
  useEffect(() => { localStorage.setItem('pbms_expenses', JSON.stringify(expenses)); }, [expenses]);
  useEffect(() => { localStorage.setItem('pbms_investments', JSON.stringify(investments)); }, [investments]);

  const [investmentTxns, setInvestmentTxns] = useState<InvestmentTxn[]>(() => {
    const saved = localStorage.getItem('pbms_investment_txns');
    return saved ? JSON.parse(saved) : [];
  });
  useEffect(() => { localStorage.setItem('pbms_investment_txns', JSON.stringify(investmentTxns)); }, [investmentTxns]);

  const [investmentReminderDays, setInvestmentReminderDaysState] = useState<number>(() => {
    const v = Number(localStorage.getItem('pbms_investment_reminder_days'));
    return Number.isFinite(v) && localStorage.getItem('pbms_investment_reminder_days') !== null ? v : 3;
  });
  const setInvestmentReminderDays = (days: number) => {
    const d = Math.max(0, Math.round(days));
    setInvestmentReminderDaysState(d);
    localStorage.setItem('pbms_investment_reminder_days', String(d));
  };

  // Earlier investments have no ledger: give them their already-posted history once (never re-posted).
  useEffect(() => {
    const missing = investments.filter(i => !i.categoryId && !investmentTxns.some(t => t.investmentId === i.id));
    if (!missing.length) return;
    const now = new Date().toISOString();
    const base = { createdBy: 'Migration', createdAt: now, postedToBooks: true };
    const migrated: InvestmentTxn[] = missing.flatMap(i => {
      const date = i.investmentDate || i.startDate || now.slice(0, 10);
      const out: InvestmentTxn[] = [];
      if (i.totalInstalmentsPaid > 0) out.push({ ...base, id: `ITX-M-${i.id}-1`, investmentId: i.id, type: 'legacy_capital', flow: 'outflow', amount: i.totalInstalmentsPaid, status: 'settled', settledDate: date, remarks: 'Paid before the investment ledger was introduced' });
      if (i.finalAmountReceived) out.push({ ...base, id: `ITX-M-${i.id}-2`, investmentId: i.id, type: 'legacy_return', flow: 'inflow', amount: i.finalAmountReceived, status: 'settled', settledDate: (i.closedAt || now).slice(0, 10) });
      if (i.status === 'active' && i.isRecurring && i.nextInstalmentDate && i.recurringInstalmentAmount) {
        out.push({ ...base, postedToBooks: false, id: `ITX-M-${i.id}-3`, investmentId: i.id, type: 'legacy_capital', flow: 'outflow', amount: i.recurringInstalmentAmount, status: 'scheduled', expectedDate: i.nextInstalmentDate });
      }
      return out;
    });
    // Idempotent: effects can run twice in development, and ids are deterministic.
    setInvestmentTxns(prev => [...prev, ...migrated.filter(m => !prev.some(t => t.id === m.id))]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reminder engine: uses the existing notification store; each reminder is sent once.
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    let sent: string[] = [];
    try { sent = JSON.parse(localStorage.getItem('pbms_investment_reminders_sent') || '[]'); } catch { sent = []; }
    const seen = new Set(sent);
    const notes: NotificationItem[] = [];
    investmentTxns.forEach(t => {
      if (!isOpenExpectation(t) || !t.expectedDate) return;
      const inv = investments.find(i => i.id === t.investmentId);
      if (!inv || ['draft', 'closed', 'cancelled'].includes(inv.status)) return;
      const lead = inv.reminderDays ?? investmentReminderDays;
      const days = daysUntil(t.expectedDate, today);
      const kind = days < 0 ? 'overdue' : days <= lead ? 'due' : null;
      if (!kind || seen.has(`${t.id}:${kind}`)) return;
      seen.add(`${t.id}:${kind}`);
      const label = txnLabel(inv, t);
      const last = t.type === 'subscription' && t.installmentNo === Number(inv.details?.installments);
      const amount = remainingOf(investmentTxns, t);
      notes.push({
        id: `NOT-${uniqueSuffix()}`,
        timestamp: new Date().toISOString(),
        title: kind === 'overdue' ? `Overdue: ${label}` : `${days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`}: ${label}${last ? ' (final installment)' : ''}`,
        message: `${inv.id} · ${inv.name} · entry ${t.id}${t.installmentNo ? ` · installment ${t.installmentNo}` : ''} · ${amount > 0 ? `₹${amount.toLocaleString('en-IN')} ` : ''}${t.flow === 'inflow' ? 'to receive' : t.flow === 'outflow' ? 'to pay' : ''} on ${t.expectedDate}`,
        channel: 'system',
        module: 'Investment',
        type: kind === 'overdue' ? 'overdue_alert' : 'due_reminder',
        isRead: false,
      });
    });
    if (!notes.length) return;
    setNotifications(prev => [...notes, ...prev]);
    localStorage.setItem('pbms_investment_reminders_sent', JSON.stringify([...seen]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [investmentTxns, investments, investmentReminderDays]);
  useEffect(() => { localStorage.setItem('pbms_receivables', JSON.stringify(receivables)); }, [receivables]);
  useEffect(() => { localStorage.setItem('pbms_payables', JSON.stringify(payables)); }, [payables]);
  useEffect(() => { localStorage.setItem('pbms_documents', JSON.stringify(documents)); }, [documents]);
  useEffect(() => { localStorage.setItem('pbms_audit_logs', JSON.stringify(auditLogs)); }, [auditLogs]);
  useEffect(() => { localStorage.setItem('pbms_notifications', JSON.stringify(notifications)); }, [notifications]);
  useEffect(() => { localStorage.setItem('pbms_master_data', JSON.stringify(masterData)); }, [masterData]);

  // Derived Financial Balances
  const totalCashBalance = cashBook.length > 0 ? cashBook[cashBook.length - 1].runningBalance : 0;
  const totalBankBalance = bankAccounts.reduce((sum, acc) => sum + (acc.currentBalance || 0), 0);

  // User Session State
  const [currentUser, setCurrentUser] = useState<{ username: string; name: string; role: UserRole; email?: string } | null>(() => {
    const saved = localStorage.getItem('pbms_user_session');
    if (saved) {
      try { return JSON.parse(saved); } catch { return null; }
    }
    return null;
  });

  const isAuthenticated = currentUser !== null;
  const userRole: UserRole = currentUser?.role || (localStorage.getItem('pbms_role') as UserRole) || 'admin';
  const userName = currentUser?.name || (userRole === 'admin' ? 'Administrator (Dhavanam)' : 'Employee (Karthik)');

  const login = (usernameInput: string, passwordInput: string): boolean => {
    const u = usernameInput.trim().toLowerCase();
    const p = passwordInput.trim();

    if ((u === 'admin' || u === 'admin@dhavanam.com') && (p === 'admin123' || p === 'admin')) {
      const user = { username: 'admin', name: 'Administrator (Dhavanam)', role: 'admin' as UserRole, email: 'admin@dhavanam.com' };
      setCurrentUser(user);
      setUserRoleState('admin');
      localStorage.setItem('pbms_user_session', JSON.stringify(user));
      localStorage.setItem('pbms_role', 'admin');
      addAuditLog('LOGIN_SUCCESS', 'Platform', 'User', 'admin', 'User admin signed into PBMS ERP');
      return true;
    }

    if ((u === 'karthik' || u === 'emp' || u === 'employee' || u === 'karthik@dhavanam.com') && (p === 'emp123' || p === 'employee' || p === '123456')) {
      const user = { username: 'karthik', name: 'Employee (Karthik)', role: 'employee' as UserRole, email: 'karthik@dhavanam.com' };
      setCurrentUser(user);
      setUserRoleState('employee');
      localStorage.setItem('pbms_user_session', JSON.stringify(user));
      localStorage.setItem('pbms_role', 'employee');
      addAuditLog('LOGIN_SUCCESS', 'Platform', 'User', 'karthik', 'User karthik signed into PBMS ERP');
      return true;
    }

    if (u && p) {
      const user = { username: u, name: u.charAt(0).toUpperCase() + u.slice(1), role: 'employee' as UserRole };
      setCurrentUser(user);
      setUserRoleState('employee');
      localStorage.setItem('pbms_user_session', JSON.stringify(user));
      localStorage.setItem('pbms_role', 'employee');
      addAuditLog('LOGIN_SUCCESS', 'Platform', 'User', u, `User ${u} signed into PBMS ERP`);
      return true;
    }

    addAuditLog('LOGIN_FAILED', 'Platform', 'User', u || 'unknown', `Failed login attempt for ${usernameInput}`);
    return false;
  };

  const logout = () => {
    if (currentUser) {
      addAuditLog('LOGOUT', 'Platform', 'User', currentUser.username, `User ${currentUser.username} logged out`);
    }
    setCurrentUser(null);
    localStorage.removeItem('pbms_user_session');
  };

  const setUserRole = (role: UserRole) => {
    setUserRoleState(role);
    addAuditLog('SWITCH_ROLE', 'Platform', 'User', role, `Switched active role to ${role}`);
  };

  const toggleRole = () => {
    const next = userRole === 'admin' ? 'employee' : 'admin';
    setUserRole(next);
  };

  const verifyTelegramOtp = (otp: string): boolean => {
    if (otp === '123456' || otp.length === 6) {
      setIsTelegramVerified(true);
      return true;
    }
    return false;
  };

  const updateMasterData = (newData: Partial<MasterDataConfig>) => {
    if (userRole !== 'admin') {
      alert('Restricted: Master Data modifications require Administrator role.');
      return;
    }
    setMasterData(prev => ({ ...prev, ...newData }));
    addAuditLog('UPDATE_MASTER_DATA', 'Platform', 'MasterData', 'CONFIG', 'Updated system master data configurations');
  };

  // Helper to add audit log
  const addAuditLog = (
    action: string,
    module: string,
    entityType: string,
    entityId: string,
    details: string,
    beforeValues?: string,
    afterValues?: string
  ) => {
    const newLog: AuditLogEntry = {
      id: `AUD-${uniqueSuffix()}`,
      timestamp: new Date().toISOString(),
      actorName: userName,
      actorRole: userRole,
      action,
      module,
      entityType,
      entityId,
      details,
      beforeValues,
      afterValues,
    };
    setAuditLogs(prev => [newLog, ...prev]);
  };

  // Helper to send simulated notification
  const sendNotification = (
    title: string,
    message: string,
    module: string,
    type: NotificationItem['type'],
    channel: 'telegram' | 'system' = 'telegram'
  ) => {
    const newNotification: NotificationItem = {
      id: `NOT-${Date.now().toString().slice(-6)}`,
      timestamp: new Date().toISOString(),
      title,
      message,
      channel,
      module,
      type,
      isRead: false,
    };
    setNotifications(prev => [newNotification, ...prev]);
  };

  const sendTelegramSimulatedAlert = (title: string, message: string, module: string) => {
    sendNotification(title, message, module, 'due_reminder', 'telegram');
  };

  // =========================================================================
  // CENTRAL FINANCIAL TRANSACTION ENGINE (CTE) - THE CORE POSTING PIPELINE
  // =========================================================================
  const postCentralTransaction = (payload: CTETransactionPayload) => {
    const now = new Date().toISOString();
    const today = payload.date || now.slice(0, 10);
    const multiplier = payload.direction === 'receipt' ? 1 : -1;

    // 1. Post to Cash Book if Cash
    if (payload.mode === 'cash') {
      const prevCashBal = cashBook.length > 0 ? cashBook[cashBook.length - 1].runningBalance : 0;
      const newCashBal = prevCashBal + (payload.amount * multiplier);

      const cashEntry: CashBookEntry = {
        id: `CB-${uniqueSuffix()}`,
        date: today,
        amount: payload.amount,
        direction: payload.direction,
        classification: payload.classification,
        sourceModule: payload.sourceModule,
        sourceRecordId: payload.sourceRecordId,
        partyName: payload.partyName,
        enteredBy: userName,
        timestamp: now,
        runningBalance: newCashBal,
        remarks: payload.remarks || payload.description,
      };
      setCashBook(prev => [...prev, cashEntry]);
    }

    // 2. Post to Bank Book if Bank
    let chosenBankName = '';
    if (payload.mode === 'bank') {
      if (!payload.bankAccountId) {
        throw new Error('Central Transaction Engine: A specific Bank Account must be selected for Bank transactions.');
      }
      const targetBank = bankAccounts.find(b => b.id === payload.bankAccountId);
      chosenBankName = targetBank ? targetBank.bankName : 'Bank Account';
      const prevBankBal = targetBank ? targetBank.currentBalance : 0;
      const newBankBal = prevBankBal + (payload.amount * multiplier);

      // Update Bank Accounts
      setBankAccounts(prev => prev.map(acc => {
        if (acc.id === payload.bankAccountId) {
          return { ...acc, currentBalance: newBankBal };
        }
        return acc;
      }));

      const bankEntry: BankBookEntry = {
        id: `BB-${uniqueSuffix()}`,
        date: today,
        bankAccountId: payload.bankAccountId,
        bankName: chosenBankName,
        amount: payload.amount,
        direction: payload.direction,
        classification: payload.classification,
        sourceModule: payload.sourceModule,
        sourceRecordId: payload.sourceRecordId,
        partyName: payload.partyName,
        enteredBy: userName,
        timestamp: now,
        runningBalance: newBankBal,
        remarks: payload.remarks || payload.description,
      };
      setBankBook(prev => [...prev, bankEntry]);
    }

    // 3. Write Central Ledger Entry (Canonical source of truth)
    const ledgerEntry: CentralLedgerEntry = {
      id: `CL-${uniqueSuffix()}`,
      date: today,
      amount: payload.amount,
      direction: payload.direction,
      mode: payload.mode,
      bankAccountId: payload.bankAccountId,
      bankName: chosenBankName,
      classification: payload.classification,
      sourceModule: payload.sourceModule,
      sourceRecordId: payload.sourceRecordId,
      partyName: payload.partyName,
      description: payload.description,
      enteredBy: userName,
      timestamp: now,
    };
    setCentralLedger(prev => [...prev, ledgerEntry]);

    // 4. Immutable Audit Event
    addAuditLog(
      `CTE_POST_${payload.direction.toUpperCase()}`,
      payload.sourceModule,
      'CentralLedger',
      ledgerEntry.id,
      `${payload.direction.toUpperCase()} of ₹${payload.amount.toLocaleString('en-IN')} via ${payload.mode.toUpperCase()} (${payload.classification}) for ${payload.partyName}: ${payload.description}`
    );
  };

  // =========================================================================
  // PROFILE MASTER
  // =========================================================================
  const createProfile = (data: Omit<Profile, 'id' | 'createdAt'>): Profile => {
    const nextNum = profiles.length + 101;
    const newId = `P${String(nextNum).padStart(6, '0')}`;
    const newProfile: Profile = {
      ...data,
      id: newId,
      createdAt: new Date().toISOString(),
    };
    setProfiles(prev => [newProfile, ...prev]);
    addAuditLog('CREATE_PROFILE', 'Platform', 'Profile', newId, `Created customer profile for ${data.name} (${newId})`);
    return newProfile;
  };

  const updateProfile = (id: string, data: Partial<Profile>): boolean => {
    const existing = profiles.find(p => p.id === id);
    if (!existing) return false;
    setProfiles(prev => prev.map(p => p.id === id ? { ...p, ...data } : p));
    addAuditLog('EDIT_PROFILE', 'Platform', 'Profile', id, `Updated profile for ${data.name || existing.name}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const getProfileById = (id?: string) => {
    if (!id) return undefined;
    return profiles.find(p => p.id === id);
  };

  const updateBankAccount = (id: string, data: Partial<BankAccount>): boolean => {
    const existing = bankAccounts.find(b => b.id === id);
    if (!existing) return false;
    setBankAccounts(prev => prev.map(b => b.id === id ? { ...b, ...data } : b));
    addAuditLog('EDIT_BANK_ACCOUNT', 'Platform', 'BankAccount', id, `Updated bank account ${existing.bankName}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const logTreasuryAudit: ERPContextType['logTreasuryAudit'] = (action, submodule, reference, details, before, after) =>
    addAuditLog(action, 'Central Treasury', submodule, reference, details, before, after);

  const postTreasuryEntry: ERPContextType['postTreasuryEntry'] = e => {
    const now = new Date().toISOString();
    const sign = e.direction === 'receipt' ? 1 : -1;
    const acc = e.book === 'bank' ? e.account || bankAccounts.find(b => b.id === e.bankAccountId) : undefined;
    if (e.book === 'bank' && !acc) throw new Error('Central Treasury: select a bank account.');
    const id = `${e.book === 'cash' ? 'CB' : 'BB'}-${uniqueSuffix()}`;
    const common = {
      id, date: e.date, amount: e.amount, direction: e.direction, classification: e.classification,
      sourceModule: 'Central Treasury', sourceRecordId: e.transferId || e.reference || id, partyName: e.party,
      enteredBy: userName, timestamp: now, remarks: e.remarks, category: e.category, purpose: e.purpose,
      relatedModule: e.relatedModule, reference: e.reference, transferId: e.transferId, attachmentName: e.attachmentName, fundOwner: e.fundOwner,
    };
    // Functional updates: several entries posted in one action each see the previous one.
    if (e.book === 'cash') {
      setCashBook(prev => [...prev, { ...common, runningBalance: (prev[prev.length - 1]?.runningBalance || 0) + sign * e.amount }]);
    } else {
      setBankBook(prev => {
        const last = [...prev].reverse().find(b => b.bankAccountId === acc!.id);
        return [...prev, { ...common, bankAccountId: acc!.id, bankName: acc!.bankName, runningBalance: (last?.runningBalance ?? acc!.currentBalance) + sign * e.amount }];
      });
      if (e.affectsAccountBalance !== false) setBankAccounts(prev => prev.map(a => (a.id === acc!.id ? { ...a, currentBalance: a.currentBalance + sign * e.amount } : a)));
    }
    setCentralLedger(prev => [...prev, {
      id: `CL-${uniqueSuffix()}`, date: e.date, amount: e.amount, direction: e.direction, mode: e.book, bankAccountId: acc?.id, bankName: acc?.bankName || '',
      classification: e.classification, sourceModule: 'Central Treasury', sourceRecordId: id, partyName: e.party,
      description: `${e.category}: ${e.purpose}${e.fundOwner ? ` · owner: ${e.fundOwner}` : ''}`, enteredBy: userName, timestamp: now,
    }]);
    const adjustment = /adjustment/i.test(e.category);
    addAuditLog(
      adjustment ? 'ADJUSTMENT_RECORDED' : e.book === 'cash' ? 'CASH_ENTRY_CREATED' : 'BANK_ENTRY_CREATED',
      'Central Treasury', e.book === 'cash' ? 'Cashbook' : 'Bankbook', id,
      `${e.category} · ${e.direction === 'receipt' ? 'receipt' : 'payment'} ₹${e.amount.toLocaleString('en-IN')}${acc ? ` · ${acc.bankName}` : ''} · ${e.party}${e.transferId ? ` · linked ${e.transferId}` : ''}${e.remarks ? ` — ${e.remarks}` : ''}`,
      undefined,
      JSON.stringify({ amount: e.amount, direction: e.direction, classification: e.classification })
    );
    return id;
  };

  const updateTreasuryEntry: ERPContextType['updateTreasuryEntry'] = (book, id, patch, reason) => {
    const list: CashBookEntry[] = book === 'cash' ? cashBook : bankBook;
    const entry = list.find(x => x.id === id);
    if (!entry || entry.sourceModule !== 'Central Treasury' || !reason.trim()) return false;
    const before = Object.fromEntries(Object.keys(patch).map(k => [k, (entry as unknown as Record<string, unknown>)[k] ?? '']));
    if (book === 'cash') setCashBook(prev => prev.map(x => (x.id === id ? { ...x, ...patch } : x)));
    else setBankBook(prev => prev.map(x => (x.id === id ? { ...x, ...patch } : x)));
    addAuditLog(book === 'cash' ? 'CASH_ENTRY_UPDATED' : 'BANK_ENTRY_UPDATED', 'Central Treasury', book === 'cash' ? 'Cashbook' : 'Bankbook', id, reason.trim(), JSON.stringify(before), JSON.stringify(patch));
    return true;
  };

  const addBankAccount = (data: Omit<BankAccount, 'id' | 'currentBalance'>): BankAccount => {
    const newId = `BA-${String(bankAccounts.length + 1).padStart(2, '0')}`;
    const newAcc: BankAccount = {
      ...data,
      id: newId,
      currentBalance: data.openingBalance || 0,
    };
    setBankAccounts(prev => [...prev, newAcc]);
    addAuditLog('ADD_BANK_ACCOUNT', 'Platform', 'BankAccount', newId, `Configured new bank account ${data.bankName} (${data.accountNumber})`);
    return newAcc;
  };

  const reverseTransaction = (module: string, recordId: string, reason: string): boolean => {
    if (userRole !== 'admin') {
      alert('Role Enforcement: Financial transaction reversals require Administrator role.');
      return false;
    }
    addAuditLog('REVERSE_TRANSACTION', module, 'CentralLedger', recordId, `Reversed posted transaction ${recordId}: ${reason}`);
    return true;
  };

  // =========================================================================
  // LOAN BOOKS: company Finance and Personal Finance share one engine
  // =========================================================================
  const loanModule = (loan?: Pick<Loan, 'book'>) => (loan?.book === 'personal' ? 'Personal Finance' : 'Finance');

  /** Company loans post to the Finance books, personal loans to the Personal Finance books; the payment method picks cash or bank. */
  const postLoanTransaction = (
    loan: Loan,
    payload: Omit<CTETransactionPayload, 'sourceModule'>,
    meta: { category: string; sourceKey: string; breakup?: DeptBookEntry['breakup'] }
  ) => {
    const dept: DeptId = loan.book === 'personal' ? 'personal' : 'finance';
    const { accounts, cfg } = deptState(dept);
    if (payload.mode === 'bank' && !accounts.some(a => a.id === payload.bankAccountId)) {
      throw new Error(`${cfg.module}: select a ${cfg.module} bank account for bank transactions.`);
    }
    postDeptEntry(dept, {
      book: payload.mode === 'bank' ? 'bank' : 'cash', bankAccountId: payload.mode === 'bank' ? payload.bankAccountId : undefined,
      direction: payload.direction, amount: payload.amount, date: payload.date || new Date().toISOString().slice(0, 10),
      classification: payload.classification, category: meta.category, party: payload.partyName, purpose: payload.description,
      loanId: loan.id, breakup: meta.breakup, remarks: payload.remarks, sourceKey: meta.sourceKey, origin: 'loan',
    });
  };

  const deptState = (dept: DeptId) => (dept === 'personal'
    ? { entries: personalEntries, setEntries: setPersonalEntries, accounts: personalAccountsRaw, setAccounts: setPersonalAccounts, cfg: DEPTS.personal }
    : dept === 'chit'
      ? { entries: chitEntries, setEntries: setChitEntries, accounts: chitAccountsRaw, setAccounts: setChitAccounts, cfg: DEPTS.chit }
      : dept === 'rental'
      ? { entries: rentalEntries, setEntries: setRentalEntries, accounts: rentalAccountsRaw, setAccounts: setRentalAccounts, cfg: DEPTS.rental }
      : { entries: financeEntries, setEntries: setFinanceEntries, accounts: financeAccountsRaw, setAccounts: setFinanceAccounts, cfg: DEPTS.finance });

  const logAudit: ERPContextType['logAudit'] = (module, action, entityType, entityId, details, before, after) =>
    addAuditLog(action, module, entityType, entityId, details, before, after);

  const postDeptEntry: ERPContextType['postDeptEntry'] = (dept, e) => {
    const { entries, setEntries, accounts, cfg } = deptState(dept);
    if (entries.some(x => x.sourceKey === e.sourceKey)) return null;
    const acc = e.book === 'bank' ? e.account || accounts.find(a => a.id === e.bankAccountId) : undefined;
    if (e.book === 'bank' && !acc) throw new Error(`${cfg.module}: select a ${cfg.module} bank account.`);
    const id = `${e.book === 'cash' ? cfg.cashPrefix : cfg.bankPrefix}-${uniqueSuffix()}`;
    const fundOwner = cfg.ownership ? e.fundOwner || acc?.ownership || cfg.defaultOwner : e.fundOwner;
    const entry: DeptBookEntry = {
      id, book: e.book, bankAccountId: acc?.id, bankName: acc?.bankName, date: e.date, amount: Math.round(e.amount * 100) / 100,
      direction: e.direction, classification: e.classification, sourceModule: cfg.module, fundOwner,
      sourceRecordId: e.loanId || e.expenseId || e.transferId || e.reference || id, partyName: e.party, enteredBy: userName,
      timestamp: new Date().toISOString(), runningBalance: 0, remarks: e.remarks, category: e.category, purpose: e.purpose,
      reference: e.reference, transferId: e.transferId, attachmentName: e.attachmentName, loanId: e.loanId, expenseId: e.expenseId,
      breakup: e.breakup, sourceKey: e.sourceKey, origin: e.origin, reversalOf: e.reversalOf, chit: e.chit, rental: e.rental,
    };
    // Second guard inside the updater: two posts of the same event in one tick still produce one entry.
    setEntries(prev => (prev.some(x => x.sourceKey === e.sourceKey) ? prev : [...prev, entry]));
    addAuditLog(
      `${cfg.auditPrefix}_${e.book === 'cash' ? 'CASH' : 'BANK'}_ENTRY`, cfg.module, e.book === 'cash' ? 'Cashbook' : 'Bankbook', id,
      `${e.category} · ${e.direction === 'receipt' ? 'receipt' : 'payment'} ₹${entry.amount.toLocaleString('en-IN')}${acc ? ` · ${acc.bankName}` : ''} · ${e.party}${e.loanId ? ` · loan ${e.loanId}` : ''}${e.expenseId ? ` · expense ${e.expenseId}` : ''}${e.transferId ? ` · ${e.transferId}` : ''}${fundOwner ? ` · owner ${fundOwner}` : ''}`,
      undefined, JSON.stringify({ amount: entry.amount, direction: e.direction, classification: e.classification, sourceKey: e.sourceKey, fundOwner })
    );
    return id;
  };

  const addDeptAccount: ERPContextType['addDeptAccount'] = (dept, data) => {
    const { accounts, setAccounts, cfg } = deptState(dept);
    const seq = Math.max(0, ...accounts.map(a => Number(a.id.replace(`${cfg.accountPrefix}-`, '')) || 0)) + 1;
    const acc: BankAccount = { ...data, id: `${cfg.accountPrefix}-${String(seq).padStart(2, '0')}`, currentBalance: data.openingBalance || 0 };
    setAccounts(prev => [...prev, acc]);
    addAuditLog(`${cfg.auditPrefix}_BANK_ACCOUNT_ADDED`, cfg.module, 'Bank Account', acc.id, `${acc.bankName} · ending ${acc.accountNumber.slice(-4)} · opening ₹${(data.openingBalance || 0).toLocaleString('en-IN')}`);
    return acc;
  };

  const reverseDeptEntry: ERPContextType['reverseDeptEntry'] = (dept, id, reason) => {
    const { entries, setEntries, cfg } = deptState(dept);
    if (userRole !== 'admin') return { ok: false, message: 'Reversals require the Administrator role.' };
    const target = entries.find(x => x.id === id);
    if (!target) return { ok: false, message: 'Entry not found.' };
    if (target.origin !== 'manual') return { ok: false, message: `This entry was posted by the ${target.origin} workflow. Correct it there.` };
    if (target.reversedBy || target.reversalOf) return { ok: false, message: 'This entry is already reversed or is itself a reversal.' };
    if (!reason.trim()) return { ok: false, message: 'Give a reason for the reversal.' };
    // A linked cash↔bank or bank↔bank movement is reversed as a pair.
    const legs = target.transferId ? entries.filter(x => x.transferId === target.transferId && !x.reversedBy && !x.reversalOf) : [target];
    const now = new Date().toISOString();
    const reversals: DeptBookEntry[] = legs.map(l => ({
      ...l, id: `${l.book === 'cash' ? cfg.cashPrefix : cfg.bankPrefix}-${uniqueSuffix()}`, direction: l.direction === 'receipt' ? 'payment' : 'receipt',
      date: now.slice(0, 10), timestamp: now, enteredBy: userName, reversalOf: l.id, reversedBy: undefined,
      sourceKey: `REV:${l.id}`, remarks: reason.trim(), purpose: `Reversal of ${l.id}: ${l.purpose || l.category || ''}`,
    }));
    const byLeg = new Map(legs.map((l, i) => [l.id, reversals[i].id]));
    setEntries(prev => [...prev.map(x => (byLeg.has(x.id) ? { ...x, reversedBy: byLeg.get(x.id) } : x)), ...reversals]);
    legs.forEach((l, i) => addAuditLog(`${cfg.auditPrefix}_ENTRY_REVERSED`, cfg.module, l.book === 'cash' ? 'Cashbook' : 'Bankbook', l.id, `Reversed by ${reversals[i].id}: ${reason.trim()}`, JSON.stringify({ amount: l.amount, direction: l.direction }), JSON.stringify({ reversal: reversals[i].id })));
    return { ok: true, id: reversals[0].id };
  };

  const updateDeptEntry: ERPContextType['updateDeptEntry'] = (dept, id, patch, reason) => {
    const { entries, setEntries, cfg } = deptState(dept);
    const entry = entries.find(x => x.id === id);
    if (!entry) return { ok: false, message: 'Entry not found.' };
    if (!reason.trim()) return { ok: false, message: 'Give a reason for the change.' };
    const before = Object.fromEntries(Object.keys(patch).map(k => [k, (entry as unknown as Record<string, unknown>)[k] ?? '']));
    setEntries(prev => prev.map(x => (x.id === id ? { ...x, ...patch, updatedBy: userName, updatedAt: new Date().toISOString() } : x)));
    addAuditLog(`${cfg.auditPrefix}_ENTRY_UPDATED`, cfg.module, entry.book === 'cash' ? 'Cashbook' : 'Bankbook', id, reason.trim(), JSON.stringify(before), JSON.stringify(patch));
    return { ok: true, id };
  };

  // Finance-named API kept for existing callers.
  const postFinanceEntry: ERPContextType['postFinanceEntry'] = e => postDeptEntry('finance', e);
  const addFinanceAccount: ERPContextType['addFinanceAccount'] = data => addDeptAccount('finance', data);
  const reverseFinanceEntry: ERPContextType['reverseFinanceEntry'] = (id, reason) => reverseDeptEntry('finance', id, reason);
  const updateFinanceEntry: ERPContextType['updateFinanceEntry'] = (id, patch, reason) => updateDeptEntry('finance', id, patch, reason);

  const updateLoan = (id: string, data: Partial<Loan>): boolean => {
    const existing = loans.find(l => l.id === id);
    if (!existing) return false;
    setLoans(prev => prev.map(l => l.id === id ? { ...l, ...data } : l));
    addAuditLog('EDIT_LOAN', loanModule(existing), 'Loan', id, `Updated parameters for Loan ${id}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const createChitScheme = (data: Omit<ChitScheme, 'id'>): ChitScheme => {
    const nextNum = chitSchemes.length + 1;
    const newId = `SCH-${String(nextNum).padStart(2, '0')}`;
    const nameVal = data.schemeName || data.name || 'New Chit Scheme';
    const newScheme: ChitScheme = {
      ...data,
      id: newId,
      name: nameVal,
      schemeName: nameVal,
      isDividendType: data.isDividendType ?? true,
      description: data.description || 'Standardized chit scheme blueprint',
      totalPoolValue: data.totalPoolValue || data.poolSize || 500000,
      monthlyInstallment: data.monthlyInstallment || data.monthlyBaseInstallment || 10000,
      durationMonths: data.durationMonths || 20,
      maxSubscribers: data.maxSubscribers || data.maxMembers || 20,
      foremanCommissionPercent: data.foremanCommissionPercent || data.commissionPercent || 5,
    };
    setChitSchemes(prev => [...prev, newScheme]);
    addAuditLog('CREATE_CHIT_SCHEME', 'Chit Fund', 'ChitScheme', newId, `Created Chit Scheme ${nameVal} (${newId})`);
    return newScheme;
  };

  const updateChitScheme = (id: string, data: Partial<ChitScheme>): boolean => {
    const existing = chitSchemes.find(s => s.id === id);
    if (!existing) return false;
    setChitSchemes(prev => prev.map(s => s.id === id ? { ...s, ...data } : s));
    addAuditLog('EDIT_CHIT_SCHEME', 'Chit Fund', 'ChitScheme', id, `Updated chit scheme ${existing.name || existing.schemeName}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const deleteChitScheme = (id: string): boolean => {
    const linkedGroup = chitGroups.find(g => g.schemeId === id);
    if (linkedGroup) {
      alert(`Cannot delete scheme: Linked Chit Group (${linkedGroup.id}) exists under this scheme.`);
      return false;
    }
    setChitSchemes(prev => prev.filter(s => s.id !== id));
    addAuditLog('DELETE_CHIT_SCHEME', 'Chit Fund', 'ChitScheme', id, `Deleted Chit Scheme ${id}`);
    return true;
  };

  const updateChitGroup = (id: string, data: Partial<ChitGroup>): boolean => {
    const existing = chitGroups.find(g => g.id === id);
    if (!existing) return false;
    setChitGroups(prev => prev.map(g => g.id === id ? { ...g, ...data } : g));
    addAuditLog('EDIT_CHIT_GROUP', 'Chit Fund', 'ChitGroup', id, `Updated chit group ${id}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const updateParentProperty = (id: string, data: Partial<ParentProperty>): boolean => {
    const existing = parentProperties.find(p => p.id === id);
    if (!existing) return false;
    setParentProperties(prev => prev.map(p => p.id === id ? { ...p, ...data } : p));
    addAuditLog('EDIT_PARENT_PROPERTY', 'Rental', 'ParentProperty', id, `Updated parent property ${existing.name}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const updateChildProperty = (id: string, data: Partial<ChildProperty>): boolean => {
    const existing = childProperties.find(c => c.id === id);
    if (!existing) return false;
    setChildProperties(prev => prev.map(c => c.id === id ? { ...c, ...data } : c));
    addAuditLog('EDIT_CHILD_UNIT', 'Rental', 'ChildProperty', id, `Updated unit ${existing.unitNumber}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const updateRentalAgreement = (id: string, data: Partial<RentalAgreement>): boolean => {
    const existing = rentalAgreements.find(a => a.id === id);
    if (!existing) return false;
    setRentalAgreements(prev => prev.map(a => a.id === id ? { ...a, ...data } : a));
    addAuditLog('EDIT_RENTAL_AGREEMENT', 'Rental', 'RentalAgreement', id, `Updated lease agreement ${id}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const updateExpenseCategory = (id: string, name: string): boolean => {
    const existing = expenseCategories.find(c => c.id === id);
    if (!existing) return false;
    setExpenseCategories(prev => prev.map(c => c.id === id ? { ...c, name } : c));
    addAuditLog('EDIT_EXPENSE_CATEGORY', 'Expense', 'ExpenseCategory', id, `Renamed expense category to ${name}`, JSON.stringify(existing), JSON.stringify({ ...existing, name }));
    return true;
  };

  const updateInvestment = (id: string, data: Partial<InvestmentRecord>): boolean => {
    const existing = investments.find(inv => inv.id === id);
    if (!existing) return false;
    setInvestments(prev => prev.map(inv => inv.id === id ? { ...inv, ...data } : inv));
    addAuditLog('EDIT_INVESTMENT', 'Investment', 'InvestmentRecord', id, `Updated investment ${existing.name}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const updateReceivable = (id: string, data: Partial<ReceivableItem>): boolean => {
    const existing = receivables.find(r => r.id === id);
    if (!existing) return false;
    setReceivables(prev => prev.map(r => r.id === id ? { ...r, ...data } : r));
    addAuditLog('EDIT_RECEIVABLE', 'Receivables & Payables', 'Receivable', id, `Updated receivable ${id}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  const updatePayable = (id: string, data: Partial<PayableItem>): boolean => {
    const existing = payables.find(p => p.id === id);
    if (!existing) return false;
    setPayables(prev => prev.map(p => p.id === id ? { ...p, ...data } : p));
    addAuditLog('EDIT_PAYABLE', 'Receivables & Payables', 'Payable', id, `Updated payable ${id}`, JSON.stringify(existing), JSON.stringify({ ...existing, ...data }));
    return true;
  };

  // =========================================================================
  // MODULE 1: FINANCE MANAGEMENT
  // =========================================================================
  const createLoanApplication = (data: Partial<Loan>): Loan => {
    const personal = data.book === 'personal';
    const bookLoans = loans.filter(l => (l.book === 'personal') === personal);
    // Company numbering is unchanged; Personal Finance keeps its own PFL-<year>-<seq> sequence.
    const pflPrefix = `PFL-${new Date().getFullYear()}-`;
    const newId = personal
      ? `${pflPrefix}${String(Math.max(0, ...bookLoans.filter(l => l.id.startsWith(pflPrefix)).map(l => Number(l.id.slice(pflPrefix.length)) || 0)) + 1).padStart(4, '0')}`
      : `LN-2026-${String(bookLoans.length + 1).padStart(3, '0')}`;
    const borrower = data.profileId ? profiles.find(p => p.id === data.profileId) : profiles[0];
    const coBorrower = data.coBorrowerProfileId ? profiles.find(p => p.id === data.coBorrowerProfileId) : undefined;
    const guarantor1 = data.guarantor1ProfileId ? profiles.find(p => p.id === data.guarantor1ProfileId) : undefined;
    const guarantor2 = data.guarantor2ProfileId ? profiles.find(p => p.id === data.guarantor2ProfileId) : undefined;

    const newLoan: Loan = {
      id: newId,
      ...(personal ? { book: 'personal' as const } : {}),
      profileId: data.profileId || profiles[0].id,
      borrowerProfileId: data.profileId || profiles[0].id,
      guarantor1ProfileId: data.guarantor1ProfileId,
      guarantor2ProfileId: data.guarantor2ProfileId,
      coBorrowerProfileId: data.coBorrowerProfileId,
      borrowerSnapshot: data.borrowerSnapshot || (borrower ? { ...borrower } : undefined),
      coBorrowerSnapshot: data.coBorrowerSnapshot || (coBorrower ? { ...coBorrower } : undefined),
      guarantor1Snapshot: data.guarantor1Snapshot || (guarantor1 ? { ...guarantor1 } : undefined),
      guarantor2Snapshot: data.guarantor2Snapshot || (guarantor2 ? { ...guarantor2 } : undefined),
      principalAmount: data.principalAmount || 100000,
      deductedAmount: data.deductedAmount || 0,
      manualPenalty: data.manualPenalty || 0,
      pendingPrincipal: Math.max(0, (data.principalAmount || 100000) - (data.deductedAmount || 0)),
      collateralDetails: data.collateralDetails || 'Promissory Note',
      collateralItems: data.collateralItems || [],
      repaymentTerms: data.repaymentTerms || 'Monthly interest collection on pending principal.',
      collectionFrequency: data.collectionFrequency || 'monthly',
      firstCollectionDate: data.firstCollectionDate || new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      officialInterestRate: data.officialInterestRate || 12.0,
      officialInterestFrequency: data.officialInterestFrequency || 'annual',
      nonAccountedInterestRate: data.nonAccountedInterestRate || 6.0,
      nonAccountedInterestFrequency: data.nonAccountedInterestFrequency || 'annual',
      natureOfFacilities: data.natureOfFacilities || 'Term Loan / Hypothecation',
      purposeOfLoan: data.purposeOfLoan || 'Business Expansion & Working Capital',
      sourcesOfRepayment: data.sourcesOfRepayment || 'Business Cash Flows & Receivables',
      applicationPlace: data.applicationPlace || 'Bangalore',
      applicationDate: data.applicationDate || new Date().toISOString().slice(0, 10),
      status: 'pending_approval',
      createdBy: userName,
      createdAt: new Date().toISOString(),
      topUpHistory: [],
      totalOfficialInterestCollected: 0,
      totalNonAccountedInterestCollected: 0,
      totalPrincipalCollected: 0,
      totalPenaltyCollected: 0,
    };
    setLoans(prev => [newLoan, ...prev]);

    // Auto-register loan application form in Document Repository
    const newDoc: DocumentItem = {
      id: `DOC-${Date.now().toString().slice(-6)}`,
      fileName: `Loan_Application_${newId}.pdf`,
      docType: 'loan_agreement',
      module: loanModule(newLoan),
      entityId: newId,
      entityType: 'loan',
      partyProfileId: newLoan.profileId,
      fileSize: '245 KB',
      uploadedBy: userName,
      uploadedAt: new Date().toISOString(),
    };
    setDocuments(prev => [newDoc, ...prev]);

    addAuditLog('SUBMIT_LOAN_APPLICATION', loanModule(newLoan), 'Loan', newId, `Submitted loan application for ₹${newLoan.principalAmount.toLocaleString('en-IN')} for review.`);
    sendNotification('New Loan Application Submitted', `Loan ${newId} submitted by ${userName} for ₹${newLoan.principalAmount.toLocaleString('en-IN')}`, loanModule(newLoan), 'approval_required');
    return newLoan;
  };

  const sanctionLoan = (loanId: string, remarks: string): boolean => {
    if (userRole !== 'admin') {
      alert('Role Enforcement: Only an Administrator can approve and sanction loans.');
      return false;
    }
    const loan = loans.find(l => l.id === loanId);
    if (!loan) return false;

    setLoans(prev => prev.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          status: 'active',
          approvedBy: userName,
          approvalDate: new Date().toISOString(),
          approvalRemarks: remarks,
        };
      }
      return l;
    }));

    addAuditLog('SANCTION_LOAN', loanModule(loan), 'Loan', loanId, `Administrator sanctioned loan ${loanId} with remarks: ${remarks}`);
    sendNotification('Loan Sanctioned & Activated', `Loan ${loanId} for ₹${loan.principalAmount.toLocaleString('en-IN')} is approved. Ready for disbursement.`, loanModule(loan), 'action_completed');
    return true;
  };

  const rejectLoan = (loanId: string, remarks: string): boolean => {
    if (userRole !== 'admin') {
      alert('Role Enforcement: Only an Administrator can reject loans.');
      return false;
    }
    const loan = loans.find(l => l.id === loanId);
    setLoans(prev => prev.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          status: 'closed',
          approvalRemarks: `REJECTED: ${remarks}`,
          closureDate: new Date().toISOString().slice(0, 10),
          closedBy: userName,
        };
      }
      return l;
    }));
    addAuditLog('REJECT_LOAN', loanModule(loan), 'Loan', loanId, `Loan ${loanId} rejected: ${remarks}`);
    return true;
  };

  const disburseLoan = (loanId: string, mode: PaymentMode, bankAccountId?: string): boolean => {
    const loan = loans.find(l => l.id === loanId);
    if (!loan || loan.status !== 'active') return false;
    // A loan's principal is disbursed once; repeat clicks must not post again.
    if ((loan.book === 'personal' ? personalEntries : financeEntries).some(e => e.sourceKey === `DISB:${loan.id}`)) return false;

    postLoanTransaction(loan, {
      amount: loan.principalAmount,
      direction: 'payment',
      mode,
      bankAccountId,
      classification: 'accounted',
      sourceRecordId: loan.id,
      partyName: getProfileById(loan.profileId)?.name || 'Borrower',
      description: `Principal disbursement for Loan ${loan.id}`,
    }, { category: 'Loan Disbursement', sourceKey: `DISB:${loan.id}` });

    setLoans(prev => prev.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          disbursementDate: new Date().toISOString().slice(0, 10),
          disbursementMode: mode,
          disbursingBankId: bankAccountId,
        };
      }
      return l;
    }));

    addAuditLog('DISBURSE_LOAN', loanModule(loan), 'Loan', loanId, `Disbursed ₹${loan.principalAmount.toLocaleString('en-IN')} via ${mode.toUpperCase()}`);
    sendNotification('Loan Principal Disbursed', `Loan ${loanId} disbursement completed via ${mode.toUpperCase()}`, loanModule(loan), 'payment_confirmation');
    return true;
  };

  const collectLoanPayment = (
    loanId: string,
    payload: {
      principal: number;
      officialInterest: number;
      nonAccountedInterest: number;
      penalty: number;
      otherCharges: number;
      mode: PaymentMode;
      bankAccountId?: string;
      remarks?: string;
    }
  ): string => {
    const loan = loans.find(l => l.id === loanId);
    if (!loan) throw new Error('Loan not found');

    const totalAmount = payload.principal + payload.officialInterest + payload.nonAccountedInterest + payload.penalty + payload.otherCharges;
    const receiptNum = `${masterData.receiptPrefix}${Date.now().toString().slice(-6)}`;
    const partyName = getProfileById(loan.profileId)?.name || 'Borrower';

    // Post Accounted portion to CTE (Principal + Official Interest + Penalty + Other)
    const accountedPortion = payload.principal + payload.officialInterest + payload.penalty + payload.otherCharges;
    if (accountedPortion > 0) {
      postLoanTransaction(loan, {
        amount: accountedPortion,
        direction: 'receipt',
        mode: payload.mode,
        bankAccountId: payload.bankAccountId,
        classification: 'accounted',
        sourceRecordId: loan.id,
        partyName,
        description: `Loan ${loan.id} collection (Principal: ₹${payload.principal}, Off. Int: ₹${payload.officialInterest})`,
        remarks: payload.remarks,
      }, {
        category: 'Loan Collection', sourceKey: `COL:${loan.id}:${receiptNum}:A`,
        breakup: { principal: payload.principal, officialInterest: payload.officialInterest, penalty: payload.penalty, other: payload.otherCharges },
      });
    }

    // Post Non-Accounted portion to CTE separately! (Never merged into accounted figure)
    if (payload.nonAccountedInterest > 0) {
      postLoanTransaction(loan, {
        amount: payload.nonAccountedInterest,
        direction: 'receipt',
        mode: payload.mode,
        bankAccountId: payload.bankAccountId,
        classification: 'non_accounted',
        sourceRecordId: loan.id,
        partyName,
        description: `Loan ${loan.id} operational interest (Non-Accounted: ₹${payload.nonAccountedInterest})`,
        remarks: payload.remarks,
      }, { category: 'Loan Collection', sourceKey: `COL:${loan.id}:${receiptNum}:N`, breakup: { operationalInterest: payload.nonAccountedInterest } });
    }

    // Dynamic Recalculation on pending principal
    const newPendingPrincipal = Math.max(0, loan.pendingPrincipal - payload.principal);

    setLoans(prev => prev.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          pendingPrincipal: newPendingPrincipal,
          totalPrincipalCollected: l.totalPrincipalCollected + payload.principal,
          totalOfficialInterestCollected: l.totalOfficialInterestCollected + payload.officialInterest,
          totalNonAccountedInterestCollected: l.totalNonAccountedInterestCollected + payload.nonAccountedInterest,
          totalPenaltyCollected: l.totalPenaltyCollected + payload.penalty,
          lastPaymentDate: new Date().toISOString().slice(0, 10),
          // Rule BR-011: Zero balance does NOT auto close! Remains Active until Admin closes explicitly.
        };
      }
      return l;
    }));

    addAuditLog(
      'RECORD_LOAN_COLLECTION',
      'Finance',
      'Loan',
      loan.id,
      `Recorded collection ₹${totalAmount.toLocaleString('en-IN')} (Receipt ${receiptNum}). Pending principal reduced from ₹${loan.pendingPrincipal.toLocaleString('en-IN')} to ₹${newPendingPrincipal.toLocaleString('en-IN')}.`
    );

    sendNotification(
      'Payment Received & Receipt Generated',
      `Payment of ₹${totalAmount.toLocaleString('en-IN')} collected for Loan ${loan.id}. Receipt #${receiptNum} issued to ${partyName}.`,
      'Finance',
      'payment_confirmation'
    );

    return receiptNum;
  };

  const topUpLoan = (loanId: string, amount: number, mode: PaymentMode, bankAccountId?: string, remarks?: string): boolean => {
    const loan = loans.find(l => l.id === loanId);
    if (!loan || loan.status !== 'active') return false;

    const topUpId = `TU-${Date.now().toString().slice(-6)}`;
    // Post disbursement under SAME loan ID (Rule BR-012)
    postLoanTransaction(loan, {
      amount,
      direction: 'payment',
      mode,
      bankAccountId,
      classification: 'accounted',
      sourceRecordId: loan.id,
      partyName: getProfileById(loan.profileId)?.name || 'Borrower',
      description: `Loan Top-Up additional principal under same Loan ID ${loan.id}`,
      remarks,
    }, { category: 'Loan Top-Up Disbursement', sourceKey: `TOPUP:${loan.id}:${topUpId}` });

    const topUpItem: TopUpEntry = {
      id: topUpId,
      loanId,
      amount,
      date: new Date().toISOString().slice(0, 10),
      approvedBy: userName,
      disbursementMode: mode,
      disbursingBankId: bankAccountId,
      remarks: remarks || 'Top-up principal sanctioned',
    };

    setLoans(prev => prev.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          principalAmount: l.principalAmount + amount,
          pendingPrincipal: l.pendingPrincipal + amount,
          topUpHistory: [...l.topUpHistory, topUpItem],
        };
      }
      return l;
    }));

    addAuditLog('TOP_UP_LOAN', loanModule(loan), 'Loan', loanId, `Top-up of ₹${amount.toLocaleString('en-IN')} added under SAME Loan ID ${loanId}`);
    return true;
  };

  const closeLoan = (loanId: string): boolean => {
    if (userRole !== 'admin') {
      alert('Role Enforcement: Loan closure is restricted to Administrator only.');
      return false;
    }
    const loan = loans.find(l => l.id === loanId);
    setLoans(prev => prev.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          status: 'closed',
          closureDate: new Date().toISOString().slice(0, 10),
          closedBy: userName,
        };
      }
      return l;
    }));
    addAuditLog('CLOSE_LOAN', loanModule(loan), 'Loan', loanId, `Administrator closed loan ${loanId}. Record archived.`);
    return true;
  };

  // =========================================================================
  // MODULE 2: CHIT FUND MANAGEMENT
  // =========================================================================
  const createChitGroup = (data: Partial<ChitGroup>): ChitGroup => {
    const nextNum = chitGroups.length + 1;
    const newId = `CG-2026-${String(nextNum).padStart(2, '0')}`;
    const newGroup: ChitGroup = {
      id: newId,
      schemeId: data.schemeId || chitSchemes[0].id,
      schemeName: chitSchemes.find(s => s.id === data.schemeId)?.name || chitSchemes[0].name,
      startDate: data.startDate || new Date().toISOString().slice(0, 10),
      durationMonths: data.durationMonths || 20,
      monthlyInstallment: data.monthlyInstallment || 10000,
      currentInstallmentAmount: data.monthlyInstallment || 10000,
      collectionFrequency: 'monthly',
      memberCapacity: data.memberCapacity || 20,
      enrolledMembersCount: 0,
      penaltyPercentage: data.penaltyPercentage || 2.0,
      dividendStructureDescription: data.dividendStructureDescription || 'Auction discount pool divided equally among non-prized members.',
      status: 'pending_approval',
      currentCycle: 1,
    };
    setChitGroups(prev => [newGroup, ...prev]);
    addAuditLog('CREATE_CHIT_GROUP', 'Chit Fund', 'ChitGroup', newId, `Configured new Chit Group ${newId}`);
    return newGroup;
  };

  const activateChitGroup = (groupId: string): boolean => {
    if (userRole !== 'admin') {
      alert('Role Enforcement: Chit Scheme/Group activation requires Administrator approval.');
      return false;
    }
    setChitGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        return { ...g, status: 'active', approvedBy: userName };
      }
      return g;
    }));
    addAuditLog('ACTIVATE_CHIT_GROUP', 'Chit Fund', 'ChitGroup', groupId, `Administrator approved and activated Chit Group ${groupId}`);
    return true;
  };

  const enrollChitMember = (groupId: string, profileId: string): boolean => {
    const group = chitGroups.find(g => g.id === groupId);
    if (!group) return false;
    if (group.enrolledMembersCount >= group.memberCapacity) {
      alert('Capacity Exceeded: This chit group is already at maximum capacity.');
      return false;
    }
    const alreadyEnrolled = chitMembers.some(m => m.groupId === groupId && m.profileId === profileId);
    if (alreadyEnrolled) {
      alert('Member Already Enrolled: This profile is already a member of this chit group.');
      return false;
    }

    const newMember: ChitMember = {
      id: `CM-${Date.now().toString().slice(-6)}`,
      groupId,
      profileId,
      joinDate: new Date().toISOString().slice(0, 10),
      isKycVerified: true,
      totalPaid: 0,
      pendingDue: group.currentInstallmentAmount,
      penaltyDue: 0,
      hasWonAuction: false,
    };

    setChitMembers(prev => [...prev, newMember]);
    setChitGroups(prev => prev.map(g => g.id === groupId ? { ...g, enrolledMembersCount: g.enrolledMembersCount + 1 } : g));

    const memberName = getProfileById(profileId)?.name || profileId;
    addAuditLog('ENROLL_CHIT_MEMBER', 'Chit Fund', 'ChitMember', newMember.id, `Enrolled member ${memberName} (${profileId}) in Chit Group ${groupId}`);
    return true;
  };

  const collectChitInstallment = (
    memberId: string,
    amount: number,
    penalty: number,
    mode: PaymentMode,
    bankAccountId?: string
  ): string => {
    const member = chitMembers.find(m => m.id === memberId);
    if (!member) throw new Error('Member not found');
    const group = chitGroups.find(g => g.id === member.groupId);
    const receiptNum = `${masterData.receiptPrefix}${Date.now().toString().slice(-6)}`;
    const partyName = getProfileById(member.profileId)?.name || 'Chit Member';

    // Post to CTE
    postCentralTransaction({
      amount: amount + penalty,
      direction: 'receipt',
      mode,
      bankAccountId,
      classification: 'accounted',
      sourceModule: 'Chit Fund',
      sourceRecordId: member.groupId,
      partyName,
      description: `Chit Group ${member.groupId} Cycle ${group?.currentCycle || 1} installment (Base: ₹${amount}, Penalty: ₹${penalty})`,
    });

    setChitMembers(prev => prev.map(m => {
      if (m.id === memberId) {
        return {
          ...m,
          totalPaid: m.totalPaid + amount,
          pendingDue: Math.max(0, m.pendingDue - amount),
          penaltyDue: Math.max(0, m.penaltyDue - penalty),
        };
      }
      return m;
    }));

    addAuditLog('COLLECT_CHIT_INSTALLMENT', 'Chit Fund', 'ChitMember', memberId, `Collected ₹${(amount + penalty).toLocaleString('en-IN')} from ${partyName} for Chit Group ${member.groupId}`);
    return receiptNum;
  };

  const recordAuctionWinner = (
    groupId: string,
    winnerProfileId: string,
    bidPrize: number,
    mode: PaymentMode,
    bankAccountId?: string
  ): boolean => {
    const group = chitGroups.find(g => g.id === groupId);
    if (!group) return false;

    const winnerName = getProfileById(winnerProfileId)?.name || 'Auction Winner';
    const totalPool = group.monthlyInstallment * group.memberCapacity;
    const bidDiscount = totalPool - bidPrize;
    const foremanCommission = totalPool * 0.05; // 5% standard commission
    const dividendPool = Math.max(0, bidDiscount - foremanCommission);
    const nonPrizedCount = Math.max(1, group.memberCapacity - group.currentCycle);
    const dividendPerMember = Math.floor(dividendPool / nonPrizedCount);
    const calculatedNextCollection = Math.max(0, group.monthlyInstallment - dividendPerMember);

    // 1. Post Prize Disbursement via CTE
    postCentralTransaction({
      amount: bidPrize,
      direction: 'payment',
      mode,
      bankAccountId,
      classification: 'accounted',
      sourceModule: 'Chit Fund',
      sourceRecordId: groupId,
      partyName: winnerName,
      description: `Chit Prize Disbursement for Group ${groupId} Cycle ${group.currentCycle}`,
    });

    // 2. Record Auction
    const newAuction: AuctionRecord = {
      id: `AUC-${Date.now().toString().slice(-6)}`,
      groupId,
      cycleNumber: group.currentCycle,
      auctionDate: new Date().toISOString().slice(0, 10),
      winnerProfileId,
      winnerName,
      bidPrizeAmount: bidPrize,
      disbursementMode: mode,
      disbursingBankId: bankAccountId,
      calculatedNextCollection,
      dividendPerMember,
      announcedAt: new Date().toISOString(),
      enteredBy: userName,
    };
    setAuctionRecords(prev => [newAuction, ...prev]);

    // 3. Update Group's currentInstallmentAmount and increment cycle
    setChitGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        return {
          ...g,
          currentInstallmentAmount: calculatedNextCollection,
          currentCycle: g.currentCycle + 1,
        };
      }
      return g;
    }));

    // 4. Update winner status and next cycle dues for members
    setChitMembers(prev => prev.map(m => {
      if (m.groupId === groupId) {
        if (m.profileId === winnerProfileId) {
          return {
            ...m,
            hasWonAuction: true,
            wonCycle: group.currentCycle,
            prizeAmountWon: bidPrize,
            pendingDue: calculatedNextCollection,
          };
        }
        return {
          ...m,
          pendingDue: calculatedNextCollection,
        };
      }
      return m;
    }));

    addAuditLog(
      'RECORD_AUCTION_WINNER',
      'Chit Fund',
      'ChitGroup',
      groupId,
      `Auction Cycle ${group.currentCycle}: ${winnerName} won prize ₹${bidPrize.toLocaleString('en-IN')}. Next collection amount auto-recalculated to ₹${calculatedNextCollection.toLocaleString('en-IN')} (Dividend ₹${dividendPerMember}/member).`
    );

    sendNotification(
      'Chit Auction Winner Declared',
      `Chit Group ${groupId}: ${winnerName} won Cycle ${group.currentCycle} with prize ₹${bidPrize.toLocaleString('en-IN')}. Next month due reduced to ₹${calculatedNextCollection.toLocaleString('en-IN')}.`,
      'Chit Fund',
      'action_completed'
    );

    return true;
  };

  const closeChitGroup = (groupId: string): boolean => {
    if (userRole !== 'admin') {
      alert('Role Enforcement: Chit Scheme closure requires Administrator role.');
      return false;
    }
    setChitGroups(prev => prev.map(g => g.id === groupId ? { ...g, status: 'closed' } : g));
    addAuditLog('CLOSE_CHIT_GROUP', 'Chit Fund', 'ChitGroup', groupId, `Administrator closed and settled Chit Group ${groupId}`);
    return true;
  };

  // =========================================================================
  // MODULE 3: RENTAL MANAGEMENT
  // =========================================================================
  const nextSequence = (ids: string[]) =>
    ids.reduce((max, id) => Math.max(max, parseInt(id.split('-').pop() || '0', 10) || 0), 0) + 1;

  const createParentProperty = (data: Partial<ParentProperty>): ParentProperty => {
    const nextNum = nextSequence(parentProperties.map(p => p.id));
    const newId = `PROP-P-${String(nextNum).padStart(2, '0')}`;
    const newProp: ParentProperty = {
      id: newId,
      name: data.name || `Dhavanam Commercial Complex ${nextNum}`,
      address: data.address || 'Commercial District, Bangalore',
      propertyType: data.propertyType || 'commercial',
      ownership: data.ownership || 'Dhavanam Group (100% Direct)',
      description: data.description,
      totalUnits: 0,
      occupiedUnits: 0,
      vacantUnits: 0,
      expectedMonthlyRent: 0,
      totalOutstanding: 0,
    };
    setParentProperties(prev => [...prev, newProp]);
    addAuditLog('CREATE_PARENT_PROPERTY', 'Rental', 'ParentProperty', newId, `Added parent property ${newProp.name} (${newId})`);
    return newProp;
  };

  const deleteParentProperty = (id: string): boolean => {
    const linkedUnits = childProperties.filter(c => c.parentPropertyId === id);
    if (linkedUnits.length > 0) {
      alert(`Cannot delete parent property: ${linkedUnits.length} child unit(s) are attached to this parent property.`);
      return false;
    }
    setParentProperties(prev => prev.filter(p => p.id !== id));
    addAuditLog('DELETE_PARENT_PROPERTY', 'Rental', 'ParentProperty', id, `Deleted parent property ${id}`);
    return true;
  };

  const createProperty = (data: Partial<ChildProperty>) => {
    const nextNum = nextSequence(childProperties.map(c => c.id));
    const newId = `PROP-C-${String(nextNum).padStart(2, '0')}`;
    const parentId = data.parentPropertyId || parentProperties[0]?.id || 'PROP-P-01';
    const parentName = parentProperties.find(p => p.id === parentId)?.name || 'Parent Property';
    const newProp: ChildProperty = {
      id: newId,
      parentPropertyId: parentId,
      parentPropertyName: parentName,
      unitNumber: data.unitNumber || `Unit ${nextNum}`,
      propertyType: data.propertyType || 'residential',
      floor: data.floor || '1st Floor',
      description: data.description,
      amenities: data.amenities || ['Power Backup', 'Security'],
      status: data.status === 'maintenance' ? 'maintenance' : 'vacant',
      rentAmount: data.rentAmount ?? 0,
      maintenanceAmount: data.maintenanceAmount ?? 2000,
      vacancyDays: 0,
    };
    setChildProperties(prev => [...prev, newProp]);

    // Recalculate parent property roll-ups dynamically
    setParentProperties(prev => prev.map(parent => {
      if (parent.id === newProp.parentPropertyId) {
        return {
          ...parent,
          totalUnits: parent.totalUnits + 1,
          vacantUnits: parent.vacantUnits + 1,
          expectedMonthlyRent: parent.expectedMonthlyRent + newProp.rentAmount,
        };
      }
      return parent;
    }));

    addAuditLog('CREATE_PROPERTY', 'Rental', 'Property', newId, `Added child property ${newProp.unitNumber} to ${newProp.parentPropertyName}`);
  };

  const deleteChildProperty = (id: string): boolean => {
    const activeAgreement = rentalAgreements.find(a => a.childPropertyId === id && a.status === 'active');
    if (activeAgreement) {
      alert(`Cannot delete unit: An active lease agreement (${activeAgreement.id}) exists for this unit.`);
      return false;
    }
    const targetUnit = childProperties.find(c => c.id === id);
    if (targetUnit?.parentPropertyId) {
      setParentProperties(prev => prev.map(p => {
        if (p.id === targetUnit.parentPropertyId) {
          return {
            ...p,
            totalUnits: Math.max(0, p.totalUnits - 1),
            vacantUnits: targetUnit.status === 'vacant' ? Math.max(0, p.vacantUnits - 1) : p.vacantUnits,
            occupiedUnits: targetUnit.status === 'occupied' ? Math.max(0, p.occupiedUnits - 1) : p.occupiedUnits,
            expectedMonthlyRent: Math.max(0, p.expectedMonthlyRent - (targetUnit.rentAmount || 0)),
          };
        }
        return p;
      }));
    }
    setChildProperties(prev => prev.filter(c => c.id !== id));
    addAuditLog('DELETE_CHILD_PROPERTY', 'Rental', 'ChildProperty', id, `Deleted unit ${id}`);
    return true;
  };

  const reviseRent = (agreementId: string, newRentAmount: number, newMaintenanceAmount?: number): boolean => {
    const agreement = rentalAgreements.find(a => a.id === agreementId);
    if (!agreement) return false;
    const oldRent = agreement.rentAmount;
    setRentalAgreements(prev => prev.map(a => {
      if (a.id === agreementId) {
        return {
          ...a,
          rentAmount: newRentAmount,
          maintenanceAmount: newMaintenanceAmount !== undefined ? newMaintenanceAmount : a.maintenanceAmount,
        };
      }
      return a;
    }));
    setChildProperties(prev => prev.map(cp => {
      if (cp.id === agreement.childPropertyId) {
        return {
          ...cp,
          rentAmount: newRentAmount,
          standardRent: newRentAmount,
          maintenanceAmount: newMaintenanceAmount !== undefined ? newMaintenanceAmount : cp.maintenanceAmount,
        };
      }
      return cp;
    }));
    addAuditLog('REVISE_RENT', 'Rental', 'Agreement', agreementId, `Revised rent for Lease ${agreementId}: Rent ₹${oldRent} -> ₹${newRentAmount}`);
    return true;
  };

  const renewLease = (agreementId: string, newEndDate: string, newRentAmount?: number): boolean => {
    const agreement = rentalAgreements.find(a => a.id === agreementId);
    if (!agreement) return false;
    const oldEndDate = agreement.endDate;
    setRentalAgreements(prev => prev.map(a => {
      if (a.id === agreementId) {
        return {
          ...a,
          endDate: newEndDate,
          rentAmount: newRentAmount !== undefined ? newRentAmount : a.rentAmount,
          status: 'active',
        };
      }
      return a;
    }));
    addAuditLog('RENEW_LEASE', 'Rental', 'Agreement', agreementId, `Renewed Lease ${agreementId}: End Date extended from ${oldEndDate} to ${newEndDate}`);
    return true;
  };

  const createRentalAgreement = (data: Omit<RentalAgreement, 'id' | 'status'>) => {
    const newId = `AGR-2026-${String(rentalAgreements.length + 1).padStart(2, '0')}`;
    const newAgreement: RentalAgreement = {
      ...data,
      id: newId,
      status: 'active',
    };
    setRentalAgreements(prev => [...prev, newAgreement]);

    // Automatically set child property to Occupied (Rule BR-020)
    setChildProperties(prev => prev.map(cp => {
      if (cp.id === data.childPropertyId) {
        return {
          ...cp,
          status: 'occupied',
          currentTenantProfileId: data.tenantProfileId,
          vacancyDays: 0,
        };
      }
      return cp;
    }));

    // Update parent property roll-up
    const child = childProperties.find(c => c.id === data.childPropertyId);
    if (child?.parentPropertyId) {
      setParentProperties(prev => prev.map(p => {
        if (p.id === child.parentPropertyId) {
          return {
            ...p,
            occupiedUnits: p.occupiedUnits + 1,
            vacantUnits: Math.max(0, p.vacantUnits - 1),
          };
        }
        return p;
      }));
    }

    addAuditLog('CREATE_RENTAL_AGREEMENT', 'Rental', 'Agreement', newId, `Created rental agreement ${newId} for tenant ${data.tenantProfileId}`);
  };

  /**
   * Rental money posts to the Rental Cashbook / Bankbook (the payment mode picks the book), never to Central.
   * Deposits, advance and refunds keep their own categories so they are never read as rental income.
   */
  const rentalBankOk = (id?: string) => rentalAccountsRaw.some(a => a.id === id && a.status === 'active');
  const postRental = (e: Omit<FinanceEntryInput, 'origin' | 'classification'> & { classification?: FinanceEntryInput['classification'] }) =>
    postDeptEntry('rental', { classification: 'accounted', ...e, origin: 'rental' });
  const rentalRef = (agreement: RentalAgreement, extra?: DeptBookEntry['rental']): DeptBookEntry['rental'] => ({
    parentPropertyId: childProperties.find(c => c.id === agreement.childPropertyId)?.parentPropertyId,
    childPropertyId: agreement.childPropertyId, agreementId: agreement.id, tenantProfileId: agreement.tenantProfileId, ...extra,
  });

  const collectRent = (
    agreementId: string,
    rentAmount: number,
    maintenanceAmount: number,
    mode: PaymentMode,
    bankAccountId?: string
  ): string => {
    const agreement = rentalAgreements.find(a => a.id === agreementId);
    if (!agreement) throw new Error('Rental agreement not found');

    const totalAmount = rentAmount + maintenanceAmount;
    const receiptNum = `${masterData.receiptPrefix}${Date.now().toString().slice(-6)}`;
    const partyName = getProfileById(agreement.tenantProfileId)?.name || 'Tenant';

    if (mode === 'bank' && !rentalBankOk(bankAccountId)) throw new Error('Rental: select a Rental bank account.');
    postRental({
      book: mode === 'bank' ? 'bank' : 'cash', bankAccountId: mode === 'bank' ? bankAccountId : undefined, direction: 'receipt', amount: totalAmount,
      date: new Date().toISOString().slice(0, 10), category: 'Rent Received', party: partyName,
      purpose: `Rent & maintenance for ${agreementId} (rent ₹${rentAmount}, maintenance ₹${maintenanceAmount})`,
      sourceKey: `RENT:${receiptNum}`, rental: rentalRef(agreement, { receiptNumber: receiptNum, period: new Date().toISOString().slice(0, 7) }),
    });

    const newCollection: RentCollection = {
      id: `RC-${Date.now().toString().slice(-6)}`,
      agreementId,
      childPropertyId: agreement.childPropertyId,
      tenantProfileId: agreement.tenantProfileId,
      collectionType: agreement.collectionType,
      rentAmount,
      maintenanceAmount,
      totalAmount,
      paymentMode: mode,
      bankAccountId,
      date: new Date().toISOString().slice(0, 10),
      receiptNumber: receiptNum,
      collectedBy: userName,
      timestamp: new Date().toISOString(),
    };
    setRentCollections(prev => [newCollection, ...prev]);

    addAuditLog('COLLECT_RENT', 'Rental', 'Collection', newCollection.id, `Collected ₹${totalAmount.toLocaleString('en-IN')} rent from ${partyName}`);
    return receiptNum;
  };

  const closeLease = (agreementId: string) => {
    const agreement = rentalAgreements.find(a => a.id === agreementId);
    if (!agreement) return;

    setRentalAgreements(prev => prev.map(a => a.id === agreementId ? { ...a, status: 'terminated' } : a));

    // Reset child property to Vacant (Rule BR-020)
    setChildProperties(prev => prev.map(cp => {
      if (cp.id === agreement.childPropertyId) {
        return {
          ...cp,
          status: 'vacant',
          currentTenantProfileId: undefined,
          vacancyDays: 1,
        };
      }
      return cp;
    }));

    // Update parent property roll-up
    const child = childProperties.find(c => c.id === agreement.childPropertyId);
    if (child?.parentPropertyId) {
      setParentProperties(prev => prev.map(p => {
        if (p.id === child.parentPropertyId) {
          return {
            ...p,
            occupiedUnits: Math.max(0, p.occupiedUnits - 1),
            vacantUnits: p.vacantUnits + 1,
          };
        }
        return p;
      }));
    }

    addAuditLog('CLOSE_LEASE', 'Rental', 'Agreement', agreementId, `Closed lease agreement ${agreementId}. Property marked vacant.`);
  };

  // -------------------------------------------------------------------------
  // Rental: tenant allocation, renewal, collections, exit & settlement
  // NOTE: postCentralTransaction reads book balances from the current render, so each
  // user action below posts at most one CTE entry.
  // -------------------------------------------------------------------------
  const syncParentRollup = (parentId: string | undefined, occupiedDelta: number) => {
    if (!parentId) return;
    setParentProperties(prev => prev.map(p => p.id === parentId
      ? {
          ...p,
          occupiedUnits: Math.max(0, p.occupiedUnits + occupiedDelta),
          vacantUnits: Math.max(0, p.vacantUnits - occupiedDelta),
        }
      : p));
  };

  const allocateTenant = (data: TenantAllocationInput): ActionResult => {
    const child = childProperties.find(c => c.id === data.childPropertyId);
    if (!child) return { ok: false, message: 'Select a child property.' };
    if (child.status !== 'vacant') {
      return { ok: false, message: `${child.unitNumber} is ${child.status}. Only vacant units can be allocated.` };
    }
    if (rentalAgreements.some(a => a.childPropertyId === child.id && a.status === 'active')) {
      return { ok: false, message: `${child.unitNumber} already has an active allocation.` };
    }
    const tenant = getProfileById(data.tenantProfileId);
    if (!tenant) return { ok: false, message: 'Select a tenant from the Master Profile.' };
    if (!data.startDate || !data.endDate || data.endDate <= data.startDate) {
      return { ok: false, message: 'Expiry date must be after the commencement date.' };
    }
    const isLease = data.occupancyType === 'lease';
    if (!isLease && !(data.rentAmount > 0)) return { ok: false, message: 'Enter the monthly rent.' };
    if (isLease && !((data.leaseAmount || 0) > 0)) return { ok: false, message: 'Enter the lease amount.' };
    const held = (data.securityDeposit || 0) + (data.advanceAmount || 0);
    const cashPart = data.recordDeposit ? Math.min(held, Math.max(0, data.depositCashAmount ?? (data.paymentMode === 'cash' ? held : 0))) : 0;
    const bankPart = data.recordDeposit ? held - cashPart : 0;
    if (bankPart > 0 && !rentalBankOk(data.bankAccountId)) {
      return { ok: false, message: 'Select the Rental bank account that received the deposit.' };
    }

    const newId = `AGR-${new Date().getFullYear()}-${String(nextSequence(rentalAgreements.map(a => a.id))).padStart(2, '0')}`;
    const occupancyStart = data.occupancyStartDate || data.startDate;
    const agreement: RentalAgreement = {
      id: newId,
      occupancyId: newId,
      childPropertyId: child.id,
      tenantProfileId: tenant.id,
      occupancyType: data.occupancyType,
      rentAmount: isLease ? 0 : data.rentAmount,
      leaseAmount: isLease ? data.leaseAmount : undefined,
      leaseTerms: data.leaseTerms,
      securityDeposit: data.securityDeposit || 0,
      advanceAmount: data.advanceAmount || 0,
      maintenanceAmount: data.maintenanceAmount || 0,
      collectionType: isLease ? 'maintenance_only' : 'combined',
      agreementDate: data.agreementDate || data.startDate,
      occupancyStartDate: occupancyStart,
      occupants: data.occupants,
      startDate: data.startDate,
      endDate: data.endDate,
      billingStartMonth: monthOf(occupancyStart),
      dueDayOfMonth: data.dueDayOfMonth,
      status: 'active',
      agreementDocumentName: data.documentName,
      documentStatus: data.documentName ? 'uploaded' : 'pending_upload',
      depositPaymentMode: data.recordDeposit ? (bankPart > 0 ? 'bank' : 'cash') : undefined,
      depositBankAccountId: data.recordDeposit && bankPart > 0 ? data.bankAccountId : undefined,
    };

    if (data.recordDeposit && held > 0) {
      // Security deposit (refundable liability) and advance rent are posted as separate receipts, never as rent.
      // Cash is applied to the deposit first, then the advance; the bank part covers the rest.
      const deposit = data.securityDeposit || 0;
      const depositCash = Math.min(deposit, cashPart);
      const parts: [string, 'cash' | 'bank', number][] = [
        ['Security Deposit Received', 'cash', depositCash], ['Security Deposit Received', 'bank', deposit - depositCash],
        ['Advance Rent Received', 'cash', cashPart - depositCash], ['Advance Rent Received', 'bank', bankPart - (deposit - depositCash)],
      ];
      parts.forEach(([category, mode, amount]) => {
        if (amount <= 0) return;
        postRental({
          book: mode, bankAccountId: mode === 'bank' ? data.bankAccountId : undefined, direction: 'receipt', amount,
          date: data.agreementDate || data.startDate, category, party: tenant.name,
          purpose: category === 'Security Deposit Received' ? `Refundable security deposit for ${child.unitNumber} (liability, not rental income)` : `Advance rent for ${child.unitNumber} (held separately until earned)`,
          sourceKey: `DEP:${newId}:${category === 'Security Deposit Received' ? 'deposit' : 'advance'}:${mode}`,
          rental: { parentPropertyId: child.parentPropertyId, childPropertyId: child.id, agreementId: newId, tenantProfileId: tenant.id },
        });
      });
    }

    setRentalAgreements(prev => [...prev, agreement]);
    setChildProperties(prev => prev.map(cp => cp.id === child.id
      ? {
          ...cp,
          status: 'occupied',
          currentTenantProfileId: tenant.id,
          vacancyDays: 0,
          rentAmount: agreement.rentAmount,
          maintenanceAmount: agreement.maintenanceAmount,
        }
      : cp));
    syncParentRollup(child.parentPropertyId, 1);

    if (data.documentName) {
      uploadDocument({
        entityType: 'property',
        entityId: newId,
        docType: 'Rental Agreement',
        title: `Agreement ${newId}`,
        fileName: data.documentName,
        fileSize: data.documentSize || '—',
        module: 'Rental',
        partyProfileId: tenant.id,
      });
    }

    addAuditLog('ALLOCATE_TENANT', 'Rental', 'Agreement', newId, `Allocated ${child.unitNumber} to ${tenant.name} as ${data.occupancyType.toUpperCase()} (${newId})`);
    return { ok: true, id: newId };
  };

  const uploadAgreementDocument = (agreementId: string, fileName: string, fileSize: string) => {
    const agreement = rentalAgreements.find(a => a.id === agreementId);
    if (!agreement) return;
    setRentalAgreements(prev => prev.map(a => a.id === agreementId
      ? { ...a, agreementDocumentName: fileName, documentStatus: 'uploaded' }
      : a));
    uploadDocument({
      entityType: 'property',
      entityId: agreementId,
      docType: 'Rental Agreement',
      title: `Agreement ${agreementId}`,
      fileName,
      fileSize,
      module: 'Rental',
      partyProfileId: agreement.tenantProfileId,
    });
  };

  const renewAgreement = (agreementId: string, data: AgreementRenewalInput): ActionResult => {
    const old = rentalAgreements.find(a => a.id === agreementId);
    if (!old || old.status !== 'active') return { ok: false, message: 'Only an active agreement can be renewed.' };
    if (!data.startDate || !data.endDate || data.endDate <= data.startDate) {
      return { ok: false, message: 'New expiry date must be after the new commencement date.' };
    }
    const isLease = (old.occupancyType || 'rental') === 'lease';
    if (!isLease && !(data.rentAmount > 0)) return { ok: false, message: 'Enter the monthly rent.' };
    if (isLease && !((data.leaseAmount || 0) > 0)) return { ok: false, message: 'Enter the lease amount.' };

    const occ = occupancyKey(old);
    const newId = `AGR-${new Date().getFullYear()}-${String(nextSequence(rentalAgreements.map(a => a.id))).padStart(2, '0')}`;
    const renewed: RentalAgreement = {
      ...old,
      id: newId,
      occupancyId: occ,
      previousAgreementId: old.id,
      rentAmount: isLease ? 0 : data.rentAmount,
      leaseAmount: isLease ? data.leaseAmount : undefined,
      leaseTerms: data.leaseTerms ?? old.leaseTerms,
      maintenanceAmount: data.maintenanceAmount || 0,
      securityDeposit: data.securityDeposit || 0,
      dueDayOfMonth: data.dueDayOfMonth,
      agreementDate: data.agreementDate || data.startDate,
      startDate: data.startDate,
      endDate: data.endDate,
      status: 'active',
      agreementDocumentName: data.documentName,
      agreementDocumentUrl: undefined,
      documentStatus: data.documentName ? 'uploaded' : 'pending_upload',
    };

    setRentalAgreements(prev => [...prev.map(a => a.id === old.id ? { ...a, status: 'renewed' as const } : a), renewed]);

    // Re-point the schedule at the new terms. Dues are keyed by occupancy+month, so nothing is duplicated;
    // only unpaid dues from the new commencement month onward are repriced, paid/partly-paid amounts are kept.
    const fromMonth = monthOf(data.startDate);
    setRentalDues(prev => prev.map(d => {
      if (d.occupancyId !== occ || d.closedInSettlement || d.month < fromMonth) return d;
      const untouched = d.rentPaid + d.maintenancePaid === 0;
      return {
        ...d,
        agreementId: newId,
        dueDate: dueDateFor(d.month, data.dueDayOfMonth),
        rentDue: untouched ? renewed.rentAmount : d.rentDue,
        maintenanceDue: untouched ? renewed.maintenanceAmount : d.maintenanceDue,
      };
    }));

    setChildProperties(prev => prev.map(cp => cp.id === old.childPropertyId
      ? { ...cp, rentAmount: renewed.rentAmount, maintenanceAmount: renewed.maintenanceAmount }
      : cp));

    if (data.documentName) {
      uploadDocument({
        entityType: 'property',
        entityId: newId,
        docType: 'Rental Agreement (Renewal)',
        title: `Agreement ${newId} (renews ${old.id})`,
        fileName: data.documentName,
        fileSize: data.documentSize || '—',
        module: 'Rental',
        partyProfileId: old.tenantProfileId,
      });
    }

    addAuditLog('RENEW_AGREEMENT', 'Rental', 'Agreement', newId, `Renewed ${old.id} as ${newId}: ${old.startDate}→${old.endDate} extended to ${data.startDate}→${data.endDate}`);
    return { ok: true, id: newId };
  };

  const collectRentalPayment = (data: RentalPaymentInput): ActionResult => {
    const agreement = rentalAgreements.find(a => a.childPropertyId === data.childPropertyId && a.status === 'active');
    if (!agreement) return { ok: false, message: 'No active occupancy for this unit.' };
    const splits = data.splits?.filter(s => s.amount > 0);
    if (splits && splits.length > 0) {
      if (splits.some(s => s.mode === 'bank' && !rentalBankOk(s.bankAccountId))) return { ok: false, message: 'Select a Rental bank account for every bank amount.' };
      data = { ...data, amount: splits.reduce((s, x) => s + x.amount, 0) };
    }
    if (!(data.amount > 0)) return { ok: false, message: 'Enter a collection amount greater than zero.' };
    if (!splits?.length && data.mode === 'bank' && !rentalBankOk(data.bankAccountId)) return { ok: false, message: 'Select a Rental bank account for bank collections.' };

    const occ = occupancyKey(agreement);
    const occDues = rentalDues.filter(d => d.occupancyId === occ);
    const outstanding = occDues.reduce((sum, d) => sum + dueOutstanding(d), 0);
    if (outstanding <= 0) return { ok: false, message: 'There are no outstanding dues for this occupancy.' };
    if (data.amount > outstanding) {
      return { ok: false, message: `Amount exceeds the outstanding balance of ₹${outstanding.toLocaleString('en-IN')}.` };
    }

    const { next, allocations } = allocatePayment(occDues, data.amount);
    const nextById = new Map(next.map(d => [d.id, d]));
    const rent = allocations.reduce((s, a) => s + a.rent, 0);
    const maintenance = allocations.reduce((s, a) => s + a.maintenance, 0);
    const receiptNumber = `${masterData.receiptPrefix}${Date.now().toString().slice(-6)}`;
    const tenantName = getProfileById(agreement.tenantProfileId)?.name || 'Tenant';
    const months = allocations.map(a => a.month);

    // Each leg of a split collection lands in its own book (Cash Book or the chosen bank account).
    const legs = splits && splits.length > 0
      ? splits
      : [{ mode: data.mode, method: data.mode, amount: data.amount, bankAccountId: data.bankAccountId, transactionRef: data.transactionRef }];
    // Only months before the payment month count as arrears; the actual amount received is what posts.
    const arrears = months.length > 0 && months.every(m => m < (data.date || '').slice(0, 7));
    legs.forEach((leg, i) =>
      postRental({
        book: leg.mode === 'bank' ? 'bank' : 'cash', bankAccountId: leg.mode === 'bank' ? leg.bankAccountId : undefined, direction: 'receipt', amount: leg.amount,
        date: data.date, category: arrears ? 'Rent Arrears Received' : 'Rent Received', party: tenantName,
        purpose: `Rental collection ${receiptNumber} for ${months[0]}${months.length > 1 ? ` – ${months[months.length - 1]}` : ''} (rent ₹${rent}, maintenance ₹${maintenance})${legs.length > 1 ? ` [${leg.method} part]` : ''}`,
        reference: leg.transactionRef || receiptNumber, remarks: data.narration, sourceKey: `RENT:${receiptNumber}:${i}`,
        rental: rentalRef(agreement, { period: months.join(', '), receiptNumber }),
      })
    );

    const collection: RentCollection = {
      id: `RC-${Date.now().toString().slice(-6)}`,
      agreementId: agreement.id,
      occupancyId: occ,
      childPropertyId: agreement.childPropertyId,
      tenantProfileId: agreement.tenantProfileId,
      collectionType: agreement.collectionType,
      rentAmount: rent,
      maintenanceAmount: maintenance,
      totalAmount: data.amount,
      paymentMode: legs.some(l => l.mode === 'bank') ? 'bank' : 'cash',
      bankAccountId: legs.find(l => l.mode === 'bank')?.bankAccountId,
      date: data.date,
      forMonthYear: months.join(', '),
      transactionRef: legs.map(l => l.transactionRef).filter(Boolean).join(', ') || undefined,
      splits: splits && splits.length > 1 ? splits : undefined,
      narration: data.narration,
      allocations,
      receiptNumber,
      collectedBy: userName,
      timestamp: new Date().toISOString(),
    };
    setRentCollections(prev => [collection, ...prev]);
    setRentalDues(prev => prev.map(d => nextById.get(d.id) || d));

    addAuditLog('COLLECT_RENTAL_PAYMENT', 'Rental', 'Collection', collection.id, `Collected ₹${data.amount.toLocaleString('en-IN')} from ${tenantName} (${receiptNumber})`);
    return { ok: true, id: receiptNumber };
  };

  const settlementTarget = (s: RentalSettlement) =>
    s.refundableAmount > 0
      ? { amount: s.refundableAmount, direction: 'payment' as const }
      : { amount: s.payableByTenant, direction: 'receipt' as const };

  const settlementStatusOf = (s: RentalSettlement, settled: number): RentalSettlement['status'] => {
    const target = settlementTarget(s).amount;
    if (target <= 0 || settled >= target) return 'settled';
    return settled > 0 ? 'partially_settled' : 'pending';
  };

  const settlementFigures = (deposit: number, rent: number, maint: number, other: number, deductions: number) => {
    const net = deposit - rent - maint - other - deductions;
    return { refundableAmount: Math.max(0, net), payableByTenant: Math.max(0, -net) };
  };

  const postSettlementPayment = (
    s: RentalSettlement,
    p: Omit<RentalSettlementPayment, 'direction'>
  ): RentalSettlement => {
    const { direction } = settlementTarget(s);
    const child = childProperties.find(c => c.id === s.childPropertyId);
    postRental({
      book: p.mode === 'bank' ? 'bank' : 'cash', bankAccountId: p.mode === 'bank' ? p.bankAccountId : undefined, direction, amount: p.amount, date: p.date,
      category: direction === 'payment' ? 'Security Deposit Refund' : 'Other Tenant Receipts', party: getProfileById(s.tenantProfileId)?.name || 'Tenant',
      purpose: direction === 'payment' ? `Refund of security deposit/advance on exit (settlement ${s.id})` : `Exit dues paid by tenant (settlement ${s.id})`,
      reference: p.reference, sourceKey: `SETPAY:${s.id}:${s.payments.length}:${p.mode}`,
      rental: { parentPropertyId: child?.parentPropertyId, childPropertyId: s.childPropertyId, agreementId: s.agreementId, tenantProfileId: s.tenantProfileId, settlementId: s.id, refundId: p.refundId },
    });
    const settledAmount = s.settledAmount + p.amount;
    return {
      ...s,
      settledAmount,
      payments: [...s.payments, { ...p, direction }],
      status: settlementStatusOf(s, settledAmount),
    };
  };

  const finalizeOccupancy = (agreement: RentalAgreement, settlementId: string) => {
    const occ = occupancyKey(agreement);
    const child = childProperties.find(c => c.id === agreement.childPropertyId);
    setRentalAgreements(prev => prev.map(a => a.id === agreement.id ? { ...a, status: 'closed' as const } : a));
    setChildProperties(prev => prev.map(cp => cp.id === agreement.childPropertyId
      ? { ...cp, status: 'vacant', currentTenantProfileId: undefined, vacancyDays: 1 }
      : cp));
    syncParentRollup(child?.parentPropertyId, -1);
    // Unpaid dues are carried into the settlement; history of every due is preserved.
    setRentalDues(prev => prev.map(d =>
      d.occupancyId === occ && dueOutstanding(d) > 0 ? { ...d, closedInSettlement: settlementId } : d));
  };

  const exitOccupancy = (agreementId: string, data: OccupancyExitInput): ActionResult => {
    const agreement = rentalAgreements.find(a => a.id === agreementId);
    if (!agreement || agreement.status !== 'active') return { ok: false, message: 'Only an active occupancy can be closed.' };
    if (rentalSettlements.some(s => s.agreementId === agreementId && !s.handoverConfirmed)) {
      return { ok: false, message: 'A settlement is already in progress for this occupancy. Confirm handover from the settlement record.' };
    }
    if (!data.vacatingDate) return { ok: false, message: 'Enter the vacating date.' };
    if ((data.deductions || 0) > 0 && !data.deductionDescription.trim()) {
      return { ok: false, message: 'A description is mandatory when deductions are applied.' };
    }

    const occ = occupancyKey(agreement);
    const open = rentalDues.filter(d => d.occupancyId === occ && !d.closedInSettlement);
    const pendingRent = open.reduce((s, d) => s + Math.max(0, d.rentDue - d.rentPaid), 0);
    const pendingMaintenance = open.reduce((s, d) => s + Math.max(0, d.maintenanceDue - d.maintenancePaid), 0);
    const refundableDeposit = (agreement.securityDeposit || 0) + (agreement.advanceAmount || 0);
    const figures = settlementFigures(refundableDeposit, pendingRent, pendingMaintenance, data.otherDues || 0, data.deductions || 0);

    const id = `SET-${new Date().getFullYear()}-${String(nextSequence(rentalSettlements.map(s => s.id))).padStart(2, '0')}`;
    let settlement: RentalSettlement = {
      id,
      agreementId,
      occupancyId: occ,
      childPropertyId: agreement.childPropertyId,
      tenantProfileId: agreement.tenantProfileId,
      occupancyType: agreement.occupancyType || 'rental',
      vacatingDate: data.vacatingDate,
      pendingRent,
      pendingMaintenance,
      otherDues: data.otherDues || 0,
      refundableDeposit,
      deductions: data.deductions || 0,
      deductionDescription: data.deductionDescription.trim(),
      ...figures,
      paymentMode: data.paymentMode,
      bankAccountId: data.bankAccountId,
      settledAmount: 0,
      status: 'pending',
      handoverConfirmed: data.handoverConfirmed,
      leaseTerms: agreement.leaseTerms,
      payments: [],
      createdAt: new Date().toISOString(),
      createdBy: userName,
    };
    settlement.status = settlementStatusOf(settlement, 0);

    const target = settlementTarget(settlement).amount;
    if ((data.initialPayment || 0) > 0) {
      if (data.initialPayment > target) return { ok: false, message: `Settlement payment exceeds the amount due (₹${target.toLocaleString('en-IN')}).` };
      // The first payment can be cash, bank or both; each part posts to its own book under one refund id.
      const cashPart = Math.min(data.initialPayment, Math.max(0, data.initialCashAmount ?? (data.paymentMode === 'cash' ? data.initialPayment : 0)));
      const bankPart = data.initialPayment - cashPart;
      if (bankPart > 0 && !rentalBankOk(data.bankAccountId)) return { ok: false, message: 'Select a Rental bank account for the bank amount.' };
      const refundId = `RFD-${id}-1`;
      if (cashPart > 0) {
        settlement = postSettlementPayment(settlement, { amount: cashPart, date: data.vacatingDate, mode: 'cash', refundId });
      }
      if (bankPart > 0) {
        settlement = postSettlementPayment(settlement, {
          amount: bankPart, date: data.vacatingDate, mode: 'bank', bankAccountId: data.bankAccountId,
          reference: data.initialReference?.trim() || undefined, refundId,
        });
      }
    }

    setRentalSettlements(prev => [settlement, ...prev]);
    if (data.handoverConfirmed) finalizeOccupancy(agreement, id);

    addAuditLog('EXIT_OCCUPANCY', 'Rental', 'Settlement', id, `Exit settlement ${id} for ${agreementId}: ${figures.refundableAmount > 0 ? `refund ₹${figures.refundableAmount}` : `tenant payable ₹${figures.payableByTenant}`}${data.handoverConfirmed ? ' — occupancy closed, unit vacant' : ' — awaiting handover'}`);
    return { ok: true, id };
  };

  const confirmHandover = (settlementId: string): ActionResult => {
    const settlement = rentalSettlements.find(s => s.id === settlementId);
    if (!settlement) return { ok: false, message: 'Settlement not found.' };
    const agreement = rentalAgreements.find(a => a.id === settlement.agreementId);
    if (!agreement || agreement.status !== 'active') return { ok: false, message: 'Occupancy is already closed.' };

    // Dues may have rolled forward since the settlement was prepared: refresh the figures before closing.
    const open = rentalDues.filter(d => d.occupancyId === settlement.occupancyId && !d.closedInSettlement);
    const pendingRent = open.reduce((s, d) => s + Math.max(0, d.rentDue - d.rentPaid), 0);
    const pendingMaintenance = open.reduce((s, d) => s + Math.max(0, d.maintenanceDue - d.maintenancePaid), 0);
    const figures = settlementFigures(settlement.refundableDeposit, pendingRent, pendingMaintenance, settlement.otherDues, settlement.deductions);
    const refreshed: RentalSettlement = { ...settlement, pendingRent, pendingMaintenance, ...figures, handoverConfirmed: true };
    refreshed.status = settlementStatusOf(refreshed, refreshed.settledAmount);

    setRentalSettlements(prev => prev.map(s => s.id === settlementId ? refreshed : s));
    finalizeOccupancy(agreement, settlementId);
    addAuditLog('CONFIRM_HANDOVER', 'Rental', 'Settlement', settlementId, `Handover confirmed; occupancy ${agreement.id} closed and unit marked vacant`);
    return { ok: true, id: settlementId };
  };

  const recordSettlementPayment = (
    settlementId: string,
    payment: Omit<RentalSettlementPayment, 'direction'>
  ): ActionResult => {
    const settlement = rentalSettlements.find(s => s.id === settlementId);
    if (!settlement) return { ok: false, message: 'Settlement not found.' };
    const target = settlementTarget(settlement).amount;
    const remaining = target - settlement.settledAmount;
    if (remaining <= 0) return { ok: false, message: 'This settlement is already fully settled.' };
    if (!(payment.amount > 0)) return { ok: false, message: 'Enter an amount greater than zero.' };
    if (payment.amount > remaining) return { ok: false, message: `Amount exceeds the balance of ₹${remaining.toLocaleString('en-IN')}.` };
    if (payment.mode === 'bank' && !rentalBankOk(payment.bankAccountId)) return { ok: false, message: 'Select a Rental bank account.' };

    const updated = postSettlementPayment(settlement, payment);
    setRentalSettlements(prev => prev.map(s => s.id === settlementId ? updated : s));
    addAuditLog('SETTLEMENT_PAYMENT', 'Rental', 'Settlement', settlementId, `Recorded ₹${payment.amount.toLocaleString('en-IN')} against settlement ${settlementId}`);
    return { ok: true, id: settlementId };
  };

  const processSettlementRefund = (settlementId: string, input: SettlementRefundInput): ActionResult => {
    const s = rentalSettlements.find(x => x.id === settlementId);
    if (!s) return { ok: false, message: 'Settlement not found.' };
    const target = settlementTarget(s);
    if (target.direction !== 'payment') return { ok: false, message: 'No refund is due to the tenant on this settlement.' };
    if (s.onHold) return { ok: false, message: 'This refund is on hold. Release the hold before processing it.' };
    const cash = input.cashAmount || 0;
    const bank = input.bankAmount || 0;
    if (cash < 0 || bank < 0) return { ok: false, message: 'Amounts cannot be negative.' };
    const total = cash + bank;
    if (!(total > 0)) return { ok: false, message: 'Enter a cash or bank refund amount.' };
    const remaining = target.amount - s.settledAmount;
    if (remaining <= 0) return { ok: false, message: 'This refund has already been paid in full.' };
    if (total > remaining) return { ok: false, message: `Cash + bank (₹${total.toLocaleString('en-IN')}) exceeds the remaining refund of ₹${remaining.toLocaleString('en-IN')}.` };
    if (bank > 0 && !rentalBankOk(input.bankAccountId)) return { ok: false, message: 'Select the Rental bank account the refund is paid from.' };
    if (bank > 0 && !input.reference?.trim()) return { ok: false, message: 'Enter the UTR / transaction reference for the bank refund.' };

    const n = new Set(s.payments.map(p => p.refundId).filter(Boolean)).size + 1;
    const refundId = `RFD-${s.id}-${n}`;
    const tenantName = getProfileById(s.tenantProfileId)?.name || 'Tenant';
    const child = childProperties.find(c => c.id === s.childPropertyId);
    const where = `${child?.unitNumber || s.childPropertyId}${child?.parentPropertyId ? ` (${parentProperties.find(p => p.id === child.parentPropertyId)?.name || ''})` : ''}`;
    const reference = input.reference?.trim() || undefined;

    const legs = ([['cash', cash], ['bank', bank]] as const).filter(([, amount]) => amount > 0);
    legs.forEach(([mode, amount]) =>
      postRental({
        book: mode, bankAccountId: mode === 'bank' ? input.bankAccountId : undefined, direction: 'payment', amount, date: input.date,
        category: 'Security Deposit Refund', party: tenantName,
        purpose: `Security deposit refund ${refundId} (${s.id}) — ${where}${legs.length > 1 ? ` [${mode} part]` : ''}`,
        reference: mode === 'bank' ? reference : refundId, remarks: input.remarks, sourceKey: `RFD:${refundId}:${mode}`,
        rental: { parentPropertyId: child?.parentPropertyId, childPropertyId: s.childPropertyId, agreementId: s.agreementId, tenantProfileId: s.tenantProfileId, settlementId: s.id, refundId },
      })
    );

    const settledAmount = s.settledAmount + total;
    const updated: RentalSettlement = {
      ...s,
      settledAmount,
      payments: [
        ...s.payments,
        ...legs.map(([mode, amount]) => ({
          date: input.date, amount, direction: 'payment' as const, mode,
          bankAccountId: mode === 'bank' ? input.bankAccountId : undefined,
          reference: mode === 'bank' ? reference : undefined,
          refundId, remarks: input.remarks,
        })),
      ],
    };
    updated.status = settlementStatusOf(updated, settledAmount);
    setRentalSettlements(prev => prev.map(x => (x.id === settlementId ? updated : x)));
    addAuditLog('SETTLEMENT_REFUND', 'Rental', 'Settlement', settlementId, `Refund ${refundId}: ₹${total.toLocaleString('en-IN')} (cash ₹${cash.toLocaleString('en-IN')}, bank ₹${bank.toLocaleString('en-IN')})`);
    return { ok: true, id: refundId };
  };

  const reviseSettlement = (settlementId: string, input: { otherDues: number; deductions: number; deductionDescription: string }): ActionResult => {
    const s = rentalSettlements.find(x => x.id === settlementId);
    if (!s) return { ok: false, message: 'Settlement not found.' };
    if (input.otherDues < 0 || input.deductions < 0) return { ok: false, message: 'Amounts cannot be negative.' };
    if (input.deductions > 0 && !input.deductionDescription.trim()) return { ok: false, message: 'Enter remarks for the deduction.' };
    const figures = settlementFigures(s.refundableDeposit, s.pendingRent, s.pendingMaintenance, input.otherDues, input.deductions);
    if (figures.refundableAmount < s.settledAmount && s.payments.some(p => p.direction === 'payment')) {
      return { ok: false, message: `₹${s.settledAmount.toLocaleString('en-IN')} has already been refunded; the refundable amount cannot fall below that.` };
    }
    const updated: RentalSettlement = { ...s, otherDues: input.otherDues, deductions: input.deductions, deductionDescription: input.deductionDescription.trim(), ...figures };
    updated.status = settlementStatusOf(updated, updated.settledAmount);
    setRentalSettlements(prev => prev.map(x => (x.id === settlementId ? updated : x)));
    addAuditLog('REVISE_SETTLEMENT', 'Rental', 'Settlement', settlementId, `Deductions revised: other dues ₹${input.otherDues}, deductions ₹${input.deductions}`);
    return { ok: true, id: settlementId };
  };

  const setSettlementHold = (settlementId: string, onHold: boolean, reason?: string): ActionResult => {
    const s = rentalSettlements.find(x => x.id === settlementId);
    if (!s) return { ok: false, message: 'Settlement not found.' };
    if (onHold && !reason?.trim()) return { ok: false, message: 'Enter the reason for holding the refund.' };
    setRentalSettlements(prev => prev.map(x => (x.id === settlementId ? { ...x, onHold, holdReason: onHold ? reason!.trim() : undefined } : x)));
    addAuditLog(onHold ? 'HOLD_REFUND' : 'RELEASE_REFUND', 'Rental', 'Settlement', settlementId, onHold ? `Refund put on hold: ${reason}` : 'Refund hold released');
    return { ok: true, id: settlementId };
  };

  // =========================================================================
  // MODULE 4: EXPENSE MANAGEMENT
  // =========================================================================
  const createExpenseCategory = (name: string, scope: ExpenseCategory['scope'] = 'common'): ExpenseCategory => {
    // One category per name: an existing name is reused (and widened to common when another department needs it).
    const existing = expenseCategories.find(c => c.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (existing) {
      if (existing.scope && existing.scope !== 'common' && existing.scope !== scope) setExpenseCategories(prev => prev.map(c => (c.id === existing.id ? { ...c, scope: 'common' } : c)));
      return existing;
    }
    const newCategory: ExpenseCategory = {
      id: `EXP-CAT-${Date.now().toString().slice(-5)}`,
      name: name.trim(),
      isSystemDefault: false,
      createdAt: new Date().toISOString().slice(0, 10),
      scope,
      active: true,
    };
    setExpenseCategories(prev => [...prev, newCategory]);
    addAuditLog('CREATE_EXPENSE_CATEGORY', 'Expense', 'Category', newCategory.id, `Created category ${name} (${scope})`);
    return newCategory;
  };

  const setExpenseCategoryActive: ERPContextType['setExpenseCategoryActive'] = (id, active) => {
    setExpenseCategories(prev => prev.map(c => (c.id === id ? { ...c, active } : c)));
    addAuditLog(active ? 'EXPENSE_CATEGORY_ACTIVATED' : 'EXPENSE_CATEGORY_DEACTIVATED', 'Expense', 'Category', id, `Category ${active ? 'activated' : 'deactivated'}`);
  };

  const addDeptExpense: ERPContextType['addDeptExpense'] = rec => setExpenses(prev => (prev.some(x => x.id === rec.id) ? prev : [rec, ...prev]));
  const patchExpense: ERPContextType['patchExpense'] = (id, fn) => setExpenses(prev => prev.map(x => (x.id === id ? fn(x) : x)));

  const recordExpense = (data: Omit<ExpenseRecord, 'id' | 'postedAt' | 'enteredBy'>): string => {
    // Next number in the year's sequence (not the list length), so an ID is never issued twice.
    const prefix = `EXP-${new Date().getFullYear()}-`;
    const newId = `${prefix}${String(Math.max(0, ...expenses.filter(x => x.id.startsWith(prefix)).map(x => Number(x.id.slice(prefix.length)) || 0)) + 1).padStart(3, '0')}`;
    const now = new Date().toISOString();
    let rentalPayment: ExpenseRecord['payments'];

    if (data.parentPropertyId) {
      // Rental property expenses (existing Rental Expense Management) are paid from the Rental books, once per expense.
      if (data.paymentMode === 'bank' && !rentalBankOk(data.bankAccountId)) throw new Error('Rental: select a Rental bank account.');
      const entryId = postRental({
        book: data.paymentMode === 'bank' ? 'bank' : 'cash', bankAccountId: data.paymentMode === 'bank' ? data.bankAccountId : undefined, direction: 'payment',
        amount: data.amount, date: data.date, classification: data.classification, category: 'Expense Payment',
        party: data.paidTo || data.payeeName || data.categoryName || 'Expense', purpose: `${data.categoryName || 'Expense'}: ${data.description || data.remarks || ''}`,
        reference: data.transactionRef, sourceKey: `REXP:${newId}:${now}`, expenseId: newId,
        rental: { parentPropertyId: data.parentPropertyId, childPropertyId: data.childPropertyId, expenseId: newId },
      });
      rentalPayment = [{ id: `EP-${uniqueSuffix()}`, date: data.date, amount: data.amount, mode: data.paymentMode, accountId: data.bankAccountId, reference: data.transactionRef, entryId: entryId || '', by: userName }];
    } else {
    // Post immediately to CTE (Payment)
    postCentralTransaction({
      amount: data.amount,
      direction: 'payment',
      mode: data.paymentMode,
      bankAccountId: data.bankAccountId,
      classification: data.classification,
      sourceModule: 'Expense',
      sourceRecordId: newId,
      partyName: data.categoryName || 'Expense',
      description: `Expense: ${data.categoryName || 'General'} - ${data.remarks || data.description || ''}`,
    });
    }

    const newExpense: ExpenseRecord = {
      ...data,
      id: newId,
      enteredBy: userName,
      postedAt: now,
      // Rental Expense Management records and pays in one step: the record carries that payment and its book entry.
      ...(rentalPayment ? {
        department: 'rental' as const, status: 'Paid' as const, payments: rentalPayment, createdBy: userName, createdAt: now,
        history: [{ at: now, by: userName, action: 'Recorded and paid', note: `entry ${rentalPayment[0].entryId}` }],
      } : {}),
    };
    setExpenses(prev => [newExpense, ...prev]);

    addAuditLog('RECORD_EXPENSE', 'Expense', 'ExpenseRecord', newId, `Recorded expense of ₹${data.amount.toLocaleString('en-IN')} under ${data.categoryName || 'General'}`);
    return newId;
  };

  // =========================================================================
  // MODULE 5: INVESTMENT MANAGEMENT
  // =========================================================================
  /**
   * Investment ledger engine. Every entry is either an expectation (scheduled / declared / accrued) or an
   * actual (settled). Only settled cash entries of accounted investments post to the company books, once,
   * through the Central Transaction Engine. Non-accounted investments are tracked here only.
   */
  const applyInvestmentEntries = (
    inv: InvestmentRecord,
    existing: InvestmentTxn[],
    entries: InvestmentEntryInput[]
  ): { error: string } | { created: InvestmentTxn[]; updated: InvestmentTxn[] } => {
    const cat = categoryOf(inv);
    const now = new Date().toISOString();
    const own = existing.filter(t => t.investmentId === inv.id);
    const created: InvestmentTxn[] = [];
    const updated = new Map<string, InvestmentTxn>();
    const pool = () => [...own.map(t => updated.get(t.id) || t), ...created];

    for (const e of entries) {
      const def = txnTypeOf(cat, e.type);
      const cash = e.status === 'settled' && e.flow !== 'non_cash';
      if (!Number.isFinite(e.amount) || e.amount < 0) return { error: 'Amounts must be zero or more.' };
      if (Math.abs(e.amount * 100 - Math.round(e.amount * 100)) > 1e-6) return { error: 'Use at most two decimals for amounts.' };
      if (cash && !(e.amount > 0)) return { error: `Enter an amount for ${def.label}.` };
      if (e.status === 'settled' && !e.settledDate) return { error: `Enter the date of ${def.label}.` };
      if (e.status !== 'settled' && !e.expectedDate && e.status === 'scheduled') return { error: `Enter the expected date for ${def.label}.` };
      if (cash && inv.status === 'draft') return { error: 'Activate this draft investment before recording payments or receipts.' };
      if (cash && !e.mode) return { error: 'Select cash or bank for the payment / receipt.' };
      if (cash && e.mode === 'bank' && !e.bankAccountId) return { error: 'Select the bank account.' };
      if (cash && e.reference?.trim()) {
        const ref = e.reference.trim().toLowerCase();
        if (pool().some(t => t.status === 'settled' && t.reference?.trim().toLowerCase() === ref)) {
          return { error: `Reference "${e.reference.trim()}" is already recorded on this investment. Duplicate payments are not allowed.` };
        }
      }
      if (e.against) {
        const target = pool().find(t => t.id === e.against);
        if (!target || !isOpenExpectation(target)) return { error: 'This scheduled entry is already settled or cancelled.' };
        const remaining = remainingOf(pool(), target);
        if (target.flow !== 'non_cash' && e.amount - remaining > 0.004) {
          return { error: `Only ₹${remaining.toLocaleString('en-IN')} remains against this entry. Record the difference as a separate transaction.` };
        }
      }
      const txn: InvestmentTxn = {
        id: `ITX-${uniqueSuffix()}`,
        investmentId: inv.id,
        type: e.type,
        label: e.label?.trim() || undefined,
        flow: e.flow,
        amount: Math.round(e.amount * 100) / 100,
        status: e.status,
        expectedDate: e.expectedDate,
        settledDate: e.status === 'settled' ? e.settledDate : undefined,
        against: e.against,
        installmentNo: e.installmentNo,
        details: e.details && Object.keys(e.details).length ? e.details : undefined,
        mode: cash ? e.mode : undefined,
        bankAccountId: cash && e.mode === 'bank' ? e.bankAccountId : undefined,
        reference: e.reference?.trim() || undefined,
        remarks: e.remarks?.trim() || undefined,
        createdBy: userName,
        createdAt: now,
      };
      created.push(txn);
      if (e.against) {
        const target = pool().find(t => t.id === e.against)!;
        const left = remainingOf(pool(), target);
        updated.set(target.id, { ...target, status: target.flow === 'non_cash' || left <= 0.004 ? 'fulfilled' : 'partially_settled' });
      }
    }
    return { created, updated: [...updated.values()] };
  };

  /** Posts settled cash entries of accounted investments; returns them marked as posted. */
  const postInvestmentCash = (inv: InvestmentRecord, txns: InvestmentTxn[]) =>
    txns.map(t => {
      if (t.status !== 'settled' || t.flow === 'non_cash' || (inv.classification || 'accounted') !== 'accounted' || t.postedToBooks) return t;
      postCentralTransaction({
        amount: t.amount,
        direction: t.flow === 'inflow' ? 'receipt' : 'payment',
        mode: t.mode || 'cash',
        bankAccountId: t.bankAccountId,
        classification: 'accounted',
        sourceModule: 'Investment',
        sourceRecordId: t.id,
        partyName: inv.companyOrOrg || inv.institutionName || inv.name,
        description: `${inv.id} · ${txnTypeOf(categoryOf(inv), t.type).label}${t.label ? ` (${t.label})` : ''} — ${inv.name}`,
        remarks: t.reference ? `Ref: ${t.reference}` : t.remarks,
        date: t.settledDate,
      });
      return { ...t, postedToBooks: true };
    });

  /** Status that follows from money coming back: fully returned = matured, partly = partially realized. */
  const statusAfter = (inv: InvestmentRecord, txns: InvestmentTxn[]): InvestmentRecord['status'] => {
    if (!['active', 'upcoming', 'partially_realized'].includes(inv.status)) return inv.status;
    const p = positionOf(inv, txns);
    const anyCash = txns.some(t => t.investmentId === inv.id && isCash(t));
    if (p.returns > 0) {
      const openOut = txns.some(t => t.investmentId === inv.id && isOpenExpectation(t) && t.flow === 'outflow');
      return p.principalOutstanding <= 0.01 && !openOut && (p.units === undefined || p.units <= 0) ? 'matured' : 'partially_realized';
    }
    return inv.status === 'upcoming' && anyCash ? 'active' : inv.status;
  };

  const notifyInvestmentEvents = (inv: InvestmentRecord, created: InvestmentTxn[], all: InvestmentTxn[]) => {
    const cat = categoryOf(inv);
    created.filter(t => t.status === 'settled' && t.flow === 'inflow').forEach(t => {
      const label = txnTypeOf(cat, t.type).label;
      sendNotification(`Investment receipt: ${label}`, `₹${t.amount.toLocaleString('en-IN')} received on ${inv.id} · ${inv.name} (entry ${t.id}).`, 'Investment', 'payment_confirmation', 'system');
    });
    if (cat.id === 'external_chit' && created.some(t => t.type === 'subscription' && t.status === 'settled')) {
      const subs = all.filter(t => t.investmentId === inv.id && t.type === 'subscription' && isExpectationRecord(t));
      if (subs.length && subs.every(t => t.status === 'fulfilled' || t.status === 'cancelled')) {
        sendNotification('Chit scheme completed', `All subscriptions paid for ${inv.id} · ${inv.name}.`, 'Investment', 'action_completed', 'system');
      }
    }
  };

  const createInvestment: ERPContextType['createInvestment'] = (master, entries) => {
    if (!master.name.trim()) return { ok: false, message: 'Enter an investment name.' };
    const year = new Date().getFullYear();
    const prefix = `INV-${year}-`;
    const seq = Math.max(0, ...investments.filter(i => i.id.startsWith(prefix)).map(i => Number(i.id.slice(prefix.length)) || 0)) + 1;
    const inv: InvestmentRecord = {
      ...master,
      name: master.name.trim(),
      id: `${prefix}${String(seq).padStart(2, '0')}`,
      totalInstalmentsPaid: 0,
      createdBy: userName,
      createdAt: new Date().toISOString(),
    };
    const res = applyInvestmentEntries(inv, investmentTxns, entries);
    if ('error' in res) return { ok: false, message: res.error };
    const posted = postInvestmentCash(inv, res.created);
    const all = [...investmentTxns, ...posted];
    const finalInv = { ...inv, status: statusAfter(inv, all) };
    setInvestments(prev => [finalInv, ...prev]);
    setInvestmentTxns(all);
    addAuditLog('CREATE_INVESTMENT', 'Investment', 'InvestmentRecord', inv.id, `Created ${categoryOf(inv).label} investment ${inv.name} (${(inv.classification || 'accounted') === 'accounted' ? 'Accounted' : 'Non-accounted / tracking only'}) with ${posted.length} ledger entries`);
    return { ok: true, id: inv.id };
  };

  const recordInvestmentEntries: ERPContextType['recordInvestmentEntries'] = (investmentId, entries) => {
    const inv = investments.find(i => i.id === investmentId);
    if (!inv) return { ok: false, message: 'Investment not found.' };
    if (inv.status === 'closed' || inv.status === 'cancelled') return { ok: false, message: 'This investment is closed.' };
    const res = applyInvestmentEntries(inv, investmentTxns, entries);
    if ('error' in res) return { ok: false, message: res.error };
    const posted = postInvestmentCash(inv, res.created);
    const replaced = new Map(res.updated.map(t => [t.id, t]));
    const all = [...investmentTxns.map(t => replaced.get(t.id) || t), ...posted];
    setInvestmentTxns(all);
    const status = statusAfter(inv, all);
    if (status !== inv.status) setInvestments(prev => prev.map(i => (i.id === inv.id ? { ...i, status } : i)));
    posted.forEach(t => addAuditLog('RECORD_INVESTMENT_ENTRY', 'Investment', 'InvestmentRecord', inv.id, `${t.id}: ${txnTypeOf(categoryOf(inv), t.type).label} ₹${t.amount.toLocaleString('en-IN')} (${t.status}${t.postedToBooks ? ', posted to books' : ''})`));
    notifyInvestmentEvents(inv, posted, all);
    return { ok: true, id: posted[0]?.id };
  };

  const cancelInvestmentEntry: ERPContextType['cancelInvestmentEntry'] = (txnId, reason) => {
    const t = investmentTxns.find(x => x.id === txnId);
    if (!t || !isOpenExpectation(t)) return { ok: false, message: 'Only open scheduled or expected entries can be cancelled.' };
    if (!reason.trim()) return { ok: false, message: 'Give a reason.' };
    const partial = settledAgainst(investmentTxns, t.id) > 0;
    setInvestmentTxns(prev => prev.map(x => (x.id === txnId ? { ...x, status: partial ? 'fulfilled' : 'cancelled', cancelReason: reason.trim() } : x)));
    addAuditLog('CANCEL_INVESTMENT_ENTRY', 'Investment', 'InvestmentRecord', t.investmentId, `${t.id} ${partial ? 'remainder written off' : 'cancelled'}: ${reason.trim()}`);
    return { ok: true };
  };

  const reverseInvestmentEntry: ERPContextType['reverseInvestmentEntry'] = (txnId, reason) => {
    if (userRole !== 'admin') return { ok: false, message: 'Reversals require the Administrator role.' };
    const t = investmentTxns.find(x => x.id === txnId);
    const inv = t && investments.find(i => i.id === t.investmentId);
    if (!t || !inv || t.status !== 'settled') return { ok: false, message: 'Only recorded (settled) entries can be reversed.' };
    if (!reason.trim()) return { ok: false, message: 'Give a reason for the reversal.' };
    if (t.postedToBooks) {
      postCentralTransaction({
        amount: t.amount,
        direction: t.flow === 'inflow' ? 'payment' : 'receipt',
        mode: t.mode || 'cash',
        bankAccountId: t.bankAccountId,
        classification: 'accounted',
        sourceModule: 'Investment',
        sourceRecordId: t.id,
        partyName: inv.companyOrOrg || inv.name,
        description: `Reversal of ${t.id} (${inv.id}): ${reason.trim()}`,
      });
    }
    const reversal: InvestmentTxn = {
      ...t,
      id: `ITX-${uniqueSuffix()}`,
      status: 'reversed',
      reversalOf: t.id,
      settledDate: new Date().toISOString().slice(0, 10),
      remarks: reason.trim(),
      reference: undefined,
      against: undefined,
      createdBy: userName,
      createdAt: new Date().toISOString(),
    };
    const def = txnTypeOf(categoryOf(inv), t.type);
    const next = investmentTxns.map(x => (x.id === t.id ? { ...x, status: 'reversed' as const, reversedBy: reversal.id } : x));
    // Reopen the expectation it settled, if any.
    const reopened = next.map(x => {
      if (x.id !== t.against) return x;
      const left = remainingOf(next, x);
      return { ...x, status: left >= x.amount - 0.004 ? (def.expectable || 'scheduled') : 'partially_settled' } as InvestmentTxn;
    });
    const all = [...reopened, reversal];
    setInvestmentTxns(all);
    addAuditLog('REVERSE_INVESTMENT_ENTRY', 'Investment', 'InvestmentRecord', inv.id, `Reversed ${t.id} (₹${t.amount.toLocaleString('en-IN')})${t.postedToBooks ? ' with a contra entry in the books' : ''}: ${reason.trim()}`);
    return { ok: true, id: reversal.id };
  };

  const changeInvestmentClassification: ERPContextType['changeInvestmentClassification'] = (investmentId, classification, reason) => {
    if (userRole !== 'admin') return { ok: false, message: 'Changing the classification requires the Administrator role.' };
    const inv = investments.find(i => i.id === investmentId);
    if (!inv) return { ok: false, message: 'Investment not found.' };
    if (!reason.trim()) return { ok: false, message: 'Give a reason for the change.' };
    const before = inv.classification || 'accounted';
    if (before === classification) return { ok: false, message: 'The classification is unchanged.' };
    setInvestments(prev => prev.map(i => (i.id === investmentId ? { ...i, classification } : i)));
    addAuditLog('CHANGE_INVESTMENT_CLASSIFICATION', 'Investment', 'InvestmentRecord', investmentId, `Classification changed from ${before} to ${classification}: ${reason.trim()}. Existing entries keep their original posting.`, before, classification);
    return { ok: true };
  };

  const INVESTMENT_MOVES: Record<string, InvestmentRecord['status'][]> = {
    draft: ['active', 'upcoming', 'cancelled'],
    upcoming: ['active', 'cancelled'],
    active: ['matured', 'closed'],
    partially_realized: ['matured', 'closed'],
    matured: ['closed'],
  };

  const setInvestmentStatus: ERPContextType['setInvestmentStatus'] = (investmentId, status, reason) => {
    const inv = investments.find(i => i.id === investmentId);
    if (!inv) return { ok: false, message: 'Investment not found.' };
    if (!(INVESTMENT_MOVES[inv.status] || []).includes(status)) return { ok: false, message: `An investment cannot move from ${inv.status} to ${status}.` };
    const own = investmentTxns.filter(t => t.investmentId === inv.id);
    if (status === 'cancelled' && own.some(isCash)) return { ok: false, message: 'This investment has recorded payments or receipts. Close it instead of cancelling.' };
    if ((status === 'closed' || status === 'cancelled') && !reason?.trim()) return { ok: false, message: 'Give a reason.' };
    // Closing or cancelling cancels what is still expected, so nothing stays on the schedule.
    if (status === 'closed' || status === 'cancelled') {
      setInvestmentTxns(prev => prev.map(t => (t.investmentId === inv.id && isOpenExpectation(t) ? { ...t, status: settledAgainst(prev, t.id) > 0 ? 'fulfilled' : 'cancelled', cancelReason: `Investment ${status}` } : t)));
    }
    setInvestments(prev => prev.map(i => (i.id === investmentId ? { ...i, status, ...(status === 'closed' ? { closedAt: new Date().toISOString(), closedBy: userName } : {}) } : i)));
    addAuditLog('CHANGE_INVESTMENT_STATUS', 'Investment', 'InvestmentRecord', investmentId, `Status ${inv.status} → ${status}${reason ? `: ${reason.trim()}` : ''}`);
    return { ok: true };
  };

  // =========================================================================
  // MODULE 6: RECEIVABLES & PAYABLES
  // =========================================================================
  const recordReceivable = (data: Omit<ReceivableItem, 'id' | 'accruedPenalty' | 'totalDue' | 'paidAmount' | 'balanceOutstanding' | 'status' | 'createdAt'>) => {
    const newId = `REC-2026-${String(receivables.length + 1).padStart(2, '0')}`;
    const newReceivable: ReceivableItem = {
      ...data,
      id: newId,
      accruedPenalty: 0,
      totalDue: data.amount,
      paidAmount: 0,
      balanceOutstanding: data.amount,
      status: 'open',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setReceivables(prev => [newReceivable, ...prev]);
    addAuditLog('CREATE_RECEIVABLE', 'Receivables & Payables', 'Receivable', newId, `Raised receivable ₹${data.amount.toLocaleString('en-IN')} against ${data.partyName}`);
  };

  const recordReceivablePayment = (id: string, amount: number, mode: PaymentMode, bankAccountId?: string) => {
    const item = receivables.find(r => r.id === id);
    if (!item) return;

    postCentralTransaction({
      amount,
      direction: 'receipt',
      mode,
      bankAccountId,
      classification: item.classification,
      sourceModule: 'Receivables & Payables',
      sourceRecordId: id,
      partyName: item.partyName,
      description: `Settlement collection for Receivable ${id}`,
    });

    setReceivables(prev => prev.map(r => {
      if (r.id === id) {
        const newPaid = r.paidAmount + amount;
        const newBal = Math.max(0, r.totalDue - newPaid);
        return {
          ...r,
          paidAmount: newPaid,
          balanceOutstanding: newBal,
          status: newBal === 0 ? 'settled' : 'partially_paid',
        };
      }
      return r;
    }));

    addAuditLog('COLLECT_RECEIVABLE', 'Receivables & Payables', 'Receivable', id, `Collected ₹${amount.toLocaleString('en-IN')} towards receivable ${id}`);
  };

  const recordPayable = (data: Omit<PayableItem, 'id' | 'paidAmount' | 'balanceOutstanding' | 'status' | 'createdAt'>) => {
    const newId = `PAY-2026-${String(payables.length + 1).padStart(2, '0')}`;
    const newPayable: PayableItem = {
      ...data,
      id: newId,
      paidAmount: 0,
      balanceOutstanding: data.amount,
      status: 'open',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setPayables(prev => [newPayable, ...prev]);
    addAuditLog('CREATE_PAYABLE', 'Receivables & Payables', 'Payable', newId, `Raised payable ₹${data.amount.toLocaleString('en-IN')} to ${data.partyName}`);
  };

  const recordPayablePayment = (id: string, amount: number, mode: PaymentMode, bankAccountId?: string) => {
    const item = payables.find(p => p.id === id);
    if (!item) return;

    postCentralTransaction({
      amount,
      direction: 'payment',
      mode,
      bankAccountId,
      classification: item.classification,
      sourceModule: 'Receivables & Payables',
      sourceRecordId: id,
      partyName: item.partyName,
      description: `Payment settlement for Payable ${id}`,
    });

    setPayables(prev => prev.map(p => {
      if (p.id === id) {
        const newPaid = p.paidAmount + amount;
        const newBal = Math.max(0, p.amount - newPaid);
        return {
          ...p,
          paidAmount: newPaid,
          balanceOutstanding: newBal,
          status: newBal === 0 ? 'settled' : 'partially_paid',
        };
      }
      return p;
    }));

    addAuditLog('PAY_PAYABLE', 'Receivables & Payables', 'Payable', id, `Paid ₹${amount.toLocaleString('en-IN')} towards payable ${id}`);
  };

  // =========================================================================
  // SHARED SERVICES: DOCUMENTS, NOTIFICATIONS, RESET
  // =========================================================================
  const uploadDocument = (doc: Omit<DocumentItem, 'id' | 'uploadedAt' | 'uploadedBy'>) => {
    const newDoc: DocumentItem = {
      ...doc,
      id: `DOC-${Date.now().toString().slice(-6)}`,
      uploadedBy: userName,
      uploadedAt: new Date().toISOString(),
    };
    setDocuments(prev => [newDoc, ...prev]);
    addAuditLog('UPLOAD_DOCUMENT', 'Platform', 'Document', newDoc.id, `Uploaded ${doc.docType} (${doc.fileName}) for ${doc.entityType} ${doc.entityId}`);
  };

  const deleteDocument = (docId: string): boolean => {
    if (userRole !== 'admin') {
      alert('Role Enforcement: Document deletion is restricted to Administrator only.');
      return false;
    }
    setDocuments(prev => prev.filter(d => d.id !== docId));
    addAuditLog('DELETE_DOCUMENT', 'Platform', 'Document', docId, `Administrator deleted document ${docId}`);
    return true;
  };

  const markNotificationAsRead = (id: string) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
  };

  const clearAllNotifications = () => {
    setNotifications([]);
  };

  const resetAllData = () => {
    localStorage.clear();
    setMasterData(INITIAL_MASTER_DATA);
    setProfiles(INITIAL_PROFILES);
    setBankAccounts(INITIAL_BANK_ACCOUNTS);
    setCashBook(INITIAL_CASH_BOOK);
    setBankBook(INITIAL_BANK_BOOK);
    setCentralLedger(INITIAL_CENTRAL_LEDGER);
    setLoans(INITIAL_LOANS);
    setPersonalEntries([]);
    setChitEntries(INITIAL_CHIT_ENTRIES);
    setChitAccounts(INITIAL_CHIT_ACCOUNTS);
    setRentalEntries(INITIAL_RENTAL_ENTRIES);
    setRentalAccounts(INITIAL_RENTAL_ACCOUNTS);
    setFinanceEntries(INITIAL_FINANCE_ENTRIES);
    setFinanceAccounts(INITIAL_FINANCE_ACCOUNTS);
    setPersonalAccounts(INITIAL_PERSONAL_ACCOUNTS);
    setChitSchemes(INITIAL_CHIT_SCHEMES);
    setChitGroups(INITIAL_CHIT_GROUPS);
    setChitMembers(INITIAL_CHIT_MEMBERS);
    setAuctionRecords([]);
    setParentProperties(INITIAL_PARENT_PROPERTIES);
    setChildProperties(INITIAL_CHILD_PROPERTIES);
    setRentalAgreements(INITIAL_AGREEMENTS);
    setRentCollections([]);
    setRentalDues([]);
    setRentalSettlements([]);
    setExpenseCategories(INITIAL_EXPENSE_CATEGORIES);
    setExpenses(INITIAL_EXPENSES);
    setInvestments(INITIAL_INVESTMENTS);
    setInvestmentTxns([]);
    setReceivables(INITIAL_RECEIVABLES);
    setPayables(INITIAL_PAYABLES);
    setDocuments(INITIAL_DOCUMENTS);
    setAuditLogs(INITIAL_AUDIT_LOGS);
    setNotifications(INITIAL_NOTIFICATIONS);
    setUserRoleState('admin');
    window.location.reload();
  };

  return (
    <ERPContext.Provider
      value={{
        isAuthenticated,
        currentUser,
        login,
        logout,
        userRole,
        userName,
        setUserRole,
        toggleRole,
        isTelegramVerified,
        verifyTelegramOtp,
        masterData,
        updateMasterData,
        profiles,
        createProfile,
        updateProfile,
        getProfileById,
        bankAccounts,
        updateBankAccount,
        addBankAccount,
        postTreasuryEntry,
        updateTreasuryEntry,
        logTreasuryAudit,
        reverseTransaction,
        cashBook,
        bankBook,
        centralLedger,
        totalCashBalance,
        totalBankBalance,
        postCentralTransaction,
        loans: companyLoans,
        personalLoans,
        financeEntries,
        financeAccounts,
        financeCashBalance,
        postFinanceEntry,
        addFinanceAccount,
        reverseFinanceEntry,
        updateFinanceEntry,
        logAudit,
        personalEntries,
        personalAccounts,
        personalCashBalance,
        chitEntries,
        chitAccounts,
        chitCashBalance,
        rentalEntries,
        rentalAccounts,
        rentalCashBalance,
        postDeptEntry,
        addDeptAccount,
        reverseDeptEntry,
        updateDeptEntry,
        createLoanApplication,
        updateLoan,
        sanctionLoan,
        rejectLoan,
        disburseLoan,
        collectLoanPayment,
        topUpLoan,
        closeLoan,
        chitSchemes,
        chitGroups,
        chitMembers,
        auctionRecords,
        createChitScheme,
        createChitGroup,
        updateChitScheme,
        deleteChitScheme,
        updateChitGroup,
        activateChitGroup,
        enrollChitMember,
        collectChitInstallment,
        recordAuctionWinner,
        closeChitGroup,
        parentProperties,
        childProperties,
        rentalAgreements,
        rentCollections,
        rentalDues,
        rentalSettlements,
        allocateTenant,
        uploadAgreementDocument,
        renewAgreement,
        collectRentalPayment,
        exitOccupancy,
        confirmHandover,
        recordSettlementPayment,
        processSettlementRefund,
        reviseSettlement,
        setSettlementHold,
        createParentProperty,
        createProperty,
        updateParentProperty,
        deleteParentProperty,
        updateChildProperty,
        deleteChildProperty,
        createRentalAgreement,
        updateRentalAgreement,
        reviseRent,
        renewLease,
        collectRent,
        closeLease,
        expenseCategories,
        expenses,
        createExpenseCategory,
        updateExpenseCategory,
        setExpenseCategoryActive,
        recordExpense,
        addDeptExpense,
        patchExpense,
        investments,
        updateInvestment,
        investmentTxns,
        createInvestment,
        recordInvestmentEntries,
        cancelInvestmentEntry,
        reverseInvestmentEntry,
        changeInvestmentClassification,
        setInvestmentStatus,
        investmentReminderDays,
        setInvestmentReminderDays,
        receivables,
        payables,
        recordReceivable,
        updateReceivable,
        recordReceivablePayment,
        recordPayable,
        updatePayable,
        recordPayablePayment,
        documents: notPersonal(documents),
        uploadDocument,
        deleteDocument,
        auditLogs: notPersonal(auditLogs),
        notifications: notPersonal(notifications),
        markNotificationAsRead,
        clearAllNotifications,
        sendTelegramSimulatedAlert,
        resetAllData,
      }}
    >
      {children}
    </ERPContext.Provider>
  );
};

export const useERP = (): ERPContextType => {
  const context = useContext(ERPContext);
  if (!context) {
    throw new Error('useERP must be used within an ERPProvider');
  }
  return context;
};

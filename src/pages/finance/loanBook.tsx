import React, { createContext, useContext } from 'react';
import { useERP } from '../../context/ERPContext';
import { Loan, LoanBook } from '../../types';

/**
 * The Finance screens serve two books: company Finance and Personal Finance. A page reads its book
 * from this context, so the same screens and business rules run against separate loans and ledgers.
 */
export interface LoanBookConfig {
  id: LoanBook;
  /** App tab id; sub-pages are `${tabId}_register`, `${tabId}_collections`, ... */
  tabId: 'finance' | 'personal_finance';
  /** Breadcrumb / module name. */
  label: string;
  /** Prefix for page titles ("Finance & Lending Overview"). */
  titlePrefix: string;
  receiptModule: string;
  /** How money moves in this book, for page copy. */
  fundsLabel: string;
}

export const COMPANY_BOOK: LoanBookConfig = {
  id: 'company',
  tabId: 'finance',
  label: 'Finance',
  titlePrefix: 'Finance & Lending',
  receiptModule: 'Finance (Lending) Module',
  fundsLabel: 'Finance Cashbook or Finance bank accounts',
};

export const PERSONAL_BOOK: LoanBookConfig = {
  id: 'personal',
  tabId: 'personal_finance',
  label: 'Personal Finance',
  titlePrefix: 'Personal Finance',
  receiptModule: 'Personal Finance Module',
  fundsLabel: 'personal cash or personal bank accounts',
};

/** Null outside a loan book: shared components (e.g. the cash/bank selector) then use the Central books. */
const LoanBookContext = createContext<LoanBookConfig | null>(null);

export const LoanBookProvider: React.FC<{ book: LoanBookConfig; children: React.ReactNode }> = ({ book, children }) => (
  <LoanBookContext.Provider value={book}>{children}</LoanBookContext.Provider>
);

/** `useERP()` scoped to the current loan book: loans, accounts and balances belong to that book only. */
export const useLoanBook = () => {
  const erp = useERP();
  const scoped = useContext(LoanBookContext);
  const book = scoped || COMPANY_BOOK;
  const personal = book.id === 'personal';
  // Company loan money moves through the Finance department books.
  const accounts = !scoped ? erp.bankAccounts : personal ? erp.personalAccounts : erp.financeAccounts;
  const cash = !scoped ? erp.totalCashBalance : personal ? erp.personalCashBalance : erp.financeCashBalance;
  return {
    ...erp,
    book,
    /** 'central' outside a loan book, else the book id. */
    scope: scoped ? book.id : ('central' as const),
    loans: personal ? erp.personalLoans : erp.loans,
    bankAccounts: accounts.filter(a => !scoped || a.status !== 'inactive'),
    totalCashBalance: cash,
    createLoanApplication: (data: Partial<Loan>) => erp.createLoanApplication({ ...data, book: personal ? 'personal' : undefined }),
    /** Sub-page id within this book, e.g. sub('register') → 'personal_finance_register'. */
    sub: (page: string) => `${book.tabId}_${page}`,
  };
};

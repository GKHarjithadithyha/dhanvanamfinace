import React, { useState } from 'react';
import { ERPProvider, useERP } from './context/ERPContext';
import { AppShell } from './components/layout/AppShell';

// Auth Page
import { LoginPage } from './pages/auth/LoginPage';

// Pages
import { Dashboard } from './pages/Dashboard';
import { CentralLedgerPage } from './pages/financialCore/CentralLedgerPage';

// Finance Sub-pages
import { FinanceOverviewPage } from './pages/finance/FinanceOverviewPage';
import { LoanApplicationsPage } from './pages/finance/LoanApplicationsPage';
import { LoanRegisterPage } from './pages/finance/LoanRegisterPage';
import { DisbursementsPage } from './pages/finance/DisbursementsPage';
import { LoanCollectionsPage } from './pages/finance/LoanCollectionsPage';
import { LoanTopUpsPage } from './pages/finance/LoanTopUpsPage';
import { LoanNPAPage } from './pages/finance/LoanNPAPage';
import { LoanClosurePage } from './pages/finance/LoanClosurePage';
import { NewLoanScreen } from './pages/finance/NewLoanScreen';
import { TreasuryProvider } from './pages/treasury/treasuryStore';
import { DeptBooksProvider, FinanceBooksProvider } from './pages/finance/books/financeBooksStore';
import { FinanceBankbookPage, FinanceCashbookPage, FinanceExpensesPage } from './pages/finance/books/FinanceBookPages';
import { CentralBankbook, CentralCashbook, FundTransfersPage, ReconciliationPage, TreasuryAuditTrail, TreasuryDashboard } from './pages/treasury/TreasuryPages';
import { COMPANY_BOOK, LoanBookConfig, LoanBookProvider, PERSONAL_BOOK } from './pages/finance/loanBook';
import { PersonalFinanceShell } from './pages/personalFinance/PersonalFinanceShell';

// Chit Fund
import { ChitModulePage } from './pages/chit/ChitModulePage';
import { ChitProvider } from './pages/chit/chitStore';

// Business Modules
import { RentalManagementPage } from './pages/rental/RentalManagementPage';
import { ExpensePage } from './pages/expense/ExpensePage';
import { InvestmentPage } from './pages/investment/InvestmentPage';
import { ReceivablesPayablesPage } from './pages/receivablesPayables/ReceivablesPayablesPage';

// Shared Pages
import { ProfileDirectoryPage } from './pages/shared/ProfileDirectoryPage';
import { CalendarPage } from './pages/shared/CalendarPage';
import { DocumentRepositoryPage } from './pages/shared/DocumentRepositoryPage';
import { ReportsPage } from './pages/shared/ReportsPage';
import { AuditLogPage } from './pages/shared/AuditLogPage';
import { MasterDataPage } from './pages/shared/MasterDataPage';

const getInitialStateFromHash = () => {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash) {
    const parts = hash.split('/');
    if (parts.length >= 2) {
      return { tab: parts[0], subTab: parts[1] };
    } else if (parts.length === 1) {
      return { tab: parts[0], subTab: '' };
    }
  }
  return { tab: 'dashboard', subTab: '' };
};

const AppContent: React.FC = () => {
  const { isAuthenticated } = useERP();

  const initialState = getInitialStateFromHash();
  const [currentTab, setCurrentTab] = useState<string>(initialState.tab);
  const [activeSubTab, setActiveSubTab] = useState<string>(initialState.subTab);

  React.useEffect(() => {
    const handleHashChange = () => {
      const state = getInitialStateFromHash();
      setCurrentTab(state.tab);
      setActiveSubTab(state.subTab);
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const handleNavigate = (tabId: string, subTabId?: string) => {
    const sub = subTabId || '';
    setCurrentTab(tabId);
    setActiveSubTab(sub);

    const hashStr = sub ? `${tabId}/${sub}` : tabId;
    if (window.location.hash !== `#${hashStr}`) {
      window.location.hash = hashStr;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /** Finance and Personal Finance run the same screens against their own loan book. */
  const renderLoanBook = (book: LoanBookConfig) => {
    const prefix = `${book.tabId}_`;
    const page = activeSubTab.startsWith(prefix) ? activeSubTab.slice(prefix.length) : activeSubTab;
    const view = (() => {
      switch (page) {
        case 'applications': return <LoanApplicationsPage onNavigate={handleNavigate} />;
        case 'register': return <LoanRegisterPage onNavigate={handleNavigate} />;
        case 'disbursement': return <DisbursementsPage onNavigate={handleNavigate} />;
        case 'collections': return <LoanCollectionsPage onNavigate={handleNavigate} />;
        case 'topup': return <LoanTopUpsPage onNavigate={handleNavigate} />;
        case 'npa': return <LoanNPAPage onNavigate={handleNavigate} />;
        case 'closure': return <LoanClosurePage onNavigate={handleNavigate} />;
        case 'new_loan': return <NewLoanScreen onClose={() => handleNavigate(book.tabId, `${prefix}applications`)} />;
        // Departmental books: Finance uses the app-wide provider, Personal Finance its own (personal_finance below).
        // The earlier Personal Ledger now lives in the Personal Finance Cashbook / Bankbook.
        case 'ledger':
        case 'cashbook': return <FinanceCashbookPage />;
        case 'bankbook': return <FinanceBankbookPage />;
        case 'expenses': return <FinanceExpensesPage />;
      }
      return <FinanceOverviewPage onNavigate={handleNavigate} />;
    })();
    return <LoanBookProvider key={book.id} book={book}>{view}</LoanBookProvider>;
  };

  const renderActiveView = () => {
    switch (currentTab) {
      case 'dashboard':
        return <Dashboard onNavigate={handleNavigate} />;

      case 'treasury':
        return <TreasuryDashboard onNavigate={handleNavigate} />;

      case 'cash_book':
        return <CentralCashbook />;

      case 'bank_book':
        return <CentralBankbook />;

      case 'fund_transfers':
        return <FundTransfersPage />;

      case 'reconciliation':
        return <ReconciliationPage />;

      case 'treasury_audit':
        return <TreasuryAuditTrail />;

      case 'central_ledger':
        return <CentralLedgerPage />;

      case 'finance':
        return renderLoanBook(COMPANY_BOOK);

      case 'personal_finance':
        return <PersonalFinanceShell><DeptBooksProvider dept="personal">{renderLoanBook(PERSONAL_BOOK)}</DeptBooksProvider></PersonalFinanceShell>;

      case 'chit':
        return <DeptBooksProvider dept="chit"><ChitModulePage initialSubTab={activeSubTab} onNavigate={handleNavigate} /></DeptBooksProvider>;

      case 'rental':
        return <DeptBooksProvider dept="rental"><RentalManagementPage initialSubTab={activeSubTab} onNavigate={handleNavigate} /></DeptBooksProvider>;

      case 'expense':
        return <ExpensePage initialSubTab={activeSubTab} onNavigate={handleNavigate} />;

      case 'investment':
        return <InvestmentPage initialSubTab={activeSubTab} onNavigate={handleNavigate} />;

      case 'receivables_payables':
        return <ReceivablesPayablesPage initialSubTab={activeSubTab} onNavigate={handleNavigate} />;

      case 'profiles':
        return <ProfileDirectoryPage key={activeSubTab} initialProfileId={activeSubTab} />;

      case 'calendar':
        return <CalendarPage />;

      case 'documents':
        return <DocumentRepositoryPage />;

      case 'reports':
        return <ReportsPage />;

      case 'audit_logs':
        return <AuditLogPage />;

      case 'master_data':
        return <MasterDataPage />;

      default:
        return <Dashboard onNavigate={handleNavigate} />;
    }
  };

  return (
    <ChitProvider>
      <TreasuryProvider>
      <FinanceBooksProvider>
      <AppShell
        currentTab={currentTab}
        activeSubTab={activeSubTab}
        onSelectTab={handleNavigate}
      >
        {renderActiveView()}
      </AppShell>
      </FinanceBooksProvider>
      </TreasuryProvider>
    </ChitProvider>
  );
};

export const App: React.FC = () => {
  return (
    <ERPProvider>
      <AppContent />
    </ERPProvider>
  );
};

export default App;

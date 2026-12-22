import React from 'react';
import { RentalOverview } from './RentalOverview';
import { PropertyManagement } from './PropertyManagement';
import { TenantAgreementManagement } from './TenantAgreementManagement';
import { CollectionManagement } from './CollectionManagement';
import { RentalExpenseManagement } from './RentalExpenseManagement';
import { PropertyHistory } from './PropertyHistory';
import { RentalFinancialReportsPage } from './RentalFinanceViews';
import { ModuleAuditTrailPage } from '../chit/ChitFinanceViews';
import { DeptReconciliationPage, DeptTransfersPage, FinanceBankbookPage, FinanceCashbookPage } from '../finance/books/FinanceBookPages';

interface RentalManagementPageProps {
  initialSubTab?: string;
  onNavigate?: (tabId: string, subTabId?: string, openInNewTab?: boolean) => void;
}

type View = 'overview' | 'properties' | 'tenants' | 'collections' | 'expenses' | 'history' | 'cashbook' | 'bankbook' | 'transfers' | 'reconciliation' | 'reports' | 'audit';

/**
 * Rental Management operations plus its departmental books (Cashbook, Bankbook, Fund Transfers, Reconciliation,
 * Reports, Audit Trail). Expense Management stays the only expense register; its payments post to the Rental books. Agreement renewal, expiry reminders, exit,
 * settlement, receipts, reports and the Cash/Bank Book postings live inside them as actions.
 * Old sub-tab ids from earlier navigation (bookmarked hashes) resolve to their new home.
 */
const SUBMODULE_BY_ID: Record<string, View> = {
  rental_cashbook: 'cashbook',
  rental_bankbook: 'bankbook',
  rental_fund_transfers: 'transfers',
  rental_reconciliation: 'reconciliation',
  rental_reports: 'reports',
  rental_audit: 'audit',
  rental_history: 'history',
  rental_overview: 'overview',
  overview: 'overview',
  rental_properties: 'properties',
  rental_parents: 'properties',
  parent_properties: 'properties',
  parents: 'properties',
  rental_units: 'properties',
  units: 'properties',
  rental_tenants: 'tenants',
  rental_agreements: 'tenants',
  lease_management: 'tenants',
  rental_collections: 'collections',
  collections: 'collections',
  rental_expenses: 'expenses',
};

export const RentalManagementPage: React.FC<RentalManagementPageProps> = ({ initialSubTab, onNavigate }) => {
  const view = SUBMODULE_BY_ID[initialSubTab || ''] || 'overview';

  switch (view) {
    case 'properties':
      return <PropertyManagement onNavigate={onNavigate} />;
    case 'tenants':
      return <TenantAgreementManagement onNavigate={onNavigate} />;
    case 'collections':
      return <CollectionManagement />;
    case 'expenses':
      return <RentalExpenseManagement />;
    case 'history':
      return <PropertyHistory onNavigate={onNavigate} />;
    case 'cashbook':
      return <FinanceCashbookPage />;
    case 'bankbook':
      return <FinanceBankbookPage />;
    case 'transfers':
      return <DeptTransfersPage />;
    case 'reconciliation':
      return <DeptReconciliationPage />;
    case 'reports':
      return <RentalFinancialReportsPage />;
    case 'audit':
      return <ModuleAuditTrailPage modules={['Rental']} module="Rental" />;
    default:
      return <RentalOverview onNavigate={onNavigate} />;
  }
};

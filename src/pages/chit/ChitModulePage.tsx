import React from 'react';
import { ChitOverviewPage } from './ChitOverviewPage';
import { SchemesGroupsPage } from './SchemesGroupsPage';
import { AuctionDetailsPage, MemberAllocationPage, PaymentCollectionPage, PrizeDisbursementPage } from './ChitSectionPages';
import { MemberLedgerPage } from './MemberLedgerPage';
import { SettlementReportsPage } from './SettlementReportsPage';
import { GroupWorkspacePage } from './GroupWorkspacePage';
import { useChit } from './chitStore';
import { ChitAuditTrailPage, ChitFinancialReportsPage } from './ChitFinanceViews';
import { DeptTransfersPage, FinanceBankbookPage, FinanceCashbookPage, FinanceExpensesPage } from '../finance/books/FinanceBookPages';

interface ChitModulePageProps {
  initialSubTab?: string;
  onNavigate?: (tabId: string, subTabId?: string) => void;
}

type Section = 'overview' | 'schemes_groups' | 'allocation' | 'collection' | 'auction' | 'prize' | 'member_ledger' | 'reports'
  | 'cashbook' | 'bankbook' | 'expenses' | 'transfers' | 'fin_reports' | 'audit';

/**
 * The Chit Fund module has eight sections plus a per-group workspace. Older sub-tab ids still
 * resolve (bookmarked hashes), and a bare group id or `group:<id>[:<tab>]` opens that group's workspace.
 */
const SECTION_BY_ID: Record<string, Section> = {
  chit_overview: 'overview',
  overview: 'overview',
  chit_schemes_groups: 'schemes_groups',
  chit_schemes: 'schemes_groups',
  chit_groups: 'schemes_groups',
  schemes: 'schemes_groups',
  groups: 'schemes_groups',
  chit_allocation: 'allocation',
  chit_members: 'allocation',
  members: 'allocation',
  chit_collection: 'collection',
  chit_auction: 'auction',
  chit_auctions: 'auction',
  auctions: 'auction',
  chit_prize: 'prize',
  chit_member_ledger: 'member_ledger',
  chit_reports: 'reports',
  chit_settlement: 'reports',
  // Financial management: the Chit Funds Cashbook / Bankbook / Expenses (shared departmental book pages).
  chit_cashbook: 'cashbook',
  chit_bankbook: 'bankbook',
  chit_expenses: 'expenses',
  chit_fund_transfers: 'transfers',
  chit_fin_reports: 'fin_reports',
  chit_audit: 'audit',
  chit_ledger: 'member_ledger',
};

export const ChitModulePage: React.FC<ChitModulePageProps> = ({ initialSubTab = '', onNavigate }) => {
  const { data } = useChit();

  const [head, id, tab] = initialSubTab.split(':');
  const workspaceId = head === 'group' ? id : data.groups.some(g => g.id === initialSubTab) ? initialSubTab : '';
  if (workspaceId) {
    return <GroupWorkspacePage key={`${workspaceId}:${tab || ''}`} groupId={workspaceId} initialTab={head === 'group' ? tab : undefined} onNavigate={onNavigate} />;
  }

  switch (SECTION_BY_ID[initialSubTab] || 'overview') {
    case 'schemes_groups':
      return <SchemesGroupsPage onNavigate={onNavigate} />;
    case 'allocation':
      return <MemberAllocationPage onNavigate={onNavigate} />;
    case 'collection':
      return <PaymentCollectionPage onNavigate={onNavigate} />;
    case 'auction':
      return <AuctionDetailsPage onNavigate={onNavigate} />;
    case 'prize':
      return <PrizeDisbursementPage onNavigate={onNavigate} />;
    case 'member_ledger':
      return <MemberLedgerPage onNavigate={onNavigate} />;
    case 'reports':
      return <SettlementReportsPage onNavigate={onNavigate} />;
    case 'cashbook':
      return <FinanceCashbookPage />;
    case 'bankbook':
      return <FinanceBankbookPage />;
    case 'expenses':
      return <FinanceExpensesPage />;
    case 'transfers':
      return <DeptTransfersPage />;
    case 'fin_reports':
      return <ChitFinancialReportsPage />;
    case 'audit':
      return <ChitAuditTrailPage />;
    default:
      return <ChitOverviewPage onNavigate={onNavigate} />;
  }
};

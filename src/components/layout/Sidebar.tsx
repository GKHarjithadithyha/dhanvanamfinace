import React, { useState } from 'react';
import {
  LayoutDashboard,
  CreditCard,
  Users2,
  Building,
  Receipt,
  TrendingUp,
  Scale,
  UserCheck,
  Calendar,
  FileText,
  BarChart3,
  History,
  Settings,
  ChevronDown,
  ChevronRight,
  Shield,
  LogOut,
  PiggyBank,
  Vault,
} from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { formatCurrency } from '../../utils/formatters';
import { useChit } from '../../pages/chit/chitStore';

interface SidebarProps {
  currentTab: string;
  activeSubTab?: string;
  onSelectTab: (tabId: string, subTabId?: string, openInNewTab?: boolean) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

interface SubNavItem {
  id: string;
  label: string;
  /** Child that opens its own top-level route (Central Treasury pages) instead of a sub-tab of the parent. */
  tab?: string;
  badge?: string;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  adminOnly?: boolean;
  subItems?: SubNavItem[];
}

/** Route-level pages grouped under the Central Treasury menu (keeps it open and active on these pages). */
const TREASURY_TABS = ['treasury', 'cash_book', 'bank_book', 'fund_transfers', 'reconciliation', 'treasury_audit', 'central_ledger'];

interface NavSection {
  label: string;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  activeSubTab,
  onSelectTab,
  isCollapsed,
}) => {
  const { userRole, userName, logout, totalCashBalance, totalBankBalance, loans, personalLoans } = useERP();
  const { data: chitData } = useChit();

  const pendingLoansCount = loans.filter(l => l.status === 'pending_approval').length;
  const pendingPersonalCount = personalLoans.filter(l => l.status === 'pending_approval').length;
  const formingChitCount = chitData.groups.filter(g => g.status === 'forming').length;

  // Multiple modules can be expanded independently
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({
    finance: true,
    chit: false,
    rental: false,
    expense: false,
    investment: false,
    receivables_payables: false,
  });

  React.useEffect(() => {
    if (currentTab) {
      setExpandedModules(prev => ({
        ...prev,
        [currentTab]: true,
        ...(TREASURY_TABS.includes(currentTab) ? { central_treasury: true } : {}),
      }));
    }
  }, [currentTab]);

  const toggleExpandModule = (moduleId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedModules(prev => ({ ...prev, [moduleId]: !prev[moduleId] }));
  };

  const navSections: NavSection[] = [
    {
      label: 'Main Overview',
      items: [
        { id: 'dashboard', label: 'Executive Dashboard', icon: LayoutDashboard },
      ],
    },
    {
      label: '',
      items: [
        {
          id: 'central_treasury',
          label: 'Central Treasury',
          icon: Vault,
          subItems: [
            { id: 'treasury', tab: 'treasury', label: 'Dashboard' },
            { id: 'cash_book', tab: 'cash_book', label: 'Cashbook', badge: formatCurrency(totalCashBalance) },
            { id: 'bank_book', tab: 'bank_book', label: 'Bankbook', badge: formatCurrency(totalBankBalance) },
            { id: 'fund_transfers', tab: 'fund_transfers', label: 'Fund Transfers' },
            { id: 'reconciliation', tab: 'reconciliation', label: 'Reconciliation' },
            { id: 'treasury_audit', tab: 'treasury_audit', label: 'Audit Trail' },
            { id: 'central_ledger', tab: 'central_ledger', label: 'Central Ledger' },
          ],
        },
      ],
    },
    {
      label: 'Business Modules',
      items: [
        {
          id: 'finance',
          label: 'Finance (Lending)',
          icon: CreditCard,
          badge: pendingLoansCount > 0 ? `${pendingLoansCount} Pending` : undefined,
          subItems: [
            { id: 'finance_overview', label: 'Overview' },
            { id: 'finance_applications', label: 'Loan Applications' },
            { id: 'finance_register', label: 'Loan Register' },
            { id: 'finance_disbursement', label: 'Disbursement' },
            { id: 'finance_collections', label: 'Collections' },
            { id: 'finance_topup', label: 'Top-Up' },
            { id: 'finance_npa', label: 'NPA' },
            { id: 'finance_closure', label: 'Loan Closure' },
            { id: 'finance_cashbook', label: 'Cashbook' },
            { id: 'finance_bankbook', label: 'Bankbook' },
            { id: 'finance_expenses', label: 'Expenses' },
          ],
        },
        {
          id: 'personal_finance',
          label: 'Personal Finance',
          icon: PiggyBank,
          adminOnly: true,
          badge: pendingPersonalCount > 0 ? `${pendingPersonalCount} Pending` : undefined,
          subItems: [
            { id: 'personal_finance_overview', label: 'Overview' },
            { id: 'personal_finance_applications', label: 'Loan Applications' },
            { id: 'personal_finance_register', label: 'Loan Register' },
            { id: 'personal_finance_disbursement', label: 'Disbursement' },
            { id: 'personal_finance_collections', label: 'Collections' },
            { id: 'personal_finance_topup', label: 'Top-Up' },
            { id: 'personal_finance_npa', label: 'NPA' },
            { id: 'personal_finance_closure', label: 'Loan Closure' },
            { id: 'personal_finance_cashbook', label: 'Cashbook' },
            { id: 'personal_finance_bankbook', label: 'Bankbook' },
            { id: 'personal_finance_expenses', label: 'Expenses' },
          ],
        },
        {
          id: 'chit',
          label: 'Chit Fund Management',
          icon: Users2,
          badge: formingChitCount > 0 ? `${formingChitCount} Forming` : undefined,
          subItems: [
            { id: 'chit_overview', label: 'Overview' },
            { id: 'chit_schemes_groups', label: 'Schemes & Groups' },
            { id: 'chit_allocation', label: 'Member Allocation' },
            { id: 'chit_collection', label: 'Payment Collection' },
            { id: 'chit_auction', label: 'Auction Details' },
            { id: 'chit_prize', label: 'Prize Disbursement' },
            { id: 'chit_member_ledger', label: 'Member Ledger' },
            { id: 'chit_cashbook', label: 'Cashbook' },
            { id: 'chit_bankbook', label: 'Bankbook' },
            { id: 'chit_expenses', label: 'Expenses' },
            { id: 'chit_fund_transfers', label: 'Fund Transfers' },
            { id: 'chit_reports', label: 'Reports' },
            { id: 'chit_fin_reports', label: 'Financial Reports' },
            { id: 'chit_audit', label: 'Audit Trail' },
          ],
        },
        {
          id: 'rental',
          label: 'Rental Management',
          icon: Building,
          subItems: [
            { id: 'rental_overview', label: 'Overview Dashboard' },
            { id: 'rental_properties', label: 'Property Management' },
            { id: 'rental_tenants', label: 'Tenant & Agreement Management' },
            { id: 'rental_collections', label: 'Collection Management' },
            { id: 'rental_expenses', label: 'Expense Management' },
            { id: 'rental_history', label: 'Property History' },
            { id: 'rental_cashbook', label: 'Cashbook' },
            { id: 'rental_bankbook', label: 'Bankbook' },
            { id: 'rental_fund_transfers', label: 'Fund Transfers' },
            { id: 'rental_reconciliation', label: 'Reconciliation' },
            { id: 'rental_reports', label: 'Reports' },
            { id: 'rental_audit', label: 'Audit Trail' },
          ],
        },
        {
          id: 'expense',
          label: 'Expenses',
          icon: Receipt,
          subItems: [
            { id: 'expense_overview', label: 'Dashboard' },
            { id: 'expense_register', label: 'All Expenses' },
            { id: 'expense_entry', label: 'Create Expense' },
            { id: 'expense_categories', label: 'Expense Categories' },
            { id: 'expense_details', label: 'Reports' },
            { id: 'expense_audit', label: 'Audit Trail' },
          ],
        },
        {
          id: 'investment',
          label: 'Investments',
          icon: TrendingUp,
          subItems: [
            { id: 'investment_overview', label: 'Overview' },
            { id: 'investment_register', label: 'Investment Register' },
            { id: 'investment_schedule', label: 'Schedule & Reminders' },
            { id: 'investment_reports', label: 'Reports' },
          ],
        },
        {
          id: 'receivables_payables',
          label: 'Receivables & Payables',
          icon: Scale,
          subItems: [
            { id: 'rp_overview', label: 'Overview' },
            { id: 'rp_receivables', label: 'Receivables' },
            { id: 'rp_payables', label: 'Payables' },
            { id: 'rp_payments', label: 'Collections / Payments' },
            { id: 'rp_outstanding', label: 'Outstanding & Ageing' },
          ],
        },
      ],
    },
    {
      label: 'Shared Platform Services',
      items: [
        { id: 'profiles', label: 'Profile Master', icon: UserCheck },
        { id: 'calendar', label: 'Shared Calendar', icon: Calendar },
        { id: 'documents', label: 'Document Repository', icon: FileText },
        { id: 'reports', label: 'Reports & Money Flow', icon: BarChart3 },
        { id: 'audit_logs', label: 'Audit Log Viewer', icon: History },
        { id: 'master_data', label: 'Settings & Master Data', icon: Settings, adminOnly: true },
      ],
    },
  ];

  return (
    <aside
      className={`bg-white text-slate-700 flex flex-col shrink-0 border-r border-slate-200/90 shadow-2xs transition-all duration-200 z-30 ${
        isCollapsed ? 'w-16' : 'w-64'
      }`}
    >
      {/* Brand Header */}
      <div className="h-16 flex items-center px-4 border-b border-slate-200/80 bg-slate-50/70 shrink-0">
        <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shadow-xs shrink-0 tracking-wider">
          DF
        </div>
        {!isCollapsed && (
          <div className="ml-3 overflow-hidden">
            <h1 className="font-bold text-sm text-slate-900 tracking-tight leading-tight truncate">
              DHAVANAM FINANCE
            </h1>
            <p className="text-[10px] text-emerald-700 font-mono tracking-wider font-semibold uppercase">
              PBMS Enterprise ERP
            </p>
          </div>
        )}
      </div>

      {/* Nav List */}
      <div className="flex-1 overflow-y-auto py-3 px-2 space-y-4 scrollbar-thin">
        {navSections.map((section, sIdx) => {
          const visibleItems = section.items.filter(item => {
            if (item.adminOnly && userRole !== 'admin') return false;
            return true;
          });

          if (visibleItems.length === 0) return null;

          return (
            <div key={sIdx}>
              {!isCollapsed && section.label && (
                <h3 className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 font-mono">
                  {section.label}
                </h3>
              )}
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const isActiveModule = currentTab === item.id || Boolean(item.subItems?.some(s => s.tab === currentTab));
                  const hasSubItems = Boolean(item.subItems && item.subItems.length > 0);
                  const isExpanded = expandedModules[item.id] ?? false;

                  return (
                    <div key={item.id} className="space-y-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          const first = item.subItems?.[0];
                          if (first?.tab) {
                            // Parent of route-level children: toggles open/closed; collapsed rail opens the first page.
                            if (isCollapsed) onSelectTab(first.tab);
                            else toggleExpandModule(item.id, e);
                          } else if (hasSubItems && !isCollapsed) {
                            toggleExpandModule(item.id, e);
                            onSelectTab(item.id, item.subItems![0].id);
                          } else if (hasSubItems && isCollapsed) {
                            onSelectTab(item.id, item.subItems![0].id);
                          } else {
                            onSelectTab(item.id);
                          }
                        }}
                        title={isCollapsed ? item.label : undefined}
                        aria-expanded={hasSubItems && !isCollapsed ? isExpanded : undefined}
                        className={`w-full flex items-center px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all group ${
                          isActiveModule
                            ? 'bg-slate-100 text-slate-900 font-semibold'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className={`w-4 h-4 shrink-0 ${isActiveModule ? 'text-emerald-600' : 'text-slate-400 group-hover:text-slate-600'}`} />

                        {!isCollapsed && (
                          <div className="ml-2.5 flex-1 flex items-center justify-between text-left truncate">
                            <span className="truncate">{item.label}</span>
                            <div className="flex items-center space-x-1">
                              {item.badge && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-mono font-semibold">
                                  {item.badge}
                                </span>
                              )}
                              {hasSubItems && (
                                <span className="p-0.5 text-slate-400">
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </button>

                      {/* Submenu with vertical guide line */}
                      {!isCollapsed && hasSubItems && isExpanded && (
                        <div className="ml-5 pl-2.5 border-l border-slate-200 space-y-0.5 my-0.5">
                          {item.subItems!.map((sub) => {
                            // A group workspace (#chit/group:<id>) belongs under Schemes & Groups.
                            const currentSub = item.id === 'chit' && activeSubTab?.startsWith('group:') ? 'chit_schemes_groups' : activeSubTab;
                            const isSubActive = sub.tab ? currentTab === sub.tab : isActiveModule && currentSub === sub.id;
                            return (
                              <button
                                key={sub.id}
                                type="button"
                                onClick={() => (sub.tab ? onSelectTab(sub.tab) : onSelectTab(item.id, sub.id))}
                                aria-current={isSubActive ? 'page' : undefined}
                                className={`w-full text-left px-2.5 py-1 rounded-md text-[11px] transition-all truncate ${sub.badge ? 'flex items-center justify-between gap-2' : 'block'} ${
                                  isSubActive
                                    ? 'bg-emerald-50 text-emerald-800 font-semibold'
                                    : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100/60'
                                }`}
                              >
                                <span className="truncate">{sub.label}</span>
                                {sub.badge && (
                                  <span className="text-[10px] px-1.5 rounded bg-slate-100 text-slate-600 font-mono font-semibold shrink-0">{sub.badge}</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* User Footer */}
      <div className="p-3 border-t border-slate-200/80 bg-slate-50/80 shrink-0">
        {!isCollapsed ? (
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2 overflow-hidden">
              <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${userRole === 'admin' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              <div className="text-left overflow-hidden">
                <p className="text-xs font-semibold text-slate-800 truncate leading-none">
                  {userName}
                </p>
                <p className="text-[10px] text-slate-400 capitalize mt-0.5">
                  {userRole} Account
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
              title="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={logout}
            className="flex justify-center w-full text-slate-400 hover:text-rose-600"
            title="Logout"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </aside>
  );
};

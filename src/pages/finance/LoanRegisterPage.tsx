import React, { useState } from 'react';
import { useLoanBook } from './loanBook';
import { PageHeader } from '../../components/common/PageHeader';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/common/Modal';
import { CashBankSelector } from '../../components/common/CashBankSelector';
import { PaymentMode } from '../../types';
import { formatCurrency } from '../../utils/formatters';
import {
  Plus,
  ArrowUpCircle,
  Archive,
} from 'lucide-react';

import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { LoanCollectionManagement } from '../../components/finance/LoanCollectionManagement';

interface LoanRegisterPageProps {
  onNavigate?: (tabId: string, subTabId?: string) => void;
}

export const LoanRegisterPage: React.FC<LoanRegisterPageProps> = ({ onNavigate }) => {
  const {
    loans,
    getProfileById,
    sanctionLoan,
    disburseLoan,
    topUpLoan,
    closeLoan,
    bankAccounts,
    book,
    sub,
  } = useLoanBook();

  const [selectedLoanId, setSelectedLoanId] = useState<string>(loans[0]?.id || '');
  const [isConfirmCloseOpen, setIsConfirmCloseOpen] = useState(false);

  // Modals state
  const [isSanctionOpen, setIsSanctionOpen] = useState(false);
  const [isDisbursementOpen, setIsDisbursementOpen] = useState(false);
  const [isTopUpOpen, setIsTopUpOpen] = useState(false);

  // Form states
  const [sanctionRemarks, setSanctionRemarks] = useState('Verified KYC and property documents. Approved.');
  const [disburseMode, setDisburseMode] = useState<PaymentMode>('bank');
  const [disburseBankId, setDisburseBankId] = useState<string>(bankAccounts[0]?.id || '');

  // Top-Up
  const [topUpAmount, setTopUpAmount] = useState('50000');
  const [topUpMode, setTopUpMode] = useState<PaymentMode>('bank');
  const [topUpBankId, setTopUpBankId] = useState<string>(bankAccounts[0]?.id || '');
  const [topUpRemarks, setTopUpRemarks] = useState('Additional principal sanctioned for shop inventory');

  const selectedLoan = loans.find(l => l.id === selectedLoanId) || loans[0];
  const borrower = selectedLoan ? getProfileById(selectedLoan.profileId) : undefined;

  const handleNewLoanClick = () => {
    if (onNavigate) {
      onNavigate(book.tabId, sub('new_loan'));
    } else {
      window.location.hash = `${book.tabId}/${sub('new_loan')}`;
    }
  };

  const handleDisbursementSubmit = () => {
    if (!selectedLoan) return;
    disburseLoan(selectedLoan.id, disburseMode, disburseBankId);
    setIsDisbursementOpen(false);
  };

  const handleTopUpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoan) return;
    topUpLoan(selectedLoan.id, Number(topUpAmount), topUpMode, topUpBankId, topUpRemarks);
    setIsTopUpOpen(false);
  };

  const handleConfirmCloseSubmit = () => {
    if (!selectedLoan) return;
    closeLoan(selectedLoan.id);
    setIsConfirmCloseOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Master Loan Register & Repayment Workspace"
        subtitle="Full loan lifecycle: onboarding, sanction, disbursement, dual-stream interest recalculation on pending principal, top-up, and closure."
        breadcrumbs={[{ label: 'Business Modules' }, { label: book.label }, { label: 'Loan Register' }]}
        actions={
          <button
            type="button"
            onClick={handleNewLoanClick}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>New Loan Application</span>
          </button>
        }
      />

      {/* Loan Collection Management (also available under Collection) */}
      <LoanCollectionManagement
        selectedLoanId={selectedLoanId}
        onSelectLoan={setSelectedLoanId}
        extraActions={loan => (
          <>
            {loan.status === 'pending_approval' && (
              <button
                type="button"
                onClick={() => setIsSanctionOpen(true)}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-xs"
              >
                Sanction / Underwrite
              </button>
            )}

            {loan.status === 'pending_approval' && (
              <button
                type="button"
                onClick={() => setIsDisbursementOpen(true)}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs"
              >
                Disburse Funds
              </button>
            )}

            {loan.status === 'active' && (
              <>
                <button
                  type="button"
                  onClick={() => setIsTopUpOpen(true)}
                  className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center space-x-1"
                >
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                  <span>Top-Up</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsConfirmCloseOpen(true)}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center space-x-1"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Close Loan</span>
                </button>
              </>
            )}
          </>
        )}
      />

      {/* MODALS */}
      {/* 1. Sanction Modal */}
      <Modal
        isOpen={isSanctionOpen}
        onClose={() => setIsSanctionOpen(false)}
        title="Underwrite & Sanction Loan"
        subtitle={`Rule BR-005: Dual approval workflow for Loan ID ${selectedLoan?.id}`}
        maxWidth="md"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-slate-500 font-medium">Borrower:</span>
            <p className="font-bold text-slate-900">{borrower?.name} — {formatCurrency(selectedLoan?.principalAmount || 0)}</p>
          </div>

          <div>
            <label className="block text-slate-700 font-semibold mb-1">Underwriter Remarks / Conditions</label>
            <textarea
              rows={3}
              value={sanctionRemarks}
              onChange={e => setSanctionRemarks(e.target.value)}
              className="w-full border border-slate-300 rounded-lg p-2 text-xs"
            />
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="button"
              onClick={() => {
                if (selectedLoan) sanctionLoan(selectedLoan.id, sanctionRemarks);
                setIsSanctionOpen(false);
              }}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-xs"
            >
              Sanction & Approve
            </button>
          </div>
        </div>
      </Modal>

      {/* 2. Disbursement Modal */}
      <Modal
        isOpen={isDisbursementOpen}
        onClose={() => setIsDisbursementOpen(false)}
        title="Disburse Loan Funds"
        subtitle={`Rule BR-006: Transfer principal amount ${formatCurrency(selectedLoan?.principalAmount || 0)} to borrower.`}
        maxWidth="md"
      >
        <div className="space-y-4 text-xs">
          <CashBankSelector
            mode={disburseMode}
            onModeChange={setDisburseMode}
            selectedBankAccountId={disburseBankId}
            onBankChange={setDisburseBankId}
          />

          <div className="flex justify-end space-x-2">
            <button
              type="button"
              onClick={() => setIsDisbursementOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDisbursementSubmit}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs"
            >
              Confirm Disbursement
            </button>
          </div>
        </div>
      </Modal>

      {/* 4. Top-Up Modal */}
      <Modal
        isOpen={isTopUpOpen}
        onClose={() => setIsTopUpOpen(false)}
        title="Top-Up Loan (Additional Principal)"
        subtitle={`Rule BR-012: Additional principal added under SAME Loan ID ${selectedLoan?.id}`}
        maxWidth="lg"
      >
        <form onSubmit={handleTopUpSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-700 font-semibold mb-1">Additional Principal Amount (₹) *</label>
            <input
              type="number"
              value={topUpAmount}
              onChange={e => setTopUpAmount(e.target.value)}
              className="w-full border border-slate-300 rounded-lg p-2 font-mono font-bold"
              required
            />
          </div>

          <CashBankSelector
            mode={topUpMode}
            onModeChange={setTopUpMode}
            selectedBankAccountId={topUpBankId}
            onBankChange={setTopUpBankId}
          />

          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="button"
              onClick={() => setIsTopUpOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-semibold shadow-xs"
            >
              Confirm Top-Up Disbursement
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Loan Closure Dialog */}
      <ConfirmDialog
        isOpen={isConfirmCloseOpen}
        onClose={() => setIsConfirmCloseOpen(false)}
        onConfirm={handleConfirmCloseSubmit}
        title="Confirm Formal Loan Closure"
        description={`Are you sure you want to officially CLOSE loan ${selectedLoan?.id}?`}
        variant="warning"
      />

    </div>
  );
};

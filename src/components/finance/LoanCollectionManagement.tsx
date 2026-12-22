import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Receipt } from 'lucide-react';
import { useLoanBook } from '../../pages/finance/loanBook';
import { StatusBadge } from '../common/StatusBadge';
import { Modal } from '../common/Modal';
import { CashBankSelector } from '../common/CashBankSelector';
import { ReceiptModal, ReceiptData } from '../common/ReceiptModal';
import { Tabs } from '../common/Tabs';
import { CollectionScheduleTable } from './CollectionScheduleTable';
import { CollectionScheduleItem, Loan, PaymentMode } from '../../types';
import { formatCurrency, calculateMonthlyInterest } from '../../utils/formatters';

/**
 * Loan Collection Management: loan directory, collection schedule, repayment ledger and payment entry.
 * Shared by Register Loan and Collection, so both read and write the same loan records of the current book.
 */

const overdueDaysOf = (dueDateStr: string) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dueDateStr);
  due.setHours(0, 0, 0, 0);
  const days = Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
  return days > 0 ? days : 0;
};

/** The generated schedule for a loan, with the operator's saved penalty / payment edits applied. */
const buildSchedule = (loan: Loan): CollectionScheduleItem[] => {
  const numCycles = loan.collectionFrequency === 'monthly' ? 12 : 10;
  const basePrincipal = loan.pendingPrincipal || loan.principalAmount || 100000;
  const principalPerCycle = Math.round(basePrincipal / numCycles);
  const officialRate = loan.officialInterestRate || 0;
  const operationalRate = loan.nonAccountedInterestRate || 0;

  let cycleOfficialInterest = 0;
  let cycleOperationalInterest = 0;

  if (loan.collectionFrequency === 'monthly') {
    cycleOfficialInterest = Math.round((basePrincipal * (officialRate / 100)) / 12);
    cycleOperationalInterest = Math.round((basePrincipal * (operationalRate / 100)) / 12);
  } else if (loan.collectionFrequency === 'weekly') {
    cycleOfficialInterest = Math.round((basePrincipal * (officialRate / 100)) / 52);
    cycleOperationalInterest = Math.round((basePrincipal * (operationalRate / 100)) / 52);
  } else {
    cycleOfficialInterest = Math.round((basePrincipal * (officialRate / 100)) / 365);
    cycleOperationalInterest = Math.round((basePrincipal * (operationalRate / 100)) / 365);
  }

  const cycleTotalInterest = cycleOfficialInterest + cycleOperationalInterest;
  const pen = loan.manualPenalty || 0;
  const startDate = loan.firstCollectionDate ? new Date(loan.firstCollectionDate) : new Date();

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const sched: CollectionScheduleItem[] = [];
  for (let i = 1; i <= numCycles; i++) {
    const d = new Date(startDate);
    if (loan.collectionFrequency === 'monthly') {
      d.setMonth(d.getMonth() + (i - 1));
    } else if (loan.collectionFrequency === 'weekly') {
      d.setDate(d.getDate() + (i - 1) * 7);
    } else {
      d.setDate(d.getDate() + (i - 1));
    }

    const dueDateStr = d.toISOString().slice(0, 10);
    const due = new Date(dueDateStr);
    due.setHours(0, 0, 0, 0);
    const isPast = due.getTime() < today.getTime();
    const overdueDays = isPast ? Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24)) : 0;

    const isLast = i === numCycles;
    const prin = isLast ? Math.max(0, basePrincipal - principalPerCycle * (numCycles - 1)) : principalPerCycle;
    const cyclePen = i === 1 ? pen : 0;
    const totalDue = Math.round(prin + cycleTotalInterest + cyclePen);

    let status: CollectionScheduleItem['status'] = 'PENDING';
    let amountPaid = 0;
    if (i === 1 && loan.totalPrincipalCollected > 0) {
      amountPaid = totalDue;
      status = 'PAID';
    } else if (amountPaid > 0 && amountPaid < totalDue) {
      status = 'PARTIAL';
    } else if (overdueDays > 0) {
      status = 'OVERDUE';
    } else {
      status = 'PENDING';
    }

    const bal = Math.max(0, totalDue - amountPaid);

    const item: CollectionScheduleItem = {
      installmentNumber: i,
      dueDate: dueDateStr,
      principal: prin,
      interest: cycleTotalInterest,
      officialInterest: cycleOfficialInterest,
      operationalInterest: cycleOperationalInterest,
      penalty: cyclePen,
      totalDue,
      amountPaid,
      balance: bal,
      status,
      overdueDays,
    };

    // Saved edits use the same rules as editing a row in the schedule table.
    const edit = loan.scheduleEdits?.[i];
    if (edit) {
      const editedTotal = Math.round(item.principal + item.interest + edit.penalty);
      const editedOverdue = overdueDaysOf(item.dueDate);
      item.penalty = edit.penalty;
      item.totalDue = editedTotal;
      item.amountPaid = edit.amountPaid;
      item.balance = Math.max(0, editedTotal - edit.amountPaid);
      item.overdueDays = editedOverdue;
      item.status =
        edit.amountPaid >= editedTotal && editedTotal > 0 ? 'PAID'
        : edit.amountPaid > 0 && edit.amountPaid < editedTotal ? 'PARTIAL'
        : editedOverdue > 0 ? 'OVERDUE'
        : 'PENDING';
    }
    sched.push(item);
  }
  return sched;
};

interface LoanCollectionManagementProps {
  selectedLoanId: string;
  onSelectLoan: (id: string) => void;
  /** Extra lifecycle buttons for the selected loan (Register Loan adds sanction, disbursement, top-up, closure). */
  extraActions?: (loan: Loan) => React.ReactNode;
}

export const LoanCollectionManagement: React.FC<LoanCollectionManagementProps> = ({ selectedLoanId, onSelectLoan, extraActions }) => {
  const { loans, userRole, getProfileById, collectLoanPayment, updateLoan, bankAccounts, book } = useLoanBook();

  const [activeTab, setActiveTab] = useState<'schedule' | 'ledger'>('schedule');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [isCollectionOpen, setIsCollectionOpen] = useState(false);
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);

  // Collection
  const [colPrincipal, setColPrincipal] = useState('');
  const [colOfficialInt, setColOfficialInt] = useState('');
  const [colNonAccountedInt, setColNonAccountedInt] = useState('');
  const [colPenalty, setColPenalty] = useState('');
  const [colMode, setColMode] = useState<PaymentMode>('cash');
  const [colBankId, setColBankId] = useState<string>(bankAccounts[0]?.id || '');
  const [colRemarks, setColRemarks] = useState('');

  const selectedLoan = loans.find(l => l.id === selectedLoanId) || loans[0];
  const borrower = selectedLoan ? getProfileById(selectedLoan.profileId) : undefined;

  // Keep the parent's selection in step when it falls back to the first loan.
  useEffect(() => {
    if (selectedLoan && selectedLoan.id !== selectedLoanId) onSelectLoan(selectedLoan.id);
  }, [selectedLoan, selectedLoanId, onSelectLoan]);

  const filteredLoans = loans.filter(l => {
    if (statusFilter !== 'all' && l.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const p = getProfileById(l.profileId);
      const matchId = l.id.toLowerCase().includes(q);
      const matchName = p?.name.toLowerCase().includes(q);
      return matchId || matchName;
    }
    return true;
  });

  const monthlyOfficialInterestDue = selectedLoan
    ? calculateMonthlyInterest(selectedLoan.pendingPrincipal, selectedLoan.officialInterestRate)
    : 0;

  const monthlyNonAccountedInterestDue = selectedLoan
    ? calculateMonthlyInterest(selectedLoan.pendingPrincipal, selectedLoan.nonAccountedInterestRate)
    : 0;

  // Derived from the loan record, so every access point shows the same schedule.
  const selectedLoanSchedule = useMemo(() => (selectedLoan ? buildSchedule(selectedLoan) : []), [selectedLoan]);

  /** Saves the edited rows on the loan; the schedule above re-derives from it everywhere. */
  const handleUpdateSchedule = (updated: CollectionScheduleItem[]) => {
    if (!selectedLoan) return;
    const edits = { ...(selectedLoan.scheduleEdits || {}) };
    updated.forEach(item => {
      const before = selectedLoanSchedule.find(s => s.installmentNumber === item.installmentNumber);
      if (before && (before.penalty !== item.penalty || before.amountPaid !== item.amountPaid)) {
        edits[item.installmentNumber] = { penalty: item.penalty, amountPaid: item.amountPaid };
      }
    });
    updateLoan(selectedLoan.id, { scheduleEdits: edits });
  };

  const handleCollectionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoan) return;

    const p = Number(colPrincipal) || 0;
    const offInt = Number(colOfficialInt) || 0;
    const nonOffInt = Number(colNonAccountedInt) || 0;
    const pen = Number(colPenalty) || 0;

    const receiptNum = collectLoanPayment(selectedLoan.id, {
      principal: p,
      officialInterest: offInt,
      nonAccountedInterest: nonOffInt,
      penalty: pen,
      otherCharges: 0,
      mode: colMode,
      bankAccountId: colBankId,
      remarks: colRemarks,
    });

    setReceiptData({
      receiptNumber: receiptNum,
      date: new Date().toISOString().slice(0, 10),
      customerName: borrower?.name || 'Borrower',
      profileId: borrower?.id,
      moduleName: book.receiptModule,
      sourceRecordId: selectedLoan.id,
      totalAmount: p + offInt + nonOffInt + pen,
      paymentMode: colMode.toUpperCase(),
      collectedBy: userRole === 'admin' ? 'Administrator' : 'Employee',
      allocations: [
        { label: 'Principal Reduction', amount: p },
        { label: 'Official Interest (Accounted)', amount: offInt },
        { label: 'Operational Interest (Non-Accounted)', amount: nonOffInt },
        { label: 'Overdue Penalty', amount: pen },
      ].filter(a => a.amount > 0),
      remarks: colRemarks,
    });

    setIsCollectionOpen(false);
    setColPrincipal('');
    setColOfficialInt('');
    setColNonAccountedInt('');
    setColPenalty('');
    setColRemarks('');
  };

  return (
    <>
      {/* Main Workspace Layout (Left: Directory, Right: Lifecycle Workspace) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Panel: Customer / Loan Directory */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-3.5 border-b border-slate-100 bg-slate-50/50 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Loans Directory ({filteredLoans.length})
              </span>
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="text-[11px] border border-slate-300 rounded-lg px-2 py-0.5 bg-white text-slate-700"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="pending_approval">Pending Approval</option>
                <option value="npa">NPA (&gt;90 Days)</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Search loan ID or customer name..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
            />
          </div>

          <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
            {filteredLoans.map(loan => {
              const p = getProfileById(loan.profileId);
              const isSelected = loan.id === selectedLoan?.id;

              return (
                <div
                  key={loan.id}
                  onClick={() => onSelectLoan(loan.id)}
                  className={`p-3.5 cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-emerald-50/60 border-l-4 border-emerald-600'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-slate-900">{loan.id}</span>
                    <StatusBadge status={loan.status} />
                  </div>

                  <div className="mt-1 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 truncate max-w-[140px]">{p?.name || 'Customer'}</span>
                    <span className="font-mono text-slate-600 font-medium">
                      {formatCurrency(loan.pendingPrincipal)}
                    </span>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                    <span>Rate: {loan.officialInterestRate}% + {loan.nonAccountedInterestRate}%</span>
                    <span className="capitalize text-slate-400">{loan.collectionFrequency}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Panel: Loan Lifecycle & Repayment Workspace */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-6">
          {selectedLoan ? (
            <>
              {/* Header info */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
                <div className="space-y-1">
                  <div className="flex items-center space-x-3">
                    <h2 className="text-lg font-bold text-slate-900 font-mono">{selectedLoan.id}</h2>
                    <StatusBadge status={selectedLoan.status} />
                  </div>
                  <p className="text-xs text-slate-500">
                    Borrower: <span className="font-semibold text-slate-800">{borrower?.name}</span> ({borrower?.mobile || borrower?.primaryPhone})
                  </p>
                </div>

                {/* Lifecycle Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {selectedLoan.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => {
                        setColPrincipal('0');
                        setColOfficialInt(String(monthlyOfficialInterestDue));
                        setColNonAccountedInt(String(monthlyNonAccountedInterestDue));
                        setIsCollectionOpen(true);
                      }}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center space-x-1"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>Collect Payment</span>
                    </button>
                  )}
                  {extraActions?.(selectedLoan)}
                </div>
              </div>

              {/* Loan Financial Summary Cards */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-xs text-slate-500 font-medium">Pending Principal</span>
                    <p className="text-base font-bold font-mono text-slate-900">{formatCurrency(selectedLoan.pendingPrincipal)}</p>
                    <span className="text-[10px] text-slate-400">
                      Applied: {formatCurrency(selectedLoan.principalAmount)}
                      {selectedLoan.deductedAmount ? ` (Ded: ${formatCurrency(selectedLoan.deductedAmount)})` : ''}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-blue-50/50 border border-blue-200/80 space-y-1">
                    <span className="text-xs text-blue-700 font-medium">Official Interest</span>
                    <p className="text-base font-bold font-mono text-blue-900">{formatCurrency(monthlyOfficialInterestDue)} / mo</p>
                    <span className="text-[10px] text-blue-600 font-mono">Rate: {selectedLoan.officialInterestRate}% p.a.</span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200/80 space-y-1">
                    <span className="text-xs text-amber-700 font-medium">Operational Interest</span>
                    <p className="text-base font-bold font-mono text-amber-900">{formatCurrency(monthlyNonAccountedInterestDue)} / mo</p>
                    <span className="text-[10px] text-amber-600 font-mono">Rate: {selectedLoan.nonAccountedInterestRate}% p.a.</span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-purple-50/50 border border-purple-200/80 space-y-1">
                    <span className="text-xs text-purple-700 font-medium">Pledged Collateral</span>
                    <p className="text-xs font-semibold text-purple-950 truncate" title={selectedLoan.collateralDetails}>
                      {selectedLoan.collateralDetails}
                    </p>
                    <span className="text-[10px] text-purple-600 font-mono capitalize">
                      Freq: {selectedLoan.collectionFrequency}
                    </span>
                  </div>
                </div>

                {/* Sub-tabs: Collection Schedule and Repayment Ledger */}
                <Tabs
                  tabs={[
                    { id: 'schedule', label: 'Collection Schedule' },
                    { id: 'ledger', label: 'Repayment Ledger' },
                  ]}
                  activeTab={activeTab}
                  onChange={(tab) => setActiveTab(tab as 'schedule' | 'ledger')}
                />

                {activeTab === 'schedule' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Calendar className="w-4 h-4 text-emerald-600" />
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                          Active Collection Schedule
                        </h4>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">
                        First Due Date: <strong>{selectedLoan.firstCollectionDate || '—'}</strong>
                      </span>
                    </div>

                    <CollectionScheduleTable
                      schedule={selectedLoanSchedule}
                      onUpdateSchedule={handleUpdateSchedule}
                    />
                  </div>
                )}

                {activeTab === 'ledger' && (
                  <div className="space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Repayment & Transaction History</h4>
                    <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white shadow-2xs">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider bg-slate-50">
                            <th className="p-2.5">Date</th>
                            <th className="p-2.5">Principal Red.</th>
                            <th className="p-2.5">Official Int</th>
                            <th className="p-2.5">Non-Acc Int</th>
                            <th className="p-2.5">Penalty</th>
                            <th className="p-2.5">Mode</th>
                            <th className="p-2.5">Receipt #</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          <tr>
                            <td colSpan={7} className="p-5 text-center text-slate-400 text-xs">
                              No repayments recorded yet for this loan account.
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="p-12 text-center text-slate-400 text-xs">
              Select a loan account from the directory on the left.
            </div>
          )}
        </div>
      </div>

      {/* Collection Modal */}
      <Modal
        isOpen={isCollectionOpen}
        onClose={() => setIsCollectionOpen(false)}
        title="Record Loan Repayment"
        subtitle={`Rule BR-010: Collect interest and/or principal reduction for Loan ${selectedLoan?.id}`}
        maxWidth="lg"
      >
        <form onSubmit={handleCollectionSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-semibold mb-1">Principal Reduction (₹)</label>
              <input
                type="number"
                placeholder="e.g. 50000"
                value={colPrincipal}
                onChange={e => setColPrincipal(e.target.value)}
                className="w-full border border-slate-300 rounded-lg p-2 font-mono"
              />
            </div>

            <div>
              <label className="block text-blue-900 font-semibold mb-1">Official Interest (Accounted) (₹)</label>
              <input
                type="number"
                value={colOfficialInt}
                onChange={e => setColOfficialInt(e.target.value)}
                className="w-full border border-blue-300 rounded-lg p-2 font-mono bg-blue-50/20"
              />
            </div>

            <div>
              <label className="block text-purple-900 font-semibold mb-1">Non-Accounted Interest (₹)</label>
              <input
                type="number"
                value={colNonAccountedInt}
                onChange={e => setColNonAccountedInt(e.target.value)}
                className="w-full border border-purple-300 rounded-lg p-2 font-mono bg-purple-50/20"
              />
            </div>

            <div>
              <label className="block text-rose-900 font-semibold mb-1">Penalty / Late Fee (₹)</label>
              <input
                type="number"
                placeholder="0"
                value={colPenalty}
                onChange={e => setColPenalty(e.target.value)}
                className="w-full border border-rose-300 rounded-lg p-2 font-mono bg-rose-50/20"
              />
            </div>
          </div>

          <CashBankSelector
            mode={colMode}
            onModeChange={setColMode}
            selectedBankAccountId={colBankId}
            onBankChange={setColBankId}
          />

          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="button"
              onClick={() => setIsCollectionOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold shadow-xs"
            >
              Submit & Print Receipt
            </button>
          </div>
        </form>
      </Modal>

      {/* Official Receipt Modal */}
      <ReceiptModal
        isOpen={Boolean(receiptData)}
        onClose={() => setReceiptData(null)}
        data={receiptData}
      />
    </>
  );
};

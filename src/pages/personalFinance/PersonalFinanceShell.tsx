import React from 'react';
import { Lock, PiggyBank } from 'lucide-react';
import { useERP } from '../../context/ERPContext';

/** Persistent identity strip so an operator always knows they are working in the personal-funds book. */
export const PersonalFinanceShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { userRole } = useERP();

  // Follows the ERP's role model: personal funds are visible to Administrators only.
  if (userRole !== 'admin') {
    return (
      <div role="alert" className="max-w-xl mx-auto mt-16 bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
        <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"><Lock className="w-5 h-5" aria-hidden /></div>
        <h2 className="text-base font-bold text-slate-900">Personal Finance is restricted</h2>
        <p className="text-xs text-slate-500">Only an Administrator can view or operate the Personal Finance module. Access to company Finance does not grant access here.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs text-indigo-900">
        <PiggyBank className="w-4 h-4 shrink-0 text-indigo-600" aria-hidden />
        <strong className="font-bold">Personal Finance</strong>
        <span className="text-indigo-800/80">Personal funds · loans numbered PFL- · kept out of the company Cash Book, Bank Book, Central Ledger and Finance reports.</span>
      </div>
      {children}
    </div>
  );
};

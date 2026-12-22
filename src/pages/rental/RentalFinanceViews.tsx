import React, { useMemo, useState } from 'react';
import { PageHeader } from '../../components/common/PageHeader';
import { useERP } from '../../context/ERPContext';
import { DeptBookEntry } from '../../types';
import { RangeFilter } from '../treasury/TreasuryPages';
import { transferCap, transferDone } from '../treasury/treasuryStore';
import { financeTransferLabel, useFinanceBooks } from '../finance/books/financeBooksStore';
import { useRentalNames } from '../finance/books/rentalBookParts';
import { Cell, Kind, Rec, ReportGrid } from '../chit/ChitFinanceViews';

/**
 * Rental financial reports. Every amount comes from the Rental Cashbook / Bankbook, so rent, deposits, advance,
 * refunds and expense payments are actual money and are never mixed: a deposit is a refundable liability, not rent.
 */

const filterCls = 'border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500';
const live = (e: DeptBookEntry) => !e.reversedBy && !e.reversalOf;
const RENT = ['Rent Received', 'Rent Arrears Received'];

const REPORTS = [
  ['cashbook', 'Rental Cashbook Statement'], ['bankbook', 'Rental Bankbook Statement'], ['rent', 'Rent Collection Report'],
  ['deposits', 'Security Deposit & Advance Register'], ['refunds', 'Deposit & Tenant Refund Report'], ['expenses', 'Expense Payment Report'],
  ['property', 'Property-wise Financial Summary'], ['transfers', 'Central Treasury Transfer Report'], ['recon', 'Cash and Bank Reconciliation Report'],
] as const;

export const RentalFinancialReportsPage: React.FC = () => {
  const { parentProperties, rentalAgreements } = useERP();
  const { entries, accounts, transfers, checks } = useFinanceBooks();
  const names = useRentalNames();
  const [reportId, setReportId] = useState<string>('cashbook');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [prop, setProp] = useState('all');
  const [tenant, setTenant] = useState('all');
  const [category, setCategory] = useState('all');
  const [cls, setCls] = useState('all');
  const accName = (id?: string) => accounts.find(a => a.id === id)?.bankName.split(' —')[0] || '—';

  const report = useMemo((): { kind: Kind; cols: [string, string, Cell][]; rows: Rec[] } => {
    const row = (e: DeptBookEntry) => ({
      id: e.id, date: e.date, category: e.category, classification: e.classification, propertyId: e.rental?.parentPropertyId, tenantId: e.rental?.tenantProfileId,
      property: e.rental?.parentPropertyId ? `${names.property(e.rental.parentPropertyId)}${e.rental.childPropertyId ? ` · ${names.unit(e.rental.childPropertyId)}` : ''}` : '—',
      party: e.partyName, agreement: e.rental?.agreementId, period: e.rental?.period, account: e.book === 'cash' ? 'Cashbook' : accName(e.bankAccountId),
      receipt: e.direction === 'receipt' ? e.amount : 0, payment: e.direction === 'payment' ? e.amount : 0, amount: e.amount,
      ref: e.rental?.receiptNumber || e.rental?.refundId || e.rental?.expenseId || e.reference, status: e.reversedBy ? 'Reversed' : e.reversalOf ? 'Reversal' : '',
    });
    const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.timestamp.localeCompare(b.timestamp));
    const pick = (cats: string[]) => sorted.filter(e => live(e) && cats.includes(e.category || '')).map(row);
    const sumCat = (xs: DeptBookEntry[], cats: string[]) => xs.filter(e => live(e) && cats.includes(e.category || '')).reduce((s, e) => s + e.amount, 0);
    switch (reportId) {
      case 'bankbook': return { kind: 'Actual money', rows: sorted.filter(e => e.book === 'bank').map(row), cols: [['date', 'Date', 'date'], ['id', 'Entry', 'mono'], ['account', 'Account', 'text'], ['party', 'Tenant / party', 'text'], ['property', 'Property', 'text'], ['category', 'Category', 'text'], ['agreement', 'Agreement', 'mono'], ['classification', 'Class', 'cls'], ['receipt', 'Credit', 'in'], ['payment', 'Debit', 'out'], ['status', 'Status', 'text']] };
      case 'rent': return { kind: 'Actual money', rows: pick(RENT), cols: [['date', 'Date', 'date'], ['ref', 'Receipt', 'mono'], ['party', 'Tenant', 'text'], ['property', 'Property', 'text'], ['agreement', 'Agreement', 'mono'], ['period', 'Rent period', 'mono'], ['category', 'Category', 'text'], ['account', 'Book', 'text'], ['amount', 'Received', 'in']] };
      case 'deposits': return {
        kind: 'Obligation',
        rows: rentalAgreements.map(a => {
          const xs = entries.filter(e => e.rental?.agreementId === a.id);
          const deposit = sumCat(xs, ['Security Deposit Received']);
          const advance = sumCat(xs, ['Advance Rent Received']);
          const refunded = sumCat(xs, ['Security Deposit Refund']);
          const child = a.childPropertyId;
          const propertyId = entries.find(e => e.rental?.childPropertyId === child)?.rental?.parentPropertyId;
          return { id: a.id, propertyId, tenantId: a.tenantProfileId, agreement: a.id, party: names.tenant(a.tenantProfileId), property: `${names.unit(child)}`, status: a.status, agreed: (a.securityDeposit || 0) + (a.advanceAmount || 0), deposit, advance, refunded, held: deposit + advance - refunded };
        }),
        cols: [['agreement', 'Agreement', 'mono'], ['party', 'Tenant', 'text'], ['property', 'Unit', 'text'], ['status', 'Status', 'text'], ['agreed', 'Agreed deposit + advance', 'money'], ['deposit', 'Deposit received', 'in'], ['advance', 'Advance received', 'in'], ['refunded', 'Refunded', 'out'], ['held', 'Refundable held', 'money']],
      };
      case 'refunds': return { kind: 'Actual money', rows: pick(['Security Deposit Refund', 'Tenant Refund']), cols: [['date', 'Paid on', 'date'], ['ref', 'Refund / settlement', 'mono'], ['party', 'Tenant', 'text'], ['property', 'Property', 'text'], ['agreement', 'Agreement', 'mono'], ['category', 'Category', 'text'], ['account', 'Paid from', 'text'], ['amount', 'Amount', 'out']] };
      case 'expenses': return { kind: 'Actual money', rows: pick(['Expense Payment']), cols: [['date', 'Paid on', 'date'], ['ref', 'Expense ID', 'mono'], ['party', 'Paid to', 'text'], ['property', 'Property', 'text'], ['account', 'Paid from', 'text'], ['classification', 'Class', 'cls'], ['amount', 'Amount', 'out']] };
      case 'property': return {
        kind: 'Summary',
        rows: parentProperties.map(p => {
          const xs = entries.filter(e => e.rental?.parentPropertyId === p.id);
          return { id: p.id, propertyId: p.id, property: p.name, rent: sumCat(xs, ['Rent Received']), arrears: sumCat(xs, ['Rent Arrears Received']), deposit: sumCat(xs, ['Security Deposit Received']), advance: sumCat(xs, ['Advance Rent Received']), refunds: sumCat(xs, ['Security Deposit Refund', 'Tenant Refund']), expenses: sumCat(xs, ['Expense Payment']) };
        }),
        cols: [['property', 'Property', 'text'], ['rent', 'Rent (income)', 'in'], ['arrears', 'Arrears (income)', 'in'], ['deposit', 'Deposits (liability)', 'money'], ['advance', 'Advance (held)', 'money'], ['refunds', 'Refunds paid', 'out'], ['expenses', 'Expenses paid', 'out']],
      };
      case 'transfers': return { kind: 'Actual money', rows: transfers.map(t => ({ id: t.id, date: t.date, classification: t.classification, type: t.direction === 'outgoing' ? 'Pull · from Central' : 'Push · to Central', book: t.moduleTarget === 'cash' ? 'Cashbook' : accName(t.moduleTarget), requested: t.requested, cap: transferCap(t), actual: transferDone(t), status: financeTransferLabel(t) })), cols: [['date', 'Date', 'date'], ['id', 'Transfer', 'mono'], ['type', 'Type', 'text'], ['book', 'Rental book', 'text'], ['requested', 'Requested', 'money'], ['cap', 'Approved / due', 'money'], ['actual', 'Actually moved', 'money'], ['status', 'Status', 'text']] };
      case 'recon': return { kind: 'Summary', rows: checks.map(c => ({ id: c.id, date: c.date, book: c.target === 'cash' ? 'Cashbook' : accName(c.target), type: c.kind === 'reconciliation' ? 'Reconciliation' : 'Actual balance', ledger: c.ledger, actual: c.actual, difference: c.difference, status: c.status, by: c.by })), cols: [['date', 'Date', 'date'], ['id', 'Check', 'mono'], ['book', 'Book', 'text'], ['type', 'Type', 'text'], ['ledger', 'Ledger', 'money'], ['actual', 'Actual', 'money'], ['difference', 'Difference', 'money'], ['status', 'Status', 'text'], ['by', 'By', 'text']] };
      default: return { kind: 'Actual money', rows: sorted.filter(e => e.book === 'cash').map(row), cols: [['date', 'Date', 'date'], ['id', 'Entry', 'mono'], ['party', 'Tenant / party', 'text'], ['property', 'Property', 'text'], ['category', 'Category', 'text'], ['agreement', 'Agreement', 'mono'], ['period', 'Rent period', 'mono'], ['classification', 'Class', 'cls'], ['receipt', 'Receipt', 'in'], ['payment', 'Payment', 'out'], ['status', 'Status', 'text']] };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportId, entries, accounts, transfers, checks, rentalAgreements, parentProperties]);

  const rows = report.rows.filter(r => (!r.date || ((!from || r.date >= from) && (!to || r.date <= to)))
    && (prop === 'all' || r.propertyId === prop) && (tenant === 'all' || r.tenantId === tenant)
    && (category === 'all' || r.category === category) && (cls === 'all' || r.classification === cls));
  const categories = [...new Set(report.rows.map(r => r.category).filter(Boolean) as string[])];
  const label = REPORTS.find(r => r[0] === reportId)?.[1] || '';

  return (
    <div className="space-y-5">
      <PageHeader title="Rental Financial Reports" subtitle="Actual money from the Rental Cashbook and Bankbook. Rent is income; security deposits are refundable and advance rent is held until earned." breadcrumbs={[{ label: 'Business Modules' }, { label: 'Rental' }, { label: 'Reports' }]} />
      <div className="flex flex-wrap items-end gap-2 text-xs">
        <label className="flex flex-col gap-1 font-semibold text-slate-600">Report
          <select value={reportId} onChange={e => { setReportId(e.target.value); setCategory('all'); }} className={`${filterCls} min-w-[280px]`}>{REPORTS.map(([id, l], i) => <option key={id} value={id}>{i + 1}. {l}</option>)}</select>
        </label>
        <select aria-label="Property" value={prop} onChange={e => setProp(e.target.value)} className={filterCls}><option value="all">All properties</option>{parentProperties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select aria-label="Tenant" value={tenant} onChange={e => setTenant(e.target.value)} className={filterCls}><option value="all">All tenants</option>{[...new Set(rentalAgreements.map(a => a.tenantProfileId))].map(t => <option key={t} value={t}>{names.tenant(t)}</option>)}</select>
        {categories.length > 0 && <select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)} className={filterCls}><option value="all">All categories</option>{categories.map(c => <option key={c}>{c}</option>)}</select>}
        <select aria-label="Classification" value={cls} onChange={e => setCls(e.target.value)} className={filterCls}><option value="all">Accounted + Non-accounted</option><option value="accounted">Accounted Official</option><option value="non_accounted">Non-accounted Operational</option></select>
      </div>
      <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />
      <ReportGrid label={label} kind={report.kind} cols={report.cols} rows={rows} fileName={`rental_${reportId}`} />
    </div>
  );
};

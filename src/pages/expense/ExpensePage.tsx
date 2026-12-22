import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { formatDate } from '../../utils/formatters';
import { PageHeader } from '../../components/common/PageHeader';
import { DataTable, Column } from '../../components/common/DataTable';
import { DetailDrawer } from '../../components/common/DetailDrawer';
import { ExpenseDept, ExpenseRecord } from '../../types';
import { DEPT_LABEL, deptOfExpense, isLive, methodOf, paidOf, paymentsOf, statusOf } from '../../utils/expenseRecord';
import { DeptBooksProvider } from '../finance/books/financeBooksStore';
import { ExpenseDrawer, ExpenseModal } from '../finance/books/FinanceBookPages';
import { Amount, ClassBadge, Field, Pill, inputCls, inr, primaryBtn, useToastMsg } from '../treasury/treasuryUi';
import { RangeFilter, Tile } from '../treasury/TreasuryPages';
import { ModuleAuditTrailPage, ReportGrid, Rec } from '../chit/ChitFinanceViews';

/**
 * Master Expense: the consolidated view of the one shared expense record. Finance, Personal Finance, Chit Funds and
 * Rental keep their own Expenses screens; every screen reads and writes the same records and payment history.
 * Personal Finance expenses are personal funds: shown separately and never added to company totals.
 */

interface ExpensePageProps {
  initialSubTab?: string;
  onNavigate?: (tabId: string, subTabId?: string, openInNewTab?: boolean) => void;
}

type Dept = ExpenseDept | 'central';
const DEPTS: ExpenseDept[] = ['finance', 'personal', 'chit', 'rental'];
const DEPT_TONE: Record<Dept, 'green' | 'purple' | 'amber' | 'blue' | 'slate'> = { finance: 'green', personal: 'purple', chit: 'amber', rental: 'blue', central: 'slate' };
const STATUS_TONE: Record<string, 'slate' | 'blue' | 'amber' | 'green' | 'rose' | 'purple'> = {
  Draft: 'slate', Submitted: 'blue', Approved: 'purple', 'Pending Payment': 'amber', 'Partially Paid': 'amber', Paid: 'green', Rejected: 'rose', Cancelled: 'slate',
};
const filterCls = 'border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500';
const crumbs = (label: string) => [{ label: 'Business Modules' }, { label: 'Expenses' }, { label }];

export const DeptBadge: React.FC<{ d: Dept }> = ({ d }) => <Pill tone={DEPT_TONE[d]}>{DEPT_LABEL[d]}</Pill>;

interface Row {
  id: string; rec: ExpenseRecord; dept: Dept; date: string; category: string; description: string; payee: string;
  amount: number; paid: number; outstanding: number; status: string; method: string; ownership: 'Company' | 'Personal'; classification: string; live: boolean;
}

/** All expenses the user may see. Personal Finance follows the ERP rule: Administrators only. */
const useRows = (): Row[] => {
  const { expenses, userRole } = useERP();
  return useMemo(() => expenses
    .filter(e => userRole === 'admin' || deptOfExpense(e) !== 'personal')
    .map(e => {
      const paid = paidOf(e);
      const dept = deptOfExpense(e);
      return {
        id: e.id, rec: e, dept, date: e.date, category: e.categoryName || 'General', description: e.description || e.remarks || '—',
        payee: e.payeeName || e.paidTo || '—', amount: e.amount, paid, outstanding: isLive(e) ? Math.max(0, Math.round((e.amount - paid) * 100) / 100) : 0,
        status: statusOf(e), method: methodOf(e), ownership: dept === 'personal' ? 'Personal' : 'Company', classification: e.classification, live: isLive(e),
      } as Row;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)), [expenses, userRole]);
};

interface Filters { from: string; to: string; dept: string; category: string; status: string; method: string; ownership: string; cls: string }
const NO_FILTERS: Filters = { from: '', to: '', dept: 'all', category: 'all', status: 'all', method: 'all', ownership: 'all', cls: 'all' };
const applyFilters = (rows: Row[], f: Filters) => rows.filter(r => (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to)
  && (f.dept === 'all' || r.dept === f.dept) && (f.category === 'all' || r.category === f.category) && (f.status === 'all' || r.status === f.status)
  && (f.method === 'all' || r.method === f.method) && (f.ownership === 'all' || r.ownership === f.ownership) && (f.cls === 'all' || r.classification === f.cls));

const FilterBar: React.FC<{ rows: Row[]; f: Filters; set: (f: Filters) => void }> = ({ rows, f, set }) => {
  const opt = (k: keyof Filters, label: string, values: [string, string][]) => (
    <select aria-label={label} value={f[k]} onChange={e => set({ ...f, [k]: e.target.value })} className={filterCls}>
      <option value="all">All {label.toLowerCase()}</option>{values.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  const uniq = (xs: string[]) => [...new Set(xs)].sort().map(x => [x, x] as [string, string]);
  return (
    <div className="space-y-2">
      <RangeFilter from={f.from} to={f.to} set={(from, to) => set({ ...f, from, to })} />
      <div className="flex flex-wrap gap-2">
        {opt('dept', 'Departments', [...DEPTS, 'central'].filter(d => rows.some(r => r.dept === d)).map(d => [d, DEPT_LABEL[d as Dept]]))}
        {opt('category', 'Categories', uniq(rows.map(r => r.category)))}
        {opt('status', 'Statuses', uniq(rows.map(r => r.status)))}
        {opt('method', 'Payment methods', [['Cash', 'Cash'], ['Bank', 'Bank'], ['Multiple', 'Multiple'], ['—', 'Not paid']])}
        {opt('ownership', 'Ownership', [['Company', 'Company funds'], ['Personal', 'Personal funds']])}
        {opt('cls', 'Classifications', [['accounted', 'Accounted Official'], ['non_accounted', 'Non-accounted Operational']])}
        <button type="button" className="text-xs font-semibold text-emerald-700 hover:underline" onClick={() => set(NO_FILTERS)}>Clear filters</button>
      </div>
    </div>
  );
};

/** Opens an expense: department expenses use their department's own detail view; earlier Central expenses are read-only. */
const ExpenseDetail: React.FC<{ row: Row; onClose: () => void; onDone: (m: string) => void }> = ({ row, onClose, onDone }) => {
  if (row.dept !== 'central') return <DeptBooksProvider dept={row.dept}><ExpenseDrawer id={row.id} onClose={onClose} onDone={onDone} /></DeptBooksProvider>;
  const e = row.rec;
  const items: [string, React.ReactNode][] = [
    ['Department', <DeptBadge key="d" d="central" />], ['Date', formatDate(e.date)], ['Category', row.category], ['Description', row.description],
    ['Vendor / payee', row.payee], ['Invoice', e.invoiceNumber || '—'], ['Classification', <ClassBadge key="c" cls={e.classification} />],
    ['Amount', <Amount key="a" value={e.amount} bold />], ['Paid', <Amount key="p" value={row.paid} tone="out" />], ['Recorded by', `${e.enteredBy} · ${new Date(e.postedAt).toLocaleString('en-IN')}`],
  ];
  return (
    <DetailDrawer isOpen onClose={onClose} title={e.id} subtitle={`${row.category} · ${row.payee}`} badge={<Pill tone="green">Paid</Pill>} size="md">
      <div className="space-y-4 text-xs">
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600">Recorded earlier directly in Master Expense and paid from the Central books at the time. Kept unchanged.</p>
        <dl className="divide-y divide-slate-100">{items.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold text-slate-900">{v}</dd></div>)}</dl>
        <h4 className="font-bold text-slate-800">Payment</h4>
        {paymentsOf(e).map(p => <div key={p.id} className="flex justify-between"><span>{formatDate(p.date)} · {p.mode === 'cash' ? 'Central Cash Book' : `Central Bank Book${p.accountId ? ` (${p.accountId})` : ''}`}</span><Amount value={p.amount} tone="out" /></div>)}
      </div>
    </DetailDrawer>
  );
};

const registerColumns = (open: (r: Row) => void): Column<Row>[] => [
  { header: 'Expense ID', accessor: 'id', sortable: true, render: (_v, r) => <span className="font-mono font-bold text-slate-900">{r.id}</span> },
  { header: 'Expense Date', accessor: 'date', sortable: true, render: (_v, r) => <span className="whitespace-nowrap">{formatDate(r.date)}</span> },
  { header: 'Department', accessor: 'dept', sortable: true, render: (_v, r) => <DeptBadge d={r.dept} /> },
  { header: 'Expense Category', accessor: 'category', sortable: true },
  { header: 'Description', render: (_v, r) => <span className="text-slate-600">{r.description}</span> },
  { header: 'Vendor / Payee', accessor: 'payee', sortable: true, render: (_v, r) => <span className="font-semibold text-slate-900">{r.payee}</span> },
  { header: 'Amount', accessor: 'amount', sortable: true, className: 'text-right', render: (_v, r) => <Amount value={r.amount} bold /> },
  { header: 'Paid Amount', accessor: 'paid', sortable: true, className: 'text-right', render: (_v, r) => <Amount value={r.paid} tone={r.paid ? 'out' : 'muted'} /> },
  { header: 'Outstanding', accessor: 'outstanding', sortable: true, className: 'text-right', render: (_v, r) => (r.outstanding ? <Amount value={r.outstanding} /> : <span className="text-slate-300">—</span>) },
  { header: 'Payment Status', accessor: 'status', sortable: true, render: (_v, r) => <Pill tone={STATUS_TONE[r.status] || 'slate'}>{r.status}</Pill> },
  { header: 'Payment Method', accessor: 'method', render: (_v, r) => r.method },
  { header: 'Actions', className: 'text-right', render: (_v, r) => <button type="button" onClick={e => { e.stopPropagation(); open(r); }} className="text-[11px] font-semibold text-emerald-700 hover:underline">View</button> },
];

const sum = (xs: Row[], k: 'amount' | 'paid' | 'outstanding') => Math.round(xs.reduce((s, r) => s + r[k], 0) * 100) / 100;

export const ExpensePage: React.FC<ExpensePageProps> = ({ initialSubTab, onNavigate }) => {
  const { userRole, expenseCategories, createExpenseCategory, setExpenseCategoryActive, expenses } = useERP();
  const rows = useRows();
  const [f, setF] = useState<Filters>(NO_FILTERS);
  // Opened by id so a record created a moment ago opens once it is in the list.
  const [openId, setOpenId] = useState<string | null>(null);
  const open = rows.find(r => r.id === openId) || null;
  const setOpen = (r: Row | null) => setOpenId(r ? r.id : null);
  const [createDept, setCreateDept] = useState<ExpenseDept | ''>('');
  const [creating, setCreating] = useState(false);
  const [catName, setCatName] = useState('');
  const [catScope, setCatScope] = useState<'common' | ExpenseDept>('common');
  const [reportId, setReportId] = useState('dept');
  const toast = useToastMsg();
  const isAdmin = userRole === 'admin';
  const view = initialSubTab || 'expense_overview';
  const go = (sub: string) => onNavigate?.('expense', sub);
  const shown = applyFilters(rows, f);
  const live = shown.filter(r => r.live);
  const company = live.filter(r => r.ownership === 'Company');
  const personal = live.filter(r => r.ownership === 'Personal');
  const createButton = <button type="button" className={primaryBtn} onClick={() => go('expense_entry')}><Plus className="w-4 h-4" /><span>Create Expense</span></button>;

  const body = (() => {
    // ---- Dashboard
    if (view === 'expense_overview' || view === 'overview') {
      const partial = live.filter(r => r.status === 'Partially Paid');
      return (
        <div className="space-y-5">
          <PageHeader title="Master Expense Dashboard" subtitle="All department expenses from one shared record. Company totals exclude Personal Finance, which is shown separately as personal funds." breadcrumbs={crumbs('Dashboard')} actions={createButton} />
          <FilterBar rows={rows} f={f} set={setF} />
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Tile label="Total expenses (company)" value={inr(sum(company, 'amount'))} hint="Excludes drafts, rejected, cancelled and personal funds" />
            <Tile label="Total paid (company)" value={<Amount value={sum(company, 'paid')} tone="out" />} tone="out" />
            <Tile label="Total pending (company)" value={<Amount value={sum(company, 'outstanding')} />} hint={`${company.filter(r => r.outstanding > 0).length} not fully paid`} tone={sum(company, 'outstanding') ? 'warn' : undefined} />
            <Tile label="Partially paid" value={inr(sum(partial.filter(r => r.ownership === 'Company'), 'outstanding'))} hint={`${partial.length} expense(s) still owing`} />
            <Tile label="Expense records" value={shown.length} hint={`${shown.length - live.length} draft / rejected / cancelled`} />
          </div>
          {isAdmin && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Tile label="Company-owned expenses" value={inr(sum(company, 'amount'))} hint={`Paid ${inr(sum(company, 'paid'))} · pending ${inr(sum(company, 'outstanding'))}`} />
              <Tile label="Personal-owned expenses (Personal Finance)" value={inr(sum(personal, 'amount'))} hint={`Paid ${inr(sum(personal, 'paid'))} · pending ${inr(sum(personal, 'outstanding'))} · not in company totals`} />
            </div>
          )}
          <section className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <h3 className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-slate-900">By department</h3>
            <table className="w-full min-w-[720px] text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500"><tr>{['Department', 'Ownership', 'Records', 'Awaiting approval', 'Total', 'Paid', 'Outstanding'].map((h, i) => <th key={h} className={`px-3 py-2 font-semibold ${i >= 4 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {([...DEPTS, 'central'] as Dept[]).filter(d => d !== 'personal' || isAdmin).map(d => {
                  const xs = live.filter(r => r.dept === d);
                  if (d === 'central' && !shown.some(r => r.dept === d)) return null;
                  return (
                    <tr key={d} className="cursor-pointer hover:bg-slate-50" onClick={() => { setF({ ...f, dept: d }); go('expense_register'); }}>
                      <td className="px-3 py-2"><DeptBadge d={d} /></td>
                      <td className="px-3 py-2 text-slate-600">{d === 'personal' ? 'Personal funds' : 'Company funds'}</td>
                      <td className="px-3 py-2">{shown.filter(r => r.dept === d).length}</td>
                      <td className="px-3 py-2">{shown.filter(r => r.dept === d && r.status === 'Submitted').length}</td>
                      <td className="px-3 py-2 text-right"><Amount value={sum(xs, 'amount')} bold /></td>
                      <td className="px-3 py-2 text-right"><Amount value={sum(xs, 'paid')} tone="out" /></td>
                      <td className="px-3 py-2 text-right"><Amount value={sum(xs, 'outstanding')} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          <DataTable data={shown.slice(0, 8)} columns={registerColumns(setOpen)} keyExtractor={r => r.id} compact onRowClick={setOpen} emptyTitle="No expenses yet" emptySubtitle="Create one here or in any department's Expenses screen." />
        </div>
      );
    }

    // ---- Create
    if (view === 'expense_entry') {
      const choices = DEPTS.filter(d => d !== 'personal' || isAdmin);
      return (
        <div className="space-y-5">
          <PageHeader title="Create Expense" subtitle="Choose the department the expense belongs to. It is saved once and appears both here and in that department's Expenses screen." breadcrumbs={crumbs('Create Expense')} />
          <fieldset className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <legend className="mb-2 text-xs font-semibold text-slate-700">Department <span className="text-rose-500">*</span></legend>
            {choices.map(d => (
              <label key={d} className={`cursor-pointer rounded-xl border bg-white p-4 text-xs ${createDept === d ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200 hover:border-emerald-300'}`}>
                <input type="radio" name="dept" value={d} checked={createDept === d} onChange={() => setCreateDept(d)} className="sr-only" />
                <span className="flex items-center justify-between"><DeptBadge d={d} />{d === 'personal' && <span className="text-[10px] text-slate-500">Personal funds</span>}</span>
                <span className="mt-2 block text-slate-600">{{ finance: 'Optional related loan; Finance categories.', personal: 'Optional personal loan; fund owner is required.', chit: 'Optional chit scheme / group.', rental: 'Property is required; optional unit and tenant.' }[d]}</span>
              </label>
            ))}
          </fieldset>
          <div className="flex items-center gap-3">
            <button type="button" className={primaryBtn} disabled={!createDept} onClick={() => setCreating(true)}><Plus className="w-4 h-4" /><span>{createDept ? `Create ${DEPT_LABEL[createDept]} Expense` : 'Select a department'}</span></button>
            <span className="text-xs text-slate-500">Recording an expense moves no money. Payments post to the department's Cashbook or Bankbook.</span>
          </div>
          {creating && createDept && (
            <DeptBooksProvider dept={createDept}>
              <ExpenseModal onClose={() => setCreating(false)} onDone={(m, id) => { setCreating(false); toast.ok(m); if (id) setOpenId(id); }} />
            </DeptBooksProvider>
          )}
        </div>
      );
    }

    // ---- Categories
    if (view === 'expense_categories') {
      const used = (name: string) => expenses.filter(e => e.categoryName === name).length;
      return (
        <div className="space-y-5">
          <PageHeader title="Expense Categories" subtitle="One category master. Common categories appear in every department; department categories only in their own Expenses screen. Inactive categories stay on old records." breadcrumbs={crumbs('Expense Categories')} />
          {isAdmin && (
            <form className="flex flex-wrap items-end gap-2 text-xs" onSubmit={e => { e.preventDefault(); if (!catName.trim()) return; createExpenseCategory(catName.trim(), catScope); setCatName(''); toast.ok('Category saved. An existing name is reused, never duplicated.'); }}>
              <Field label="Category name" required><input value={catName} onChange={e => setCatName(e.target.value)} className={inputCls} /></Field>
              <Field label="Department scope"><select value={catScope} onChange={e => setCatScope(e.target.value as typeof catScope)} className={inputCls}><option value="common">Common (all departments)</option>{DEPTS.map(d => <option key={d} value={d}>{DEPT_LABEL[d]}</option>)}</select></Field>
              <button type="submit" className={primaryBtn}>Add Category</button>
            </form>
          )}
          <DataTable data={expenseCategories} keyExtractor={c => c.id} compact printable exportFileName="expense_categories"
            searchFilter={(c, q) => c.name.toLowerCase().includes(q.toLowerCase())} searchPlaceholder="Search categories..."
            columns={[
              { header: 'Category', accessor: 'name', sortable: true, render: (_v, c) => <span className="font-semibold text-slate-900">{c.name}</span> },
              { header: 'Department scope', render: (_v, c) => (!c.scope || c.scope === 'common' ? <Pill tone="slate">Common</Pill> : <DeptBadge d={c.scope} />) },
              { header: 'Expenses', className: 'text-right', render: (_v, c) => used(c.name) },
              { header: 'Status', render: (_v, c) => (c.active === false ? <Pill tone="slate">Inactive</Pill> : <Pill tone="green">Active</Pill>) },
              { header: 'Actions', className: 'text-right', render: (_v, c) => (isAdmin ? <button type="button" className="text-[11px] font-semibold text-emerald-700 hover:underline" onClick={() => setExpenseCategoryActive(c.id, c.active === false)}>{c.active === false ? 'Activate' : 'Deactivate'}</button> : null) },
            ]} />
        </div>
      );
    }

    // ---- Reports
    if (view === 'expense_details' || view === 'expense_reports') {
      const byKey = (key: (r: Row) => string, label: string): Rec[] => [...new Set(live.map(key))].map(k => {
        const xs = live.filter(r => key(r) === k);
        return { id: k, name: label === 'dept' ? DEPT_LABEL[k as Dept] : k, ownership: label === 'dept' ? (k === 'personal' ? 'Personal' : 'Company') : '', records: xs.length, total: sum(xs, 'amount'), paid: sum(xs, 'paid'), outstanding: sum(xs, 'outstanding') };
      });
      const payments: Rec[] = live.flatMap(r => paymentsOf(r.rec).map(p => ({ id: `${r.id}-${p.id}`, date: p.date, expense: r.id, dept: DEPT_LABEL[r.dept], payee: r.payee, mode: p.mode === 'cash' ? 'Cash' : 'Bank', reference: p.reference || '—', entry: p.entryId || '(earlier record)', amount: p.amount })));
      const reports: Record<string, { label: string; rows: Rec[]; cols: [string, string, 'text' | 'mono' | 'date' | 'money' | 'in' | 'out' | 'cls'][]; kind: 'Summary' | 'Actual money' | 'Obligation' }> = {
        dept: { label: 'Department-wise Expense Summary', kind: 'Summary', rows: byKey(r => r.dept, 'dept'), cols: [['name', 'Department', 'text'], ['ownership', 'Ownership', 'text'], ['records', 'Records', 'mono'], ['total', 'Total', 'money'], ['paid', 'Paid', 'out'], ['outstanding', 'Outstanding', 'money']] },
        category: { label: 'Category-wise Expense Summary', kind: 'Summary', rows: byKey(r => r.category, 'category'), cols: [['name', 'Category', 'text'], ['records', 'Records', 'mono'], ['total', 'Total', 'money'], ['paid', 'Paid', 'out'], ['outstanding', 'Outstanding', 'money']] },
        month: { label: 'Monthly Expense Summary', kind: 'Summary', rows: byKey(r => r.date.slice(0, 7), 'month').sort((a, b) => String(b.id).localeCompare(String(a.id))), cols: [['name', 'Month', 'mono'], ['records', 'Records', 'mono'], ['total', 'Total', 'money'], ['paid', 'Paid', 'out'], ['outstanding', 'Outstanding', 'money']] },
        payments: { label: 'Expense Payment Register', kind: 'Actual money', rows: payments, cols: [['date', 'Paid on', 'date'], ['expense', 'Expense', 'mono'], ['dept', 'Department', 'text'], ['payee', 'Payee', 'text'], ['mode', 'Method', 'text'], ['reference', 'Reference', 'mono'], ['entry', 'Book entry', 'mono'], ['amount', 'Amount', 'out']] },
        outstanding: { label: 'Outstanding Expenses', kind: 'Obligation', rows: live.filter(r => r.outstanding > 0).map(r => ({ id: r.id, date: r.date, dept: DEPT_LABEL[r.dept], category: r.category, payee: r.payee, status: r.status, amount: r.amount, paid: r.paid, outstanding: r.outstanding })), cols: [['date', 'Date', 'date'], ['id', 'Expense', 'mono'], ['dept', 'Department', 'text'], ['category', 'Category', 'text'], ['payee', 'Payee', 'text'], ['status', 'Status', 'text'], ['amount', 'Amount', 'money'], ['paid', 'Paid', 'out'], ['outstanding', 'Outstanding', 'money']] },
      };
      const rep = reports[reportId] || reports.dept;
      return (
        <div className="space-y-5">
          <PageHeader title="Expense Reports" subtitle="Department-wise, category-wise and monthly summaries, the linked payment register and outstanding expenses. Use the ownership filter to keep personal funds apart." breadcrumbs={crumbs('Reports')} />
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 w-fit">Report
            <select value={reportId} onChange={e => setReportId(e.target.value)} className={`${filterCls} min-w-[280px]`}>{Object.entries(reports).map(([id, r]) => <option key={id} value={id}>{r.label}</option>)}</select>
          </label>
          <FilterBar rows={rows} f={f} set={setF} />
          <ReportGrid label={rep.label} kind={rep.kind} cols={rep.cols} rows={rep.rows} fileName={`expense_${reportId}`} />
        </div>
      );
    }

    // ---- Audit trail
    if (view === 'expense_audit') {
      return <ModuleAuditTrailPage modules={['Expense']} module="Expense" match={l => l.module === 'Expense' || /EXPENSE/.test(l.action)} />;
    }

    // ---- All expenses (default register)
    return (
      <div className="space-y-5">
        <PageHeader title="All Expenses" subtitle="Every department's expenses in one register. The department shown is where the expense belongs; open a row for its details and linked payments." breadcrumbs={crumbs('All Expenses')} actions={createButton} />
        <FilterBar rows={rows} f={f} set={setF} />
        <DataTable data={shown} columns={registerColumns(setOpen)} keyExtractor={r => r.id} compact printable printTitle="Master Expense Register" exportFileName="master_expenses"
          onRowClick={setOpen} searchPlaceholder="Search ID, payee, category, description..."
          searchFilter={(r, q) => `${r.id} ${r.payee} ${r.category} ${r.description} ${DEPT_LABEL[r.dept]}`.toLowerCase().includes(q.toLowerCase())}
          emptyTitle="No expenses match" emptySubtitle="Clear the filters or create an expense." />
        <p className="text-[11px] text-slate-500">Totals for the filtered list: amount {inr(sum(live, 'amount'))} · paid {inr(sum(live, 'paid'))} · outstanding {inr(sum(live, 'outstanding'))}.</p>
      </div>
    );
  })();

  return (
    <>
      {body}
      {open && <ExpenseDetail row={open} onClose={() => setOpen(null)} onDone={toast.ok} />}
      {toast.node}
    </>
  );
};

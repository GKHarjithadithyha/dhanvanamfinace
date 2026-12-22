import React, { useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, BadgeCheck, Building2, CheckCircle2, ClipboardCheck, Link2, Plus, Receipt, Scale, Undo2 } from 'lucide-react';
import { useERP } from '../../../context/ERPContext';
import { PageHeader } from '../../../components/common/PageHeader';
import { DataTable, Column } from '../../../components/common/DataTable';
import { DetailDrawer } from '../../../components/common/DetailDrawer';
import { Modal } from '../../../components/common/Modal';
import { formatDate } from '../../../utils/formatters';
import { ChitRef, DeptBookEntry, PaymentMode, RentalRef, TransactionClassification } from '../../../types';
import { useChit } from '../../chit/chitStore';
import { ChitCashTiles, ChitContextFields, ChitObligationsPanel, chitRefText, chitStepText, useChitObligations } from './chitBookParts';
import { RentalCashTiles, RentalContextFields, RentalPlace, rentalStepText, useRentalNames } from './rentalBookParts';
import { FilePicker } from '../../rental/rentalUi';
import {
  AccountModal, AccountNumber, Amount, BooksApi, CheckModal, CheckPill, ClassBadge, Direction, Field, FormError, Pill, TransferDrawer,
  inr, inputCls, maskAccount, primaryBtn, secondaryBtn, useToastMsg,
} from '../../treasury/treasuryUi';
import { ClassFilter, RangeFilter, Tile } from '../../treasury/TreasuryPages';
import { DeptConfig, DeptId, OWNERSHIP_BASES } from './deptConfig';
import { r2, todayISO, transferCap, transferDone } from '../../treasury/treasuryStore';
import {
  AUTOMATIC_CATEGORIES, CATEGORIES, CHIT_AUTOMATIC_CATEGORIES, RENTAL_AUTOMATIC_CATEGORIES, CHIT_LEDGER_ONLY, ExpenseStatus, FinCategory, FinExpense, FinRow, PaymentInput,
  expensePaid, finRunning, finSummary, financeTransferLabel, useFinanceBooks,
} from './financeBooksStore';

const crumbs = (dept: DeptConfig, label: string) => [{ label: 'Business Modules' }, { label: dept.module }, { label }];
// Finance, Personal Finance and Chit Funds share these pages; each reads its own books from the nearest provider.
const filterCls = 'border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500';
const dangerBtn = 'inline-flex items-center px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold';
const inRange = (d: string, from: string, to: string) => (!from || d >= from) && (!to || d <= to);
const originLabel: Record<DeptBookEntry['origin'], string> = { manual: 'Manual', loan: 'Loan workflow', expense: 'Expense', transfer: 'Central transfer', chit: 'Chit workflow', rental: 'Rental workflow' };

const useBooksApi = (): BooksApi => {
  const fb = useFinanceBooks();
  return { title: fb.dept.module, cashLabel: fb.dept.cashLabel, accounts: fb.accounts, ledgerBalance: fb.ledgerBalance, recordCheck: fb.recordCheck, addAccount: fb.addAccount, defaultOwner: fb.dept.defaultOwner };
};

/** Confirmation that needs a reason. */
const ReasonDialog: React.FC<{ title: string; text: React.ReactNode; confirm: string; danger?: boolean; onClose: () => void; onConfirm: (r: string) => string | null }> = ({ title, text, confirm, danger, onClose, onConfirm }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal isOpen onClose={onClose} title={title} maxWidth="lg">
      <form className="space-y-3 text-xs" onSubmit={e => { e.preventDefault(); if (!reason.trim()) return setError('Give a reason.'); setError(onConfirm(reason)); }}>
        <div className="text-slate-600">{text}</div>
        <Field label="Reason" required><textarea autoFocus rows={2} value={reason} onChange={e => setReason(e.target.value)} className={inputCls} /></Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2"><button type="button" className={secondaryBtn} onClick={onClose}>Back</button><button type="submit" className={danger ? dangerBtn : primaryBtn}>{confirm}</button></div>
      </form>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Entry form
// ---------------------------------------------------------------------------

const FinVoucherModal: React.FC<{ book: 'cash' | 'bank'; accountId?: string; categoryId?: string; onClose: () => void; onDone: (m: string) => void }> = ({ book, accountId, categoryId, onClose, onDone }) => {
  const { loans, personalLoans } = useERP();
  const { postVoucher, accounts: financeAccounts, dept } = useFinanceBooks();
  const cats = CATEGORIES[dept.id][book];
  const [chitRef, setChitRef] = useState<ChitRef>({});
  const [rentalRef, setRentalRef] = useState<RentalRef>({});
  const active = financeAccounts.filter(a => a.status === 'active');
  const [catId, setCatId] = useState(categoryId || cats[0].id);
  const cat: FinCategory = cats.find(c => c.id === catId) || cats[0];
  const [direction, setDirection] = useState<'receipt' | 'payment'>('receipt');
  const [acc, setAcc] = useState(accountId || active[0]?.id || '');
  const [counter, setCounter] = useState('');
  const [date, setDate] = useState(todayISO());
  const [party, setParty] = useState('');
  const [purpose, setPurpose] = useState('');
  const [amount, setAmount] = useState('');
  const [cls, setCls] = useState<TransactionClassification>('accounted');
  const [loanId, setLoanId] = useState('');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [file, setFile] = useState<{ name: string; size: string } | null>(null);
  const [owner, setOwner] = useState(dept.defaultOwner || '');
  const [error, setError] = useState<string | null>(null);
  const dir = cat.side === 'either' ? direction : cat.side;
  const loanOptions = (dept.id === 'personal' ? personalLoans : loans).filter(l => ['active', 'npa'].includes(l.status));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = postVoucher({ book, bankAccountId: book === 'bank' ? acc : undefined, category: cat, direction: dir, date, party, purpose, amount: Number(amount), classification: cls, loanId: loanId || undefined, counterAccountId: counter || undefined, reference, remarks, attachmentName: file?.name, fundOwner: dept.ownership ? owner : undefined, chit: dept.id === 'chit' && chitRef.groupId ? chitRef : undefined, rental: dept.id === 'rental' && (rentalRef.parentPropertyId || rentalRef.period) ? rentalRef : undefined });
    if (!res.ok) return setError(res.error);
    onDone(res.value.length > 1 ? `${cat.label} recorded in both books, linked (${res.value.join(' ↔ ')}).` : `${cat.label} recorded as ${res.value[0]}.`);
  };

  return (
    <Modal isOpen onClose={onClose} title={`${dept.module} ${book === 'cash' ? 'Cash' : 'Bank'} Entry`} subtitle={book === 'cash' ? `${dept.cashLabel} · physical cash of ${dept.module}` : dept.bankLabel} maxWidth="3xl">
      <form onSubmit={submit} noValidate className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Transaction category" required className="sm:col-span-2">
            <select value={catId} onChange={e => { setCatId(e.target.value); setError(null); }} className={inputCls}>
              {cats.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Transaction type">
            {cat.side === 'either' ? (
              <select value={direction} onChange={e => setDirection(e.target.value as 'receipt' | 'payment')} className={inputCls}>
                <option value="receipt">{book === 'cash' ? 'Receipt (increase)' : 'Credit (increase)'}</option>
                <option value="payment">{book === 'cash' ? 'Payment (decrease)' : 'Debit (decrease)'}</option>
              </select>
            ) : <div className={`${inputCls} bg-slate-50`}><Direction d={dir} book={book} /></div>}
          </Field>
          {book === 'bank' && (
            <Field label={cat.label === 'Bank-to-Bank Transfer' ? 'From account' : `${dept.module} bank account`} required className="sm:col-span-2">
              <select value={acc} onChange={e => setAcc(e.target.value)} className={inputCls}>{active.map(a => <option key={a.id} value={a.id}>{a.bankName} · {maskAccount(a.accountNumber)}</option>)}</select>
            </Field>
          )}
          {cat.party === 'bank' && (
            <Field label={book === 'cash' ? (dir === 'payment' ? 'Deposited into' : 'Withdrawn from') : 'To account'} required className="sm:col-span-2">
              <select value={counter} onChange={e => setCounter(e.target.value)} className={inputCls}>
                <option value="">Select {dept.module} account…</option>
                {active.filter(a => book === 'cash' || a.id !== acc).map(a => <option key={a.id} value={a.id}>{a.bankName} · {maskAccount(a.accountNumber)}</option>)}
              </select>
            </Field>
          )}
          {cat.party === 'cash' && <p className="sm:col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600"><Link2 className="inline w-3.5 h-3.5 mr-1" aria-hidden />The matching {dept.cashLabel} entry is recorded and linked.</p>}
          {cat.party === 'bank' && book === 'cash' && <p className="sm:col-span-3 text-[11px] text-slate-500">Both books are updated with linked entries; it is not income or expense.</p>}
          <Field label="Transaction date" required><input type="date" max={todayISO()} value={date} onChange={e => setDate(e.target.value)} className={inputCls} /></Field>
          {dept.id === 'chit' && <ChitContextFields value={chitRef} onChange={setChitRef} needMember={cat.party === 'member'} onMemberName={setParty} />}
          {dept.id === 'rental' && <RentalContextFields value={rentalRef} onChange={setRentalRef} needTenant={cat.party === 'tenant'} onTenantName={setParty} />}
          {cat.party === 'loan' && (
            <Field label="Related loan" required>
              <select value={loanId} onChange={e => setLoanId(e.target.value)} className={inputCls}><option value="">Select loan…</option>{loanOptions.map(l => <option key={l.id} value={l.id}>{l.id}</option>)}</select>
            </Field>
          )}
          {(cat.party === 'free' || cat.party === 'loan') && (
            <Field label={dir === 'receipt' ? 'Received from' : 'Paid to'} required={cat.party === 'free'}><input value={party} onChange={e => setParty(e.target.value)} className={inputCls} /></Field>
          )}
          <Field label="Source / purpose" required><input value={purpose} onChange={e => setPurpose(e.target.value)} className={inputCls} /></Field>
          <Field label="Amount (₹)" required><input type="number" min={0.01} step="0.01" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className={`${inputCls} font-mono font-bold`} /></Field>
          <Field label="Classification" required>
            <select value={cls} onChange={e => setCls(e.target.value as TransactionClassification)} className={inputCls}><option value="accounted">Accounted Official</option><option value="non_accounted">Non-accounted Operational</option></select>
          </Field>
          {dept.ownership && <Field label="Fund owner" required><input value={owner} onChange={e => setOwner(e.target.value)} className={inputCls} /></Field>}
          <Field label={book === 'cash' ? 'Reference / voucher no.' : 'Reference / UTR'}><input value={reference} onChange={e => setReference(e.target.value)} className={`${inputCls} font-mono`} /></Field>
          <Field label="Remarks" className="sm:col-span-2"><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} /></Field>
          <Field label="Supporting attachment"><FilePicker value={file} onChange={setFile} /></Field>
        </div>
        {cat.party === 'loan' && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">This records money against the loan without changing its balance. Use Collections for instalments so the loan updates.</p>}
        <details className="text-[11px] text-slate-500">
          <summary className="cursor-pointer font-semibold">Posted automatically, not entered here</summary>
          <ul className="mt-1 space-y-0.5">{(dept.id === 'chit' ? CHIT_AUTOMATIC_CATEGORIES : dept.id === 'rental' ? RENTAL_AUTOMATIC_CATEGORIES : AUTOMATIC_CATEGORIES).map(a => <li key={a.label}><strong>{a.label}</strong> — {a.from.replace(/^Finance/, dept.module)}</li>)}</ul>
          {dept.id === 'chit' && <p className="mt-1">Never posted to the books: {CHIT_LEDGER_ONLY.join(' · ')}.</p>}
        </details>
        <FormError message={error} />
        <div className="flex justify-end gap-2"><button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button><button type="submit" className={primaryBtn}>Record Entry</button></div>
      </form>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Pull / push with Central Treasury
// ---------------------------------------------------------------------------

const FundRequestModal: React.FC<{ kind: 'pull' | 'push'; financeTarget?: string; onClose: () => void; onDone: (m: string, id: string) => void }> = ({ kind, financeTarget, onClose, onDone }) => {
  const { bankAccounts } = useERP();
  const { requestFunds, ledgerBalance, accounts: financeAccounts, dept } = useFinanceBooks();
  const pull = kind === 'pull';
  const [owner, setOwner] = useState(dept.defaultOwner || '');
  const [basis, setBasis] = useState('');
  const [fin, setFin] = useState(financeTarget || 'cash');
  const [central, setCentral] = useState(financeTarget && financeTarget !== 'cash' ? bankAccounts.find(a => a.status === 'active')?.id || 'cash' : 'cash');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [purpose, setPurpose] = useState('');
  const [cls, setCls] = useState<TransactionClassification>('accounted');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState<string | null>(null);
  const chit = dept.id === 'chit';
  const { data: chitData } = useChit();
  const obligations = useChitObligations();
  const [groupId, setGroupId] = useState('');
  const { parentProperties } = useERP();
  const [propertyId, setPropertyId] = useState('');
  const [ack, setAck] = useState(false);
  const beyondSurplus = chit && !pull && Number(amount) > obligations.surplus;

  const save = (submit: boolean) => {
    // Committed chit money (unpaid prizes, approved expenses) must not be sent out as if it were surplus.
    if (beyondSurplus && !ack) return setError(`This is more than the available surplus of ${inr(obligations.surplus)}. Confirm that committed money may be transferred.`);
    const res = requestFunds({ kind, amount: Number(amount), centralTarget: central, financeTarget: fin, date, purpose, classification: cls, reference, remarks, groupId: groupId || undefined, propertyId: propertyId || undefined, ...(dept.ownership ? { fundOwner: owner, ownershipBasis: basis } : {}) }, submit);
    if (!res.ok) return setError(res.error);
    onDone(`${res.value.id} ${submit ? 'sent to Central Treasury' : 'saved as draft'}. Balances change only when the actual transfer is recorded.`, res.value.id);
  };
  const finSelect = (
    <Field label={pull ? `Destination ${dept.module} book` : `Source ${dept.module} book`} required>
      <select value={fin} onChange={e => setFin(e.target.value)} className={inputCls}>
        <option value="cash">{dept.cashLabel} ({inr(ledgerBalance('cash'))})</option>
        {financeAccounts.filter(a => a.status === 'active').map(a => <option key={a.id} value={a.id}>{dept.bankLabel} · {a.bankName} {maskAccount(a.accountNumber)} ({inr(ledgerBalance(a.id))})</option>)}
      </select>
    </Field>
  );
  const centralSelect = (
    <Field label={pull ? 'Source (Central)' : 'Destination (Central)'} required>
      <select value={central} onChange={e => setCentral(e.target.value)} className={inputCls}>
        <option value="cash">Central Cashbook</option>
        {bankAccounts.filter(a => a.status === 'active').map(a => <option key={a.id} value={a.id}>Central Bankbook · {a.bankName} {maskAccount(a.accountNumber)}</option>)}
      </select>
    </Field>
  );
  return (
    <Modal isOpen onClose={onClose} title={pull ? 'Request Funds from Central' : 'Transfer Funds to Central'}
      subtitle={pull ? `Central Treasury approves and records the transfer; ${dept.module} receives it into the selected book.` : 'Central Treasury confirms receipt; both books are then updated under one transfer reference.'} maxWidth="3xl">
      <form onSubmit={e => { e.preventDefault(); save(true); }} noValidate className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Requesting module"><div className={`${inputCls} bg-slate-50`}>{dept.module}</div></Field>
          <Field label="Transfer method"><div className={`${inputCls} bg-slate-50`}>{central === 'cash' ? 'Cash' : 'Bank'} <span className="text-slate-400">· follows the Central book</span></div></Field>
          {pull ? <>{centralSelect}{finSelect}</> : <>{finSelect}{centralSelect}</>}
          <Field label={pull ? 'Requested amount (₹)' : 'Amount (₹)'} required><input type="number" min={0.01} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className={`${inputCls} font-mono font-bold`} /></Field>
          <Field label={pull ? 'Required date' : 'Transfer date'} required><input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputCls} /></Field>
          <Field label="Purpose" required><input value={purpose} onChange={e => setPurpose(e.target.value)} className={inputCls} placeholder={pull ? 'e.g. Loan disbursements this week' : 'e.g. Surplus collections'} /></Field>
          {dept.ownership && <>
            <Field label={pull ? 'Requesting fund owner' : 'Fund owner'} required><input value={owner} onChange={e => setOwner(e.target.value)} className={inputCls} /></Field>
            <Field label="Ownership basis" required>
              <select value={basis} onChange={e => setBasis(e.target.value)} className={inputCls}>
                <option value="">Select why the money moves…</option>
                {OWNERSHIP_BASES[kind].map(b => <option key={b}>{b}</option>)}
              </select>
            </Field>
          </>}
          {dept.id === 'rental' && (
            <Field label="Related property">
              <select value={propertyId} onChange={e => setPropertyId(e.target.value)} className={inputCls}>
                <option value="">Not property-specific</option>
                {parentProperties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
          )}
          {chit && (
            <Field label="Related chit scheme / group">
              <select value={groupId} onChange={e => setGroupId(e.target.value)} className={inputCls}>
                <option value="">Not group-specific</option>
                {chitData.groups.map(g => <option key={g.id} value={g.id}>{g.id} · {g.name} ({g.schemeId})</option>)}
              </select>
            </Field>
          )}
          <Field label="Classification"><select value={cls} onChange={e => setCls(e.target.value as TransactionClassification)} className={inputCls}><option value="accounted">Accounted Official</option><option value="non_accounted">Non-accounted Operational</option></select></Field>
          {!pull && <Field label="Reference number"><input value={reference} onChange={e => setReference(e.target.value)} className={`${inputCls} font-mono`} /></Field>}
          <Field label="Remarks" className={pull ? 'sm:col-span-2' : ''}><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} /></Field>
        </div>
        {chit && <ChitObligationsPanel compact />}
        {beyondSurplus && (
          <label className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-900">
            <input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} className="mt-0.5 accent-rose-600" />
            I understand {inr(Number(amount) - Math.max(0, obligations.surplus))} of this is committed to unpaid prizes or approved expenses.
          </label>
        )}
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-blue-900">A fund transfer is an internal movement — never income or expense. Submitting or approving it does not change any balance.{dept.ownership && ' The fund owner and basis travel with the transfer, so personal funds are never read as company funds.'}</p>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          <button type="button" className={secondaryBtn} onClick={() => save(false)}>Save as Draft</button>
          <button type="submit" className={primaryBtn}>{pull ? 'Submit Request' : 'Submit Transfer'}</button>
        </div>
      </form>
    </Modal>
  );
};

const TransfersPanel: React.FC<{ target?: string; onOpen: (id: string) => void }> = ({ target, onOpen }) => {
  const { bankAccounts } = useERP();
  const { transfers, accounts: financeAccounts, dept } = useFinanceBooks();
  const rows = transfers.filter(t => !target || t.moduleTarget === target || (target === 'bank' && t.moduleTarget !== 'cash'));
  const tone = (s: string) => (s === 'Completed' ? 'green' : ['Rejected', 'Cancelled'].includes(s) ? 'slate' : s.includes('Partially') || s === 'Pending Approval' ? 'amber' : 'blue');
  return (
    <section aria-labelledby="fin-trf" className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
      <h3 id="fin-trf" className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-slate-900">Central fund transfers</h3>
      <table className="w-full min-w-[820px] text-xs">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500"><tr>{['Transfer ref', 'Type', `${dept.module} book`, 'Central book', 'Requested', 'Approved', 'Actual', 'Status'].map((h, i) => <th key={h} className={`px-3 py-2 font-semibold ${i >= 4 && i <= 6 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-400">No transfers with Central Treasury yet.</td></tr>}
          {rows.map(t => (
            <tr key={t.id} className="cursor-pointer hover:bg-slate-50" onClick={() => onOpen(t.id)}>
              <td className="px-3 py-2 font-mono font-bold">{t.id}</td>
              <td className="px-3 py-2">{t.direction === 'outgoing' ? <span className="text-emerald-700 font-semibold">Pull · from Central</span> : <span className="text-rose-600 font-semibold">Push · to Central</span>}{t.fundOwner && <span className="block text-[10px] text-slate-500">Owner: {t.fundOwner}</span>}</td>
              <td className="px-3 py-2">{t.moduleTarget === 'cash' ? dept.cashLabel : financeAccounts.find(a => a.id === t.moduleTarget)?.bankName.split(' —')[0] || '—'}</td>
              <td className="px-3 py-2">{t.centralTarget === 'cash' ? 'Central Cashbook' : bankAccounts.find(a => a.id === t.centralTarget)?.bankName.split(' —')[0] || t.centralTarget}</td>
              <td className="px-3 py-2 text-right"><Amount value={t.requested} /></td>
              <td className="px-3 py-2 text-right">{t.direction === 'outgoing' ? <Amount value={t.approved} /> : <span className="text-slate-300">n/a</span>}</td>
              <td className="px-3 py-2 text-right"><Amount value={transferDone(t)} bold tone={transferDone(t) ? (t.direction === 'outgoing' ? 'in' : 'out') : 'muted'} />{['Partially Completed'].includes(t.status) && <span className="block text-[10px] text-slate-400">of {inr(transferCap(t))}</span>}</td>
              <td className="px-3 py-2"><Pill tone={tone(financeTransferLabel(t))}>{financeTransferLabel(t)}</Pill></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
};

// ---------------------------------------------------------------------------
// Entry details
// ---------------------------------------------------------------------------

const FinEntryDrawer: React.FC<{ row: FinRow; onClose: () => void; onDone: (m: string) => void }> = ({ row, onClose, onDone }) => {
  const { can, entryReconciled, entries: financeEntries, updateEntry: updateFinanceEntry, reverseEntry: reverseFinanceEntry, dept } = useFinanceBooks();
  const e = row.entry;
  const [mode, setMode] = useState<null | 'edit' | 'reverse'>(null);
  const [party, setParty] = useState(e.partyName);
  const [purpose, setPurpose] = useState(e.purpose || '');
  const [reference, setReference] = useState(e.reference || '');
  const [remarks, setRemarks] = useState(e.remarks || '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const linked = e.transferId ? financeEntries.filter(x => x.transferId === e.transferId && x.id !== e.id) : [];
  const b = e.breakup;
  const rows: [string, React.ReactNode][] = [
    ['Entry ID', <span key="i" className="font-mono">{e.id}</span>],
    ['Date', formatDate(e.date)],
    ['Type', <Direction key="d" d={e.direction} book={e.book} />],
    ['Amount', <Amount key="a" value={e.amount} tone={e.direction === 'receipt' ? 'in' : 'out'} bold />],
    ['Running balance', <Amount key="r" value={row.running} bold />],
    ['Category', e.category || '—'],
    ['Party / beneficiary', e.partyName],
    ['Purpose', e.purpose || '—'],
    ...(e.book === 'bank' ? [['Account', e.bankName] as [string, React.ReactNode], ['Reconciliation', entryReconciled(e) ? <Pill key="rc" tone="green">Reconciled</Pill> : <Pill key="rc" tone="slate">Unreconciled</Pill>] as [string, React.ReactNode]] : []),
    ['Classification', <ClassBadge key="c" cls={e.classification} />],
    ...(e.fundOwner ? [['Fund owner', e.fundOwner] as [string, React.ReactNode]] : []),
    ...(e.rental ? [['Property / unit', <RentalPlace key="rp" r={e.rental} />] as [string, React.ReactNode], ['Agreement / period / ref', rentalStepText(e.rental)] as [string, React.ReactNode], ['Tenant', <TenantName key="tn" id={e.rental.tenantProfileId} />] as [string, React.ReactNode]] : []),
    ...(e.rental ? [] : e.chit
      ? [['Chit scheme / group', `${e.chit.schemeId || '—'} · ${chitRefText(e.chit)}`] as [string, React.ReactNode], ['Instalment / auction', chitStepText(e.chit)] as [string, React.ReactNode]]
      : [['Related loan', e.loanId || '—'] as [string, React.ReactNode]]),
    ['Related expense', e.expenseId || '—'],
    ['Transfer reference', e.transferId || '—'],
    ['Reference', e.reference || '—'],
    ['Attachment', e.attachmentName || '—'],
    ['Posted by', `${originLabel[e.origin]} · ${e.enteredBy} · ${new Date(e.timestamp).toLocaleString('en-IN')}`],
    ...(e.updatedBy ? [['Last updated', `${e.updatedBy} · ${new Date(e.updatedAt!).toLocaleString('en-IN')}`] as [string, React.ReactNode]] : []),
    ...(e.reversedBy ? [['Reversed by', <span key="rv" className="font-mono text-rose-600">{e.reversedBy}</span>] as [string, React.ReactNode]] : []),
    ...(e.reversalOf ? [['Reversal of', <span key="ro" className="font-mono">{e.reversalOf}</span>] as [string, React.ReactNode]] : []),
  ];
  const canReverse = can('reverse') && e.origin === 'manual' && !e.reversedBy && !e.reversalOf && e.category !== 'Opening Balance';

  return (
    <DetailDrawer isOpen onClose={onClose} title={`${e.book === 'cash' ? 'Cash' : 'Bank'} entry ${e.id}`} subtitle={e.category} badge={<ClassBadge cls={e.classification} />} size="md"
      actions={!mode ? <div className="flex gap-2">{e.origin === 'manual' && <button type="button" className={secondaryBtn} onClick={() => setMode('edit')}>Edit details</button>}{canReverse && <button type="button" className={secondaryBtn} onClick={() => setMode('reverse')}><Undo2 className="w-3.5 h-3.5" /><span>Reverse</span></button>}</div> : undefined}>
      <div className="space-y-4 text-xs">
        {!mode && <dl className="divide-y divide-slate-100">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold text-slate-900">{v}</dd></div>)}</dl>}
        {!mode && b && (
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="font-semibold text-slate-700 mb-1">Collection breakup (actually received)</p>
            {([['Principal', b.principal], ['Official interest', b.officialInterest], ['Operational interest', b.operationalInterest], ['Penalty', b.penalty], ['Other charges', b.other]] as [string, number | undefined][]).filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex justify-between"><span className="text-slate-500">{k}</span><Amount value={v} /></div>)}
          </div>
        )}
        {mode === 'edit' && (
          <form className="space-y-3" onSubmit={ev => { ev.preventDefault(); const r = updateFinanceEntry(e.id, { partyName: party.trim() || e.partyName, purpose: purpose.trim(), reference: reference.trim(), remarks: remarks.trim() }, reason); if (!r.ok) return setError(r.message || 'Not allowed.'); onDone('Entry details updated; the change is audited.'); }}>
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">Amount, date, book and classification cannot be changed. Reverse the entry and record it again instead.</p>
            <Field label="Party / beneficiary"><input value={party} onChange={ev => setParty(ev.target.value)} className={inputCls} /></Field>
            <Field label="Purpose"><input value={purpose} onChange={ev => setPurpose(ev.target.value)} className={inputCls} /></Field>
            <Field label="Reference"><input value={reference} onChange={ev => setReference(ev.target.value)} className={`${inputCls} font-mono`} /></Field>
            <Field label="Remarks"><input value={remarks} onChange={ev => setRemarks(ev.target.value)} className={inputCls} /></Field>
            <Field label="Reason for change" required><input value={reason} onChange={ev => setReason(ev.target.value)} className={inputCls} /></Field>
            <FormError message={error} />
            <div className="flex justify-end gap-2"><button type="button" className={secondaryBtn} onClick={() => setMode(null)}>Cancel</button><button type="submit" className={primaryBtn}>Save</button></div>
          </form>
        )}
        {mode === 'reverse' && (
          <form className="space-y-3" onSubmit={ev => { ev.preventDefault(); const r = reverseFinanceEntry(e.id, reason); if (!r.ok) return setError(r.message || 'Not allowed.'); onDone(`Reversed with ${r.id}. The original stays in the register.`); }}>
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">A contra entry of {inr(e.amount)} will be posted{linked.length ? ', and its linked entry reversed too' : ''}. The original is kept and marked reversed.</p>
            <Field label="Reason" required><input autoFocus value={reason} onChange={ev => setReason(ev.target.value)} className={inputCls} /></Field>
            <FormError message={error} />
            <div className="flex justify-end gap-2"><button type="button" className={secondaryBtn} onClick={() => setMode(null)}>Back</button><button type="submit" className={dangerBtn}>Reverse Entry</button></div>
          </form>
        )}
        {e.origin !== 'manual' && !mode && <p className="text-[11px] text-slate-400">Posted by the {originLabel[e.origin].toLowerCase()}; corrections are made in that workflow.</p>}
        {linked.length > 0 && !mode && (
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="font-semibold text-slate-700 flex items-center gap-1"><Link2 className="w-3.5 h-3.5" aria-hidden />Linked · {e.transferId}</p>
            <ul className="mt-1 space-y-1">{linked.map(l => <li key={l.id} className="flex justify-between"><span className="font-mono">{l.id}</span><span>{l.book === 'cash' ? dept.cashLabel : l.bankName}</span><Amount value={l.amount} tone={l.direction === 'receipt' ? 'in' : 'out'} /></li>)}</ul>
          </div>
        )}
      </div>
    </DetailDrawer>
  );
};

// ---------------------------------------------------------------------------
// Cashbook
// ---------------------------------------------------------------------------

interface Row { id: string; row: FinRow }

const TenantName: React.FC<{ id?: string }> = ({ id }) => <>{useRentalNames().tenant(id)}</>;

const entryColumns = (book: 'cash' | 'bank', open: (r: FinRow) => void, reconciled?: (e: DeptBookEntry) => boolean, dept?: DeptId): Column<Row>[] => [
  { header: 'Entry ID', render: (_v, r) => <span className={`font-mono text-[11px] ${r.row.entry.reversedBy ? 'line-through text-slate-400' : 'text-slate-600'}`}>{r.row.entry.id}</span> },
  { header: 'Date', render: (_v, r) => <span className="whitespace-nowrap">{formatDate(r.row.entry.date)}</span> },
  ...(book === 'bank' ? [{ header: 'Bank Account', render: (_v: unknown, r: Row) => <span className="whitespace-nowrap">{r.row.entry.bankName?.split(' —')[0]}</span> } as Column<Row>] : []),
  { header: 'Party / Beneficiary', render: (_v, r) => <span className="font-semibold text-slate-900">{r.row.entry.partyName}</span> },
  { header: 'Description', render: (_v, r) => <span className="text-slate-600">{r.row.entry.purpose || r.row.entry.remarks || '—'}</span> },
  { header: 'Type', render: (_v, r) => <span><Direction d={r.row.entry.direction} book={book} /><span className="block text-[10px] text-slate-400">{r.row.entry.category}</span></span> },
  { header: 'Source', render: (_v, r) => <span className="text-slate-600">{originLabel[r.row.entry.origin]}{r.row.entry.reversalOf ? <span className="block text-[10px] text-rose-600">reversal</span> : null}</span> },
  ...(dept === 'rental'
    ? [
        { header: 'Property', render: (_v: unknown, r: Row) => <RentalPlace r={r.row.entry.rental} /> } as Column<Row>,
        { header: 'Agreement / Period', render: (_v: unknown, r: Row) => <span className="font-mono text-[11px]">{rentalStepText(r.row.entry.rental)}</span> } as Column<Row>,
      ]
    : dept === 'chit'
    ? [
        { header: 'Scheme / Group', render: (_v: unknown, r: Row) => <span className="font-mono text-[11px] whitespace-nowrap">{r.row.entry.chit?.schemeId ? <span className="block text-slate-400">{r.row.entry.chit.schemeId}</span> : null}{chitRefText(r.row.entry.chit)}</span> } as Column<Row>,
        { header: 'Instalment / Auction', render: (_v: unknown, r: Row) => <span className="font-mono text-[11px]">{chitStepText(r.row.entry.chit)}</span> } as Column<Row>,
      ]
    : [{ header: 'Loan ID', render: (_v: unknown, r: Row) => (r.row.entry.loanId ? <span className="font-mono">{r.row.entry.loanId}</span> : '—') } as Column<Row>]),
  { header: 'Classification', render: (_v, r) => <span><ClassBadge cls={r.row.entry.classification} />{r.row.entry.fundOwner && <span className="block mt-0.5 text-[10px] text-slate-500">{r.row.entry.fundOwner}</span>}</span> },
  { header: book === 'cash' ? 'Receipt' : 'Credit', className: 'text-right', render: (_v, r) => (r.row.entry.direction === 'receipt' ? <Amount value={r.row.entry.amount} tone="in" /> : '') },
  { header: book === 'cash' ? 'Payment' : 'Debit', className: 'text-right', render: (_v, r) => (r.row.entry.direction === 'payment' ? <Amount value={r.row.entry.amount} tone="out" /> : '') },
  { header: 'Running Balance', className: 'text-right', render: (_v, r) => <Amount value={r.row.running} tone={book === 'bank' ? 'bank' : undefined} bold /> },
  ...(reconciled ? [{ header: 'Reconciliation', render: (_v: unknown, r: Row) => (reconciled(r.row.entry) ? <Pill tone="green">Reconciled</Pill> : <Pill tone="slate">Unreconciled</Pill>) } as Column<Row>] : []),
  { header: 'Actions', className: 'text-right', render: (_v, r) => <button type="button" onClick={e => { e.stopPropagation(); open(r.row); }} className="text-[11px] font-semibold text-emerald-700 hover:underline">View</button> },
];

const searchEntry = (r: Row, q: string) => `${r.row.entry.id} ${r.row.entry.partyName} ${r.row.entry.purpose || ''} ${r.row.entry.reference || ''} ${r.row.entry.loanId || ''} ${r.row.entry.expenseId || ''} ${r.row.entry.transferId || ''} ${r.row.entry.fundOwner || ''} ${r.row.entry.chit?.groupId || ''} ${r.row.entry.chit?.receiptNumber || ''} ${r.row.entry.rental?.agreementId || ''} ${r.row.entry.rental?.receiptNumber || ''} ${r.row.entry.rental?.expenseId || ''}`.toLowerCase().includes(q.toLowerCase());

export const FinanceCashbookPage: React.FC = () => {
  const { can, latestCheck, entries: financeEntries, dept } = useFinanceBooks();
  const { data: chitData } = useChit();
  const [scheme, setScheme] = useState('all');
  const [grp, setGrp] = useState('all');
  const { parentProperties, rentalAgreements } = useERP();
  const rentalNames = useRentalNames();
  const [prop, setProp] = useState('all');
  const [tenant, setTenant] = useState('all');
  const api = useBooksApi();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cls, setCls] = useState('all');
  const [cat, setCat] = useState('all');
  const [origin, setOrigin] = useState('all');
  const [modal, setModal] = useState<null | { kind: 'entry'; categoryId?: string } | { kind: 'pull' | 'push' | 'count' }>(null);
  const [open, setOpen] = useState<FinRow | null>(null);
  const [trf, setTrf] = useState<string | null>(null);
  const toast = useToastMsg();

  const entries = financeEntries.filter(e => e.book === 'cash');
  const s = finSummary(entries, from, to);
  const check = latestCheck('cash');
  const all = finRunning(entries);
  const scoped = all.filter(r => inRange(r.entry.date, from, to));
  const rows: Row[] = scoped.filter(r => (cls === 'all' || r.entry.classification === cls) && (cat === 'all' || r.entry.category === cat) && (origin === 'all' || r.entry.origin === origin)
    && (scheme === 'all' || r.entry.chit?.schemeId === scheme) && (grp === 'all' || r.entry.chit?.groupId === grp)
    && (prop === 'all' || r.entry.rental?.parentPropertyId === prop) && (tenant === 'all' || r.entry.rental?.tenantProfileId === tenant)).map(r => ({ id: r.entry.id, row: r })).reverse();
  const cats = [...new Set(all.map(r => r.entry.category || ''))];

  if (!can('viewCashbook')) return <p className="text-xs text-slate-500">You do not have access to the {dept.cashLabel}.</p>;
  const action = (label: string, icon: React.ReactNode, fn: () => void, primary = false) => <button type="button" className={primary ? primaryBtn : secondaryBtn} onClick={fn}>{icon}<span>{label}</span></button>;
  return (
    <div className="space-y-5">
      <PageHeader title={dept.cashLabel} subtitle={`Physical cash of ${dept.module}${dept.ownership ? ' (personal funds)' : ''}. Closing Cash = Opening + Receipts − Payments; Central and cash↔bank movements are internal.`} breadcrumbs={crumbs(dept, 'Cashbook')}
        actions={can('addCash') && action('Add Cash Entry', <Plus className="w-4 h-4" />, () => setModal({ kind: 'entry' }), true)} />
      <div className="flex flex-wrap gap-2" aria-label="Cash actions">
        {can('addCash') && action('Add Cash Receipt', <ArrowDownToLine className="w-3.5 h-3.5" />, () => setModal({ kind: 'entry', categoryId: 'receipt' }))}
        {can('addCash') && action('Add Cash Payment', <ArrowUpFromLine className="w-3.5 h-3.5" />, () => setModal({ kind: 'entry', categoryId: 'payment' }))}
        {can('addCash') && action('Deposit Cash into Bank', <Building2 className="w-3.5 h-3.5" />, () => setModal({ kind: 'entry', categoryId: 'deposit' }))}
        {can('addCash') && action('Withdraw Cash from Bank', <Building2 className="w-3.5 h-3.5" />, () => setModal({ kind: 'entry', categoryId: 'withdrawal' }))}
        {can('requestFunds') && action('Receive Funds from Central', <ArrowDownToLine className="w-3.5 h-3.5" />, () => setModal({ kind: 'pull' }))}
        {can('returnFunds') && action('Return Funds to Central', <ArrowUpFromLine className="w-3.5 h-3.5" />, () => setModal({ kind: 'push' }))}
        {can('addCash') && action('Record Cash Adjustment', <Scale className="w-3.5 h-3.5" />, () => setModal({ kind: 'entry', categoryId: 'adjustment' }))}
        {action('Count Cash', <ClipboardCheck className="w-3.5 h-3.5" />, () => setModal({ kind: 'count' }))}
      </div>
      <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Opening cash" value={inr(s.opening)} hint={from ? `Before ${formatDate(from)}` : 'Opening balance entries'} />
        <Tile label="Cash receipts" value={<Amount value={s.receipts} tone="in" />} hint="Collections and other receipts" tone="in" />
        <Tile label="Cash payments" value={<Amount value={s.payments} tone="out" />} hint="Disbursements, expenses, payments" tone="out" />
        <Tile label="Received from Central" value={<Amount value={s.fromCentral} tone="in" />} hint="Internal transfer" />
        <Tile label="Remitted to Central" value={<Amount value={s.toCentral} tone="out" />} hint="Internal transfer" />
        <Tile label="Deposited into bank" value={<Amount value={s.internalOut} tone="out" />} hint={`Cash out, ${dept.module} bank in`} />
        <Tile label="Withdrawn from bank" value={<Amount value={s.internalIn} tone="in" />} hint={`${dept.module} bank out, cash in`} />
        <Tile label="Available cash" value={inr(s.closing)} hint={check ? <>Counted {inr(check.actual)} on {formatDate(check.date)} · <CheckPill status={check.status} /></> : 'Not counted yet'} tone={check && check.status !== 'Reconciled' ? 'warn' : undefined} />
      </div>
      {dept.id === 'chit' && <ChitCashTiles entries={scoped.map(r => r.entry)} />}
      {dept.id === 'rental' && <RentalCashTiles entries={scoped.map(r => r.entry)} />}
      <p className="text-[11px] font-mono text-slate-500" aria-label="Calculation">{inr(s.opening)} + {inr(s.receipts)} − {inr(s.payments)} + {inr(s.fromCentral)} − {inr(s.toCentral)} − {inr(s.internalOut)} + {inr(s.internalIn)} = {inr(s.closing)}</p>
      <ClassFilter value={cls} set={setCls} rows={scoped.map(r => r.entry)} />
      <DataTable data={rows} columns={entryColumns('cash', setOpen, undefined, dept.id)} keyExtractor={r => r.id} compact printable printTitle={dept.cashLabel} exportFileName={`${dept.id}_cashbook`}
        onRowClick={r => setOpen(r.row)} searchPlaceholder="Search entry, party, loan, reference..." searchFilter={searchEntry}
        emptyTitle="No cash entries" emptySubtitle="Collections and disbursements in cash appear here automatically."
        filterComponent={<div className="flex flex-wrap gap-2">
          <select aria-label="Category" value={cat} onChange={e => setCat(e.target.value)} className={filterCls}><option value="all">All categories</option>{cats.map(c => <option key={c}>{c}</option>)}</select>
          <select aria-label="Source" value={origin} onChange={e => setOrigin(e.target.value)} className={filterCls}><option value="all">All sources</option>{Object.entries(originLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          {dept.id === 'chit' && <>
            <select aria-label="Scheme" value={scheme} onChange={e => setScheme(e.target.value)} className={filterCls}><option value="all">All schemes</option>{chitData.schemes.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <select aria-label="Group" value={grp} onChange={e => setGrp(e.target.value)} className={filterCls}><option value="all">All groups</option>{chitData.groups.map(g => <option key={g.id} value={g.id}>{g.id}</option>)}</select>
          </>}
          {dept.id === 'rental' && <>
            <select aria-label="Property" value={prop} onChange={e => setProp(e.target.value)} className={filterCls}><option value="all">All properties</option>{parentProperties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select aria-label="Tenant" value={tenant} onChange={e => setTenant(e.target.value)} className={filterCls}><option value="all">All tenants</option>{[...new Set(rentalAgreements.map(a => a.tenantProfileId))].map(t => <option key={t} value={t}>{rentalNames.tenant(t)}</option>)}</select>
          </>}
        </div>} />
      <TransfersPanel target="cash" onOpen={setTrf} />
      {modal?.kind === 'entry' && <FinVoucherModal book="cash" categoryId={modal.categoryId} onClose={() => setModal(null)} onDone={m => { setModal(null); toast.ok(m); }} />}
      {(modal?.kind === 'pull' || modal?.kind === 'push') && <FundRequestModal kind={modal.kind} financeTarget="cash" onClose={() => setModal(null)} onDone={(m, id) => { setModal(null); toast.ok(m); setTrf(id); }} />}
      {modal?.kind === 'count' && <CheckModal api={api} kind="reconciliation" target="cash" onClose={() => setModal(null)} onDone={(m, w) => { setModal(null); w ? toast.warn(m) : toast.ok(m); }} />}
      {open && <FinEntryDrawer row={open} onClose={() => setOpen(null)} onDone={m => { setOpen(null); toast.ok(m); }} />}
      {trf && <TransferDrawer id={trf} onClose={() => setTrf(null)} onDone={toast.ok} />}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Bankbook
// ---------------------------------------------------------------------------

export const FinanceBankbookPage: React.FC = () => {
  const { can, latestCheck, ledgerBalance, entryReconciled, entries: financeEntries, accounts: financeAccounts, dept } = useFinanceBooks();
  const { parentProperties } = useERP();
  const [prop, setProp] = useState('all');
  const api = useBooksApi();
  const [selected, setSelected] = useState(financeAccounts[0]?.id || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cls, setCls] = useState('all');
  const [modal, setModal] = useState<null | 'entry' | 'account' | 'actual' | 'reconcile' | 'pull' | 'push'>(null);
  const [open, setOpen] = useState<FinRow | null>(null);
  const [trf, setTrf] = useState<string | null>(null);
  const toast = useToastMsg();

  const acc = financeAccounts.find(a => a.id === selected);
  const entries = financeEntries.filter(e => e.book === 'bank' && e.bankAccountId === selected);
  const s = finSummary(entries, from, to);
  const check = latestCheck(selected);
  const ledger = ledgerBalance(selected);
  const scoped = finRunning(entries).filter(r => inRange(r.entry.date, from, to));
  const rows: Row[] = scoped.filter(r => (cls === 'all' || r.entry.classification === cls) && (prop === 'all' || r.entry.rental?.parentPropertyId === prop)).map(r => ({ id: r.entry.id, row: r })).reverse();

  if (!can('viewBankbook')) return <p className="text-xs text-slate-500">You do not have access to the {dept.bankLabel}.</p>;
  return (
    <div className="space-y-5">
      <PageHeader title={dept.bankLabel} subtitle={`One ledger per ${dept.module} bank account. Actual balances are entered manually from statements — never fetched from the bank.`} breadcrumbs={crumbs(dept, 'Bankbook')}
        actions={<>
          {can('manageBankAccounts') && <button type="button" className={secondaryBtn} onClick={() => setModal('account')}><Building2 className="w-4 h-4" /><span>Add Bank Account</span></button>}
          <button type="button" className={secondaryBtn} onClick={() => setModal('actual')} disabled={!acc}><BadgeCheck className="w-4 h-4" /><span>Update Actual Bank Balance</span></button>
          {can('addBank') && <button type="button" className={primaryBtn} onClick={() => setModal('entry')} disabled={!acc}><Plus className="w-4 h-4" /><span>Add Bank Entry</span></button>}
        </>} />
      <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3" aria-label={`${dept.module} bank accounts`}>
        {financeAccounts.map(a => {
          const c = latestCheck(a.id);
          const on = a.id === selected;
          return (
            <li key={a.id}>
              <button type="button" aria-pressed={on} onClick={() => setSelected(a.id)} className={`w-full h-full text-left rounded-xl border bg-white p-4 focus:outline-hidden focus:ring-2 focus:ring-blue-500 ${on ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200 hover:border-blue-300'}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0"><span className="block truncate text-xs font-bold text-slate-900">{a.bankName.split(' —')[0]}</span><span className="block truncate text-[11px] text-slate-500">{a.accountName || a.accountType}</span></span>
                  {a.status === 'active' ? <Pill tone="green">Active</Pill> : <Pill tone="slate">Inactive</Pill>}
                </div>
                <p className="mt-2 text-[11px] text-slate-500"><AccountNumber number={a.accountNumber} noToggle /> · {a.ifsc}</p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                  <div><p className="text-slate-400">Recorded</p><Amount value={ledgerBalance(a.id)} tone="bank" bold /></div>
                  <div><p className="text-slate-400">Actual</p>{c ? <Amount value={c.actual} /> : <span className="text-slate-300">Not entered</span>}</div>
                </div>
                <p className="mt-2 text-[10px] text-slate-500">{c ? <>Verified {formatDate(c.date)} · <CheckPill status={c.status} /></> : 'Never reconciled'}</p>
              </button>
            </li>
          );
        })}
        {financeAccounts.length === 0 && <li className="text-xs text-slate-400">No {dept.module} bank accounts yet.</li>}
      </ul>
      {acc && (
        <section aria-labelledby="fin-acc" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="fin-acc" className="text-sm font-bold text-slate-900">{acc.bankName} <span className="font-normal text-slate-500">· <AccountNumber number={acc.accountNumber} /> · {acc.accountType}{acc.ownership ? ` · ${acc.ownership}` : ''}</span></h3>
            <div className="flex flex-wrap gap-2">
              {can('requestFunds') && <button type="button" className={secondaryBtn} onClick={() => setModal('pull')}><ArrowDownToLine className="w-3.5 h-3.5" /><span>Request Funds from Central</span></button>}
              {can('returnFunds') && <button type="button" className={secondaryBtn} onClick={() => setModal('push')}><ArrowUpFromLine className="w-3.5 h-3.5" /><span>Transfer Funds to Central</span></button>}
              {can('reconcile') && <button type="button" className={secondaryBtn} onClick={() => setModal('reconcile')}><Scale className="w-3.5 h-3.5" /><span>Reconcile</span></button>}
            </div>
          </div>
          <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />
          <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
            <Tile label="Opening balance" value={inr(s.opening)} />
            <Tile label="Total credits" value={<Amount value={s.credits} tone="in" />} tone="in" />
            <Tile label="Total debits" value={<Amount value={s.debits} tone="out" />} tone="out" />
            <Tile label="Ledger balance" value={<Amount value={ledger} tone="bank" />} tone="bank" />
            <Tile label="Actual bank balance" value={check ? inr(check.actual) : '—'} hint={check ? `${check.source}${check.reference ? ` · ${check.reference}` : ''}` : 'Enter from statement'} />
            <Tile label="Difference" value={check ? <Amount value={r2(check.actual - ledger)} tone="diff" signed /> : '—'} tone={check && Math.abs(check.actual - ledger) >= 0.005 ? 'warn' : undefined} />
            <Tile label="Last reconciliation" value={check ? formatDate(check.date) : '—'} hint={check ? <CheckPill status={check.status} /> : undefined} />
          </div>
          <ClassFilter value={cls} set={setCls} rows={scoped.map(r => r.entry)} />
          <DataTable data={rows} columns={entryColumns('bank', setOpen, entryReconciled, dept.id)} keyExtractor={r => r.id} compact printable printTitle={`${dept.bankLabel} — ${acc.bankName}`} exportFileName={`${dept.id}_bankbook_${acc.id}`}
            onRowClick={r => setOpen(r.row)} searchPlaceholder="Search entry, party, UTR, loan..." searchFilter={searchEntry}
            emptyTitle="No entries for this account" emptySubtitle="Bank collections and disbursements appear here automatically."
            filterComponent={dept.id === 'rental' ? <select aria-label="Property" value={prop} onChange={e => setProp(e.target.value)} className={filterCls}><option value="all">All properties</option>{parentProperties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : undefined} />
          <BalanceHistory target={selected} />
        </section>
      )}
      <TransfersPanel target="bank" onOpen={setTrf} />
      {modal === 'entry' && <FinVoucherModal book="bank" accountId={selected} onClose={() => setModal(null)} onDone={m => { setModal(null); toast.ok(m); }} />}
      {modal === 'account' && <AccountModal api={api} onClose={() => setModal(null)} onDone={m => { setModal(null); toast.ok(m); }} />}
      {(modal === 'actual' || modal === 'reconcile') && <CheckModal api={api} kind={modal === 'actual' ? 'actual_balance' : 'reconciliation'} target={selected} onClose={() => setModal(null)} onDone={(m, w) => { setModal(null); w ? toast.warn(m) : toast.ok(m); }} />}
      {(modal === 'pull' || modal === 'push') && <FundRequestModal kind={modal} financeTarget={selected} onClose={() => setModal(null)} onDone={(m, id) => { setModal(null); toast.ok(m); setTrf(id); }} />}
      {open && <FinEntryDrawer row={open} onClose={() => setOpen(null)} onDone={m => { setOpen(null); toast.ok(m); }} />}
      {trf && <TransferDrawer id={trf} onClose={() => setTrf(null)} onDone={toast.ok} />}
      {toast.node}
    </div>
  );
};

const BalanceHistory: React.FC<{ target: string }> = ({ target }) => {
  const { checks } = useFinanceBooks();
  const rows = checks.filter(c => c.target === target);
  if (!rows.length) return null;
  return (
    <section className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
      <h4 className="px-4 py-2 border-b border-slate-100 text-xs font-bold text-slate-800">Actual balance history</h4>
      <table className="w-full min-w-[720px] text-xs">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500"><tr>{['Date', 'Ledger at check', 'Actual', 'Difference', 'Source / ref', 'Status', 'By'].map((h, i) => <th key={h} className={`px-3 py-2 font-semibold ${i >= 1 && i <= 3 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map(c => (
          <tr key={c.id}><td className="px-3 py-2">{formatDate(c.date)}</td><td className="px-3 py-2 text-right"><Amount value={c.ledger} /></td><td className="px-3 py-2 text-right"><Amount value={c.actual} bold /></td><td className="px-3 py-2 text-right"><Amount value={c.difference} tone="diff" signed /></td><td className="px-3 py-2">{c.source}{c.reference ? ` · ${c.reference}` : ''}</td><td className="px-3 py-2"><CheckPill status={c.status} /></td><td className="px-3 py-2">{c.by}</td></tr>
        ))}</tbody>
      </table>
    </section>
  );
};

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

const EXP_TONE: Record<ExpenseStatus, 'slate' | 'blue' | 'amber' | 'green' | 'rose' | 'purple'> = {
  Draft: 'slate', Submitted: 'blue', Approved: 'purple', 'Pending Payment': 'amber', 'Partially Paid': 'amber', Paid: 'green', Rejected: 'rose', Cancelled: 'slate',
};
const ExpPill: React.FC<{ s: ExpenseStatus }> = ({ s }) => <Pill tone={EXP_TONE[s]}>{s}</Pill>;

/** Payment fields shared by "pay now" and "record payment". */
const PaymentFields: React.FC<{ value: PaymentInput; set: (p: PaymentInput) => void; max?: number }> = ({ value, set, max }) => {
  const { ledgerBalance, accounts: financeAccounts, dept } = useFinanceBooks();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <Field label="Amount paid (₹)" required><input type="number" min={0.01} step="0.01" value={value.amount || ''} onChange={e => set({ ...value, amount: Number(e.target.value) })} className={`${inputCls} font-mono font-bold`} />{max !== undefined && <p className="mt-1 text-[10px] text-slate-400">Remaining {inr(max)}</p>}</Field>
      <Field label="Payment date" required><input type="date" max={todayISO()} value={value.date} onChange={e => set({ ...value, date: e.target.value })} className={inputCls} /></Field>
      <Field label="Paid from" required>
        <select value={value.mode === 'cash' ? 'cash' : value.accountId || ''} onChange={e => set(e.target.value === 'cash' ? { ...value, mode: 'cash', accountId: undefined } : { ...value, mode: 'bank' as PaymentMode, accountId: e.target.value })} className={inputCls}>
          <option value="cash">{dept.cashLabel} ({inr(ledgerBalance('cash'))})</option>
          {financeAccounts.filter(a => a.status === 'active').map(a => <option key={a.id} value={a.id}>{a.bankName.split(' —')[0]} {maskAccount(a.accountNumber)} ({inr(ledgerBalance(a.id))})</option>)}
        </select>
      </Field>
      <Field label="Reference number"><input value={value.reference || ''} onChange={e => set({ ...value, reference: e.target.value })} className={`${inputCls} font-mono`} /></Field>
    </div>
  );
};

/** Department expense form; also opened from Master Expense → Create Expense inside the chosen department's provider. */
export const ExpenseModal: React.FC<{ expense?: FinExpense; onClose: () => void; onDone: (m: string, id?: string) => void }> = ({ expense, onClose, onDone }) => {
  const { categories, createExpense, updateExpense, can, dept } = useFinanceBooks();
  const { data: chitData } = useChit();
  const { loans, personalLoans, parentProperties, childProperties, rentalAgreements } = useERP();
  const rentalNames = useRentalNames();
  const [f, setF] = useState({
    date: expense?.date || todayISO(), category: expense?.category || categories[0], description: expense?.description || '', payee: expense?.payee || '',
    invoiceNo: expense?.invoiceNo || '', amount: expense ? String(expense.amount) : '', classification: expense?.classification || ('accounted' as TransactionClassification), remarks: expense?.remarks || '',
    groupId: expense?.groupId || '', loanId: expense?.loanId || '', fundOwner: expense?.fundOwner || dept.defaultOwner || '',
    parentPropertyId: expense?.parentPropertyId || '', childPropertyId: expense?.childPropertyId || '', agreementId: expense?.agreementId || '',
  });
  const loanOptions = (dept.id === 'personal' ? personalLoans : loans).filter(l => l.status !== 'pending_approval');
  const units = childProperties.filter(c => c.parentPropertyId === f.parentPropertyId);
  const agreements = rentalAgreements.filter(a => (f.childPropertyId ? a.childPropertyId === f.childPropertyId : units.some(u => u.id === a.childPropertyId)));
  const [file, setFile] = useState<{ name: string; size: string } | null>(null);
  const [payNow, setPayNow] = useState(false);
  const [pay, setPay] = useState<PaymentInput>({ amount: 0, date: todayISO(), mode: 'cash' });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF(p => ({ ...p, [k]: v }));
  const agreement = rentalAgreements.find(a => a.id === f.agreementId);
  const data = {
    ...f, amount: Number(f.amount), invoiceNo: f.invoiceNo.trim() || undefined, remarks: f.remarks.trim() || undefined, attachmentName: file?.name,
    groupId: f.groupId || undefined, schemeId: chitData.groups.find(g => g.id === f.groupId)?.schemeId, loanId: f.loanId || undefined,
    fundOwner: dept.ownership ? f.fundOwner.trim() : undefined, parentPropertyId: f.parentPropertyId || undefined, childPropertyId: f.childPropertyId || undefined,
    agreementId: f.agreementId || undefined, tenantProfileId: agreement?.tenantProfileId,
  };
  const save = (action: 'draft' | 'submit' | 'pay_now') => {
    if (expense) { const r = updateExpense(expense.id, data); if (!r.ok) return setError(r.error); return onDone(`${expense.id} updated.`); }
    const r = createExpense(data, action, action === 'pay_now' ? { ...pay, amount: pay.amount || Number(f.amount) } : undefined);
    if (!r.ok) return setError(r.error);
    onDone(action === 'pay_now' ? `${r.value.id} recorded and paid; the payment is linked to the ${pay.mode === 'cash' ? 'Cashbook' : 'Bankbook'}.` : `${r.value.id} ${action === 'draft' ? 'saved as draft' : 'submitted for approval'}. No balance changed.`, r.value.id);
  };
  return (
    <Modal isOpen onClose={onClose} title={expense ? `Edit ${expense.id}` : `New ${dept.module} Expense`} subtitle="Recording an expense does not move money. Only an actual payment posts to the Cashbook or Bankbook." maxWidth="3xl">
      <form onSubmit={e => { e.preventDefault(); save(payNow ? 'pay_now' : 'submit'); }} noValidate className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Expense date" required><input type="date" max={todayISO()} value={f.date} onChange={e => set('date', e.target.value)} className={inputCls} /></Field>
          <Field label="Category" required><select value={f.category} onChange={e => set('category', e.target.value)} className={inputCls}>{categories.map(c => <option key={c}>{c}</option>)}</select></Field>
          {dept.id === 'chit' && (
            <Field label="Related scheme / group">
              <select value={f.groupId} onChange={e => set('groupId', e.target.value)} className={inputCls}>
                <option value="">Not group-specific</option>
                {chitData.groups.map(g => <option key={g.id} value={g.id}>{g.id} · {g.name} ({g.schemeId})</option>)}
              </select>
            </Field>
          )}
          <Field label="Amount (₹)" required><input type="number" min={0.01} step="0.01" value={f.amount} onChange={e => set('amount', e.target.value)} className={`${inputCls} font-mono font-bold`} /></Field>
          <Field label="Description" required className="sm:col-span-2"><input value={f.description} onChange={e => set('description', e.target.value)} className={inputCls} /></Field>
          <Field label="Vendor / payee" required><input value={f.payee} onChange={e => set('payee', e.target.value)} className={inputCls} /></Field>
          <Field label="Invoice number"><input value={f.invoiceNo} onChange={e => set('invoiceNo', e.target.value)} className={`${inputCls} font-mono`} /></Field>
          <Field label="Classification"><select value={f.classification} onChange={e => set('classification', e.target.value)} className={inputCls}><option value="accounted">Accounted Official</option><option value="non_accounted">Non-accounted Operational</option></select></Field>
          <Field label="Bill / invoice"><FilePicker value={file} onChange={setFile} /></Field>
          {(dept.id === 'finance' || dept.id === 'personal') && (
            <Field label={dept.id === 'personal' ? 'Related personal loan' : 'Related loan'}>
              <select value={f.loanId} onChange={e => set('loanId', e.target.value)} className={inputCls}><option value="">Not loan-specific</option>{loanOptions.map(l => <option key={l.id} value={l.id}>{l.id}</option>)}</select>
            </Field>
          )}
          {dept.ownership && <Field label="Fund owner" required><input value={f.fundOwner} onChange={e => set('fundOwner', e.target.value)} className={inputCls} /></Field>}
          {dept.id === 'rental' && <>
            <Field label="Property" required>
              <select value={f.parentPropertyId} onChange={e => setF(p => ({ ...p, parentPropertyId: e.target.value, childPropertyId: '', agreementId: '' }))} className={inputCls}>
                <option value="">Select property…</option>{parentProperties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Unit">
              <select value={f.childPropertyId} disabled={!f.parentPropertyId} onChange={e => setF(p => ({ ...p, childPropertyId: e.target.value, agreementId: '' }))} className={inputCls}>
                <option value="">Common / whole building</option>{units.map(u => <option key={u.id} value={u.id}>{u.unitNumber}</option>)}
              </select>
            </Field>
            <Field label="Tenant / agreement">
              <select value={f.agreementId} disabled={!f.parentPropertyId} onChange={e => set('agreementId', e.target.value)} className={inputCls}>
                <option value="">Not tenant-specific</option>{agreements.map(a => <option key={a.id} value={a.id}>{a.id} · {rentalNames.tenant(a.tenantProfileId)}</option>)}
              </select>
            </Field>
          </>}
          <Field label="Remarks" className="sm:col-span-3"><input value={f.remarks} onChange={e => set('remarks', e.target.value)} className={inputCls} /></Field>
        </div>
        {!expense && can('approveExpense') && (
          <label className="flex items-center gap-2 font-semibold text-slate-700"><input type="checkbox" checked={payNow} onChange={e => setPayNow(e.target.checked)} className="accent-emerald-600" />Already paid — approve and record the payment now</label>
        )}
        {payNow && <PaymentFields value={{ ...pay, amount: pay.amount || Number(f.amount) || 0 }} set={setPay} />}
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          {!expense && !payNow && <button type="button" className={secondaryBtn} onClick={() => save('draft')}>Save as Draft</button>}
          <button type="submit" className={primaryBtn}>{expense ? 'Save Changes' : payNow ? 'Record & Pay' : 'Submit for Approval'}</button>
        </div>
      </form>
    </Modal>
  );
};

const STEPS: ExpenseStatus[] = ['Draft', 'Submitted', 'Approved', 'Paid'];

/** Expense details, lifecycle and payments; also opened from Master Expense inside the expense's department provider. */
export const ExpenseDrawer: React.FC<{ id: string; onClose: () => void; onDone: (m: string) => void }> = ({ id, onClose, onDone }) => {
  const { expenses, moveExpense, payExpense, can, entries: financeEntries, dept } = useFinanceBooks();
  const x = expenses.find(e => e.id === id);
  const [mode, setMode] = useState<null | 'pay' | 'reject' | 'cancel' | 'edit'>(null);
  const [pay, setPay] = useState<PaymentInput>({ amount: 0, date: todayISO(), mode: 'cash' });
  const [error, setError] = useState<string | null>(null);
  if (!x) return null;
  const paid = expensePaid(x);
  const remaining = r2(x.amount - paid);
  const step = x.status === 'Paid' ? 3 : ['Approved', 'Pending Payment', 'Partially Paid'].includes(x.status) ? 2 : x.status === 'Submitted' ? 1 : 0;
  const run = (r: { ok: boolean; error?: string }, m: string) => { if (!r.ok) return setError((r as { error: string }).error); setError(null); setMode(null); onDone(m); };
  const payable = ['Approved', 'Pending Payment', 'Partially Paid'].includes(x.status);
  return (
    <DetailDrawer isOpen onClose={onClose} title={x.id} subtitle={`${x.category} · ${x.payee}`} badge={<ExpPill s={x.status} />} size="lg">
      <div className="space-y-5 text-xs">
        {!['Rejected', 'Cancelled'].includes(x.status) && (
          <ol className="flex items-center gap-2" aria-label="Expense progress">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-2 flex-1 last:flex-none">
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${i < step || x.status === 'Paid' ? 'bg-emerald-600 text-white' : i === step ? 'bg-emerald-100 text-emerald-800 ring-2 ring-emerald-500' : 'bg-slate-100 text-slate-500'}`} aria-current={i === step ? 'step' : undefined}>{i < step || x.status === 'Paid' ? <CheckCircle2 className="w-3.5 h-3.5" /> : i + 1}</span>
                <span className={`font-semibold ${i === step ? 'text-slate-900' : 'text-slate-500'}`}>{s === 'Paid' && x.status === 'Partially Paid' ? 'Partially Paid' : s}</span>
                {i < STEPS.length - 1 && <span className="flex-1 h-px bg-slate-200" aria-hidden />}
              </li>
            ))}
          </ol>
        )}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
          {([['Expense date', formatDate(x.date)], ['Category', x.category], ['Description', x.description], ['Vendor / payee', x.payee], ['Invoice no.', x.invoiceNo || '—'],
            ['Classification', <ClassBadge key="c" cls={x.classification} />], ['Expense amount', <Amount key="a" value={x.amount} bold />], ['Paid', <Amount key="p" value={paid} tone={paid ? 'out' : 'muted'} bold />],
            ['Remaining', <Amount key="r" value={remaining} />], ['Department', dept.module],
            ...(x.loanId ? [['Related loan', x.loanId] as [string, React.ReactNode]] : []),
            ...(x.fundOwner ? [['Fund owner', x.fundOwner] as [string, React.ReactNode]] : []),
            ...(x.groupId ? [['Chit scheme / group', `${x.schemeId || '—'} · ${x.groupId}`] as [string, React.ReactNode]] : []),
            ...(x.parentPropertyId ? [['Property / unit', <RentalPlace key="rp" r={{ parentPropertyId: x.parentPropertyId, childPropertyId: x.childPropertyId }} />] as [string, React.ReactNode]] : []),
            ...(x.agreementId ? [['Tenant / agreement', <span key="ta">{x.agreementId} · <TenantName id={x.tenantProfileId} /></span>] as [string, React.ReactNode]] : []),
            ['Bill', x.attachmentName || '—'], ['Created', `${x.createdBy} · ${new Date(x.createdAt).toLocaleString('en-IN')}`], ['Remarks', x.remarks || '—'],
          ] as [string, React.ReactNode][]).map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-slate-100 pb-1.5"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold text-slate-900">{v}</dd></div>)}
        </dl>
        {x.status !== 'Paid' && <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600">Expense recorded ≠ expense paid. Balances change only when a payment is recorded below.</p>}

        {!mode && (
          <div className="flex flex-wrap gap-2">
            {x.status === 'Draft' && <button type="button" className={primaryBtn} onClick={() => run(moveExpense(x.id, 'Submitted'), `${x.id} submitted for approval.`)}>Submit</button>}
            {['Draft', 'Submitted'].includes(x.status) && <button type="button" className={secondaryBtn} onClick={() => setMode('edit')}>Edit</button>}
            {x.status === 'Submitted' && can('approveExpense') && <button type="button" className={primaryBtn} onClick={() => run(moveExpense(x.id, 'Approved'), `${x.id} approved. Record the payment when it is made.`)}>Approve</button>}
            {x.status === 'Submitted' && can('approveExpense') && <button type="button" className={secondaryBtn} onClick={() => setMode('reject')}>Reject</button>}
            {x.status === 'Approved' && <button type="button" className={secondaryBtn} onClick={() => run(moveExpense(x.id, 'Pending Payment'), `${x.id} queued for payment.`)}>Queue for Payment</button>}
            {payable && <button type="button" className={primaryBtn} onClick={() => { setPay({ amount: remaining, date: todayISO(), mode: 'cash' }); setMode('pay'); }}><Receipt className="w-3.5 h-3.5" /><span>Record Payment</span></button>}
            {['Draft', 'Submitted', 'Approved', 'Pending Payment'].includes(x.status) && <button type="button" className={secondaryBtn} onClick={() => setMode('cancel')}>Cancel Expense</button>}
            {x.status === 'Submitted' && !can('approveExpense') && <p className="text-slate-500">Awaiting Administrator approval.</p>}
          </div>
        )}
        {mode === 'pay' && (
          <form className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3" onSubmit={e => { e.preventDefault(); run(payExpense(x.id, pay), `Payment recorded and linked to ${x.id}.`); }}>
            <p className="font-bold text-slate-800">Record actual payment</p>
            <PaymentFields value={pay} set={setPay} max={remaining} />
            <FormError message={error} />
            <div className="flex justify-end gap-2"><button type="button" className={secondaryBtn} onClick={() => setMode(null)}>Back</button><button type="submit" className={primaryBtn}>Confirm Payment</button></div>
          </form>
        )}
        {mode === 'edit' && <ExpenseModal expense={x} onClose={() => setMode(null)} onDone={m => { setMode(null); onDone(m); }} />}
        {(mode === 'reject' || mode === 'cancel') && (
          <ReasonDialog title={mode === 'reject' ? `Reject ${x.id}` : `Cancel ${x.id}`} text={mode === 'reject' ? 'The submitter will see the reason.' : 'No money has moved; the expense is closed without payment.'} confirm={mode === 'reject' ? 'Reject' : 'Cancel Expense'} danger
            onClose={() => setMode(null)} onConfirm={r => { const res = moveExpense(x.id, mode === 'reject' ? 'Rejected' : 'Cancelled', r); if (!res.ok) return (res as { error: string }).error; setMode(null); onDone(`${x.id} ${mode === 'reject' ? 'rejected' : 'cancelled'}.`); return null; }} />
        )}
        {x.payments.length > 0 && (
          <section>
            <h4 className="font-bold text-slate-800 mb-1">Payments (linked book entries)</h4>
            <table className="w-full"><tbody className="divide-y divide-slate-100">{x.payments.map(p => {
              const entry = financeEntries.find(e => e.id === p.entryId);
              return <tr key={p.id}><td className="py-1.5">{formatDate(p.date)}</td><td>{p.mode === 'cash' ? dept.cashLabel : entry?.bankName?.split(' —')[0]}</td><td className="font-mono text-slate-500">{p.entryId}</td><td className="font-mono">{p.reference || '—'}</td><td className="text-right"><Amount value={p.amount} tone="out" bold /></td></tr>;
            })}</tbody></table>
          </section>
        )}
        <section>
          <h4 className="font-bold text-slate-800 mb-1">History</h4>
          <ol className="space-y-1.5 border-l-2 border-slate-200 pl-3">{x.history.map((h, i) => <li key={i}><p className="font-semibold text-slate-800">{h.action}</p><p className="text-[10px] text-slate-500">{h.by} · {new Date(h.at).toLocaleString('en-IN')}{h.note ? ` · ${h.note}` : ''}</p></li>)}</ol>
        </section>
      </div>
    </DetailDrawer>
  );
};

export const FinanceExpensesPage: React.FC = () => {
  const { expenses, categories, addCategory, can, dept } = useFinanceBooks();
  const [status, setStatus] = useState('all');
  const [cat, setCat] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catError, setCatError] = useState<string | null>(null);
  const toast = useToastMsg();

  const live = expenses.filter(x => !['Rejected', 'Cancelled', 'Draft'].includes(x.status) && inRange(x.date, from, to));
  const payments = live.flatMap(x => x.payments);
  const total = live.reduce((s, x) => s + x.amount, 0);
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  const byCat = useMemo(() => categories.map(c => ({ c, amount: live.filter(x => x.category === c).reduce((s, x) => s + x.amount, 0) })).filter(x => x.amount > 0).sort((a, b) => b.amount - a.amount), [categories, live]);
  const byMonth = useMemo(() => {
    const m = new Map<string, { recorded: number; paid: number }>();
    live.forEach(x => { const k = x.date.slice(0, 7); const v = m.get(k) || { recorded: 0, paid: 0 }; v.recorded += x.amount; m.set(k, v); });
    payments.forEach(p => { const k = p.date.slice(0, 7); const v = m.get(k) || { recorded: 0, paid: 0 }; v.paid += p.amount; m.set(k, v); });
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6);
  }, [live, payments]);
  const rows = expenses.filter(x => (status === 'all' || x.status === status) && (cat === 'all' || x.category === cat) && inRange(x.date, from, to));

  const columns: Column<FinExpense>[] = [
    { header: 'Expense ID', accessor: 'id', sortable: true, render: (_v, x) => <span className="font-mono font-bold text-slate-900">{x.id}</span> },
    { header: 'Date', accessor: 'date', sortable: true, render: (_v, x) => <span className="whitespace-nowrap">{formatDate(x.date)}</span> },
    { header: 'Category', accessor: 'category' },
    ...(dept.id === 'chit' ? [{ header: 'Group', render: (_v: unknown, x: FinExpense) => <span className="font-mono text-[11px]">{x.groupId || '—'}</span> } as Column<FinExpense>] : []),
    { header: 'Description', render: (_v, x) => <span className="text-slate-700">{x.description}</span> },
    { header: 'Vendor / Payee', accessor: 'payee', render: (_v, x) => <span className="font-semibold text-slate-900">{x.payee}</span> },
    { header: 'Invoice', render: (_v, x) => <span className="font-mono text-[11px]">{x.invoiceNo || '—'}</span> },
    { header: 'Amount', className: 'text-right', render: (_v, x) => <Amount value={x.amount} bold /> },
    { header: 'Paid', className: 'text-right', render: (_v, x) => <Amount value={expensePaid(x)} tone={expensePaid(x) ? 'out' : 'muted'} /> },
    { header: 'Paid From', render: (_v, x) => (x.payments.length ? [...new Set(x.payments.map(p => (p.mode === 'cash' ? 'Cash' : 'Bank')))].join(' + ') : '—') },
    { header: 'Classification', render: (_v, x) => <ClassBadge cls={x.classification} /> },
    { header: 'Status', accessor: 'status', render: (_v, x) => <ExpPill s={x.status} /> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title={`${dept.module} Expenses`} subtitle={`Operational expenses of ${dept.module}${dept.ownership ? ', kept apart from company Finance expenses' : ''}. Recording an expense never moves money; only a recorded payment does.`} breadcrumbs={crumbs(dept, 'Expenses')}
        actions={can('createExpense') && <button type="button" className={primaryBtn} onClick={() => setNewOpen(true)}><Plus className="w-4 h-4" /><span>New Expense</span></button>} />
      <RangeFilter from={from} to={to} set={(f, t) => { setFrom(f); setTo(t); }} />
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Tile label="Total expenses" value={inr(total)} hint={`${live.length} recorded (excl. drafts)`} />
        <Tile label="Paid" value={<Amount value={paid} tone="out" />} tone="out" />
        <Tile label="Pending payment" value={<Amount value={r2(total - paid)} />} hint={`${live.filter(x => x.status !== 'Paid').length} not fully paid`} tone={total - paid > 0 ? 'warn' : undefined} />
        <Tile label="Paid through cash" value={inr(payments.filter(p => p.mode === 'cash').reduce((s, p) => s + p.amount, 0))} />
        <Tile label="Paid through bank" value={<Amount value={payments.filter(p => p.mode !== 'cash').reduce((s, p) => s + p.amount, 0)} tone="bank" />} tone="bank" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <section className="bg-white rounded-xl border border-slate-200 p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-2">Monthly summary</h3>
          {byMonth.length === 0 ? <p className="text-slate-400">No expenses yet.</p> : (
            <table className="w-full"><thead className="text-[10px] uppercase text-slate-500"><tr><th className="text-left py-1">Month</th><th className="text-right">Recorded</th><th className="text-right">Paid</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{byMonth.map(([k, v]) => <tr key={k}><td className="py-1.5">{new Date(`${k}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })}</td><td className="text-right"><Amount value={v.recorded} /></td><td className="text-right"><Amount value={v.paid} tone="out" /></td></tr>)}</tbody></table>
          )}
        </section>
        <section className="bg-white rounded-xl border border-slate-200 p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-2">By category</h3>
          {byCat.length === 0 ? <p className="text-slate-400">No expenses yet.</p> : (
            <ul className="space-y-2">{byCat.map(({ c, amount }) => (
              <li key={c}>
                <div className="flex justify-between"><span className="text-slate-700">{c}</span><Amount value={amount} /></div>
                <div className="mt-1 h-1.5 rounded-full bg-slate-100" aria-hidden><div className="h-1.5 rounded-full bg-slate-500" style={{ width: `${Math.round((amount / total) * 100)}%` }} /></div>
              </li>
            ))}</ul>
          )}
        </section>
        <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <h3 className="text-sm font-bold text-slate-900">Categories</h3>
          <div className="flex flex-wrap gap-1.5">{categories.map(c => <Pill key={c} tone="slate">{c}</Pill>)}</div>
          {can('approveExpense') && (
            <form className="flex gap-2" onSubmit={e => { e.preventDefault(); const r = addCategory(catName); if (!r.ok) return setCatError(r.error); setCatName(''); setCatError(null); toast.ok('Category added.'); }}>
              <input aria-label="New category" value={catName} onChange={e => setCatName(e.target.value)} placeholder="New category" className={`${inputCls} flex-1`} />
              <button type="submit" className={secondaryBtn}>Add</button>
            </form>
          )}
          <FormError message={catError} />
        </section>
      </div>
      <DataTable data={rows} columns={columns} keyExtractor={x => x.id} compact printable printTitle={`${dept.module} Expense Register`} exportFileName={`${dept.id}_expenses`}
        onRowClick={x => setOpenId(x.id)} searchPlaceholder="Search ID, payee, invoice, description..."
        searchFilter={(x, q) => `${x.id} ${x.payee} ${x.invoiceNo || ''} ${x.description}`.toLowerCase().includes(q.toLowerCase())}
        emptyTitle="No expenses" emptySubtitle="Use New Expense to record one."
        filterComponent={<div className="flex flex-wrap gap-2">
          <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className={filterCls}><option value="all">All statuses</option>{Object.keys(EXP_TONE).map(s => <option key={s}>{s}</option>)}</select>
          <select aria-label="Category" value={cat} onChange={e => setCat(e.target.value)} className={filterCls}><option value="all">All categories</option>{categories.map(c => <option key={c}>{c}</option>)}</select>
        </div>} />
      {newOpen && <ExpenseModal onClose={() => setNewOpen(false)} onDone={m => { setNewOpen(false); toast.ok(m); }} />}
      {openId && <ExpenseDrawer id={openId} onClose={() => setOpenId(null)} onDone={toast.ok} />}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Fund transfers with Central Treasury
// ---------------------------------------------------------------------------

export const DeptTransfersPage: React.FC = () => {
  const { can, dept, transfers } = useFinanceBooks();
  const [modal, setModal] = useState<null | 'pull' | 'push'>(null);
  const [trf, setTrf] = useState<string | null>(null);
  const toast = useToastMsg();
  const open = transfers.filter(t => !['Completed', 'Rejected', 'Cancelled'].includes(t.status));
  return (
    <div className="space-y-5">
      <PageHeader title={`${dept.module} Fund Transfers`} subtitle="Pull funds from Central Treasury or return surplus. Central Treasury approves and records each transfer; both sides post under one transfer reference." breadcrumbs={crumbs(dept, 'Fund Transfers')}
        actions={<>
          {can('returnFunds') && <button type="button" className={secondaryBtn} onClick={() => setModal('push')}><ArrowUpFromLine className="w-4 h-4" /><span>Transfer Funds to Central</span></button>}
          {can('requestFunds') && <button type="button" className={primaryBtn} onClick={() => setModal('pull')}><ArrowDownToLine className="w-4 h-4" /><span>Request Funds from Central</span></button>}
        </>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Open transfers" value={open.length} hint="Awaiting approval, transfer or receipt" />
        <Tile label="Received from Central" value={<Amount value={transfers.filter(t => t.direction === 'outgoing').reduce((s, t) => s + transferDone(t), 0)} tone="in" />} tone="in" />
        <Tile label="Returned to Central" value={<Amount value={transfers.filter(t => t.direction === 'incoming').reduce((s, t) => s + transferDone(t), 0)} tone="out" />} tone="out" />
        <Tile label="Requested, not yet moved" value={inr(open.reduce((s, t) => s + Math.max(0, (t.direction === 'outgoing' ? t.approved ?? t.requested : t.requested) - transferDone(t)), 0))} hint="No balance changes until recorded" />
      </div>
      {dept.id === 'chit' && <ChitObligationsPanel />}
      <TransfersPanel onOpen={setTrf} />
      {modal && <FundRequestModal kind={modal} onClose={() => setModal(null)} onDone={(m, id) => { setModal(null); toast.ok(m); setTrf(id); }} />}
      {trf && <TransferDrawer id={trf} onClose={() => setTrf(null)} onDone={toast.ok} />}
      {toast.node}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Reconciliation (cash count and bank statements, with history)
// ---------------------------------------------------------------------------

export const DeptReconciliationPage: React.FC = () => {
  const { can, dept, accounts, ledgerBalance, latestCheck, checks } = useFinanceBooks();
  const api = useBooksApi();
  const [modal, setModal] = useState<null | { kind: 'actual_balance' | 'reconciliation'; target: string }>(null);
  const toast = useToastMsg();
  const books = [{ id: 'cash', name: dept.cashLabel, sub: 'Physical cash count' }, ...accounts.map(a => ({ id: a.id, name: a.bankName.split(' —')[0], sub: `${a.accountName || a.accountType} · ${maskAccount(a.accountNumber)}` }))];
  const counts = (s: string) => checks.filter(c => c.status === s).length;
  return (
    <div className="space-y-5">
      <PageHeader title={`${dept.module} Reconciliation`} subtitle="Compare the ledger with counted cash and bank statements. Differences are recorded for review and corrected only through an authorised adjustment entry — never by overwriting the ledger." breadcrumbs={crumbs(dept, 'Reconciliation')} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Reconciled" value={counts('Reconciled')} tone="in" />
        <Tile label="Difference found" value={counts('Difference Found')} tone={counts('Difference Found') ? 'warn' : undefined} />
        <Tile label="Pending verification" value={counts('Pending Verification')} />
        <Tile label="Adjustment required" value={counts('Adjustment Required')} tone={counts('Adjustment Required') ? 'warn' : undefined} />
      </div>
      <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3" aria-label="Books to reconcile">
        {books.map(b => {
          const c = latestCheck(b.id);
          const ledger = ledgerBalance(b.id);
          return (
            <li key={b.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-3">
              <div className="flex items-start justify-between gap-2"><span><span className="block text-sm font-bold text-slate-900">{b.name}</span><span className="text-slate-500">{b.sub}</span></span>{c ? <CheckPill status={c.status} /> : <Pill tone="slate">Never checked</Pill>}</div>
              <dl className="grid grid-cols-3 gap-2">
                <div><dt className="text-slate-400">Ledger</dt><dd><Amount value={ledger} bold /></dd></div>
                <div><dt className="text-slate-400">{b.id === 'cash' ? 'Counted' : 'Actual'}</dt><dd>{c ? <Amount value={c.actual} /> : '—'}</dd></div>
                <div><dt className="text-slate-400">Difference</dt><dd>{c ? <Amount value={r2(c.actual - ledger)} tone="diff" signed /> : '—'}</dd></div>
              </dl>
              <p className="text-[11px] text-slate-500">{c ? `Last checked ${formatDate(c.date)} by ${c.by}${c.reference ? ` · ${c.reference}` : ''}` : 'No check recorded yet'}</p>
              <div className="flex flex-wrap gap-2">
                {b.id !== 'cash' && <button type="button" className={secondaryBtn} onClick={() => setModal({ kind: 'actual_balance', target: b.id })}>Update Actual Balance</button>}
                {can('reconcile') && <button type="button" className={primaryBtn} onClick={() => setModal({ kind: 'reconciliation', target: b.id })}>{b.id === 'cash' ? 'Reconcile Cash' : 'Reconcile'}</button>}
              </div>
            </li>
          );
        })}
      </ul>
      <section className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <h3 className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-slate-900">Reconciliation history</h3>
        <table className="w-full min-w-[860px] text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500"><tr>{['Date', 'Book', 'Type', 'Ledger', 'Actual', 'Difference', 'Source / reference', 'Status', 'By', 'Remarks'].map((h, i) => <th key={h} className={`px-3 py-2 font-semibold ${i >= 3 && i <= 5 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {checks.length === 0 && <tr><td colSpan={10} className="px-3 py-6 text-center text-slate-400">No reconciliations yet.</td></tr>}
            {checks.map(c => (
              <tr key={c.id}>
                <td className="px-3 py-2 whitespace-nowrap">{formatDate(c.date)}</td>
                <td className="px-3 py-2">{books.find(b => b.id === c.target)?.name || c.target}</td>
                <td className="px-3 py-2">{c.kind === 'reconciliation' ? 'Reconciliation' : 'Actual balance'}</td>
                <td className="px-3 py-2 text-right"><Amount value={c.ledger} /></td>
                <td className="px-3 py-2 text-right"><Amount value={c.actual} bold /></td>
                <td className="px-3 py-2 text-right"><Amount value={c.difference} tone="diff" signed /></td>
                <td className="px-3 py-2">{c.source}{c.reference ? ` · ${c.reference}` : ''}</td>
                <td className="px-3 py-2"><CheckPill status={c.status} /></td>
                <td className="px-3 py-2">{c.by}</td>
                <td className="px-3 py-2 text-slate-500">{c.remarks || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {modal && <CheckModal api={api} kind={modal.kind} target={modal.target} onClose={() => setModal(null)} onDone={(m, w) => { setModal(null); w ? toast.warn(m) : toast.ok(m); }} />}
      {toast.node}
    </div>
  );
};

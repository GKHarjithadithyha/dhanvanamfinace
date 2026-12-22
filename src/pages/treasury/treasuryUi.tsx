import React, { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Eye, EyeOff, Link2 } from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { Modal } from '../../components/common/Modal';
import { DetailDrawer } from '../../components/common/DetailDrawer';
import { formatDate } from '../../utils/formatters';
import { BankAccount, BankBookEntry, CashBookEntry, TransactionClassification } from '../../types';
import { FilePicker } from '../rental/rentalUi';
import { DEPTS, OWNERSHIP_BASES, deptOfModule } from '../finance/books/deptConfig';
import { Field, FormError, Pill, inputCls, primaryBtn, secondaryBtn } from '../chit/chitUi';
import {
  BANK_CATEGORIES, Book, CASH_CATEGORIES, CategoryDef, CheckStatus, FundTransfer, MODULES, TransferStatus, TreasuryModule,
  categoryOf, isContra, moduleOf, r2, todayISO, transferCap, transferDone, useTreasury,
} from './treasuryStore';

export { Field, FormError, Pill, inputCls, primaryBtn, secondaryBtn };

export const inr = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return `₹${r.toLocaleString('en-IN', Number.isInteger(r) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** Receipts green, payments red, neutral otherwise. Sign shown as text so colour is never the only cue. */
export const Amount: React.FC<{ value?: number; tone?: 'in' | 'out' | 'bank' | 'muted' | 'diff'; bold?: boolean; signed?: boolean }> = ({ value, tone, bold, signed }) => {
  if (value === undefined) return <span className="text-slate-300">—</span>;
  const color =
    tone === 'in' ? 'text-emerald-700' : tone === 'out' ? 'text-rose-600' : tone === 'bank' ? 'text-blue-800'
    : tone === 'muted' ? 'text-slate-400' : tone === 'diff' ? (Math.abs(value) < 0.005 ? 'text-emerald-700' : 'text-rose-600') : 'text-slate-900';
  return <span className={`font-mono tabular-nums whitespace-nowrap ${color} ${bold ? 'font-bold' : ''}`}>{signed && value > 0 ? '+' : ''}{value < 0 ? '−' : ''}{inr(Math.abs(value))}</span>;
};

export const ClassBadge: React.FC<{ cls: TransactionClassification }> = ({ cls }) =>
  cls === 'accounted'
    ? <Pill tone="green">Accounted Official</Pill>
    : <Pill tone="purple">Non-accounted Operational</Pill>;

export const maskAccount = (n: string) => `•••• ${n.slice(-4)}`;

/** Full account numbers are shown only to Administrators. */
export const AccountNumber: React.FC<{ number: string; noToggle?: boolean }> = ({ number, noToggle }) => {
  const { userRole } = useERP();
  const [show, setShow] = useState(false);
  if (userRole !== 'admin' || noToggle) return <span className="font-mono">{maskAccount(number)}</span>;
  return (
    <span className="inline-flex items-center gap-1 font-mono">
      {show ? number : maskAccount(number)}
      <button type="button" onClick={e => { e.stopPropagation(); setShow(!show); }} aria-label={show ? 'Hide account number' : 'Show full account number'} className="p-0.5 rounded text-slate-400 hover:text-slate-700">
        {show ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
      </button>
    </span>
  );
};

const TRANSFER_TONE: Record<TransferStatus, 'green' | 'amber' | 'rose' | 'slate' | 'blue' | 'purple'> = {
  Draft: 'slate', Requested: 'blue', 'Pending Approval': 'amber', Approved: 'blue', 'Partially Approved': 'amber', 'Transfer Initiated': 'purple',
  'Partially Completed': 'amber', Completed: 'green', Rejected: 'rose', Cancelled: 'slate',
};
export const TransferPill: React.FC<{ status: TransferStatus }> = ({ status }) => <Pill tone={TRANSFER_TONE[status]}>{status}</Pill>;

const CHECK_TONE: Record<CheckStatus, 'green' | 'amber' | 'rose' | 'slate'> = { Reconciled: 'green', 'Difference Found': 'rose', 'Pending Verification': 'amber', 'Adjustment Required': 'rose' };
export const CheckPill: React.FC<{ status?: CheckStatus }> = ({ status }) => (status ? <Pill tone={CHECK_TONE[status]}>{status}</Pill> : <Pill tone="slate">Not verified</Pill>);

export const Direction: React.FC<{ d: 'receipt' | 'payment'; book: Book }> = ({ d, book }) => (
  <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${d === 'receipt' ? 'text-emerald-700' : 'text-rose-600'}`}>
    {d === 'receipt' ? <ArrowDownLeft className="w-3 h-3" aria-hidden /> : <ArrowUpRight className="w-3 h-3" aria-hidden />}
    {book === 'cash' ? (d === 'receipt' ? 'Receipt' : 'Payment') : d === 'receipt' ? 'Credit' : 'Debit'}
  </span>
);

export const useToastMsg = () => {
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  React.useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 4500); return () => clearTimeout(t); }, [msg]);
  const node = (
    <div role="status" aria-live="polite" className="fixed bottom-4 right-4 z-[60] max-w-sm">
      {msg && <div className={`rounded-xl border bg-white px-4 py-3 text-xs shadow-lg ${msg.tone === 'warn' ? 'border-amber-300 text-amber-900' : 'border-emerald-200 text-slate-800'}`}>{msg.text}</div>}
    </div>
  );
  return { ok: (text: string) => setMsg({ text, tone: 'ok' }), warn: (text: string) => setMsg({ text, tone: 'warn' }), node };
};

// ---------------------------------------------------------------------------
// Voucher (cash or bank)
// ---------------------------------------------------------------------------

export interface VoucherPreset { book: Book; bankAccountId?: string; categoryId?: string; amount?: number; direction?: 'receipt' | 'payment'; remarks?: string }

export const VoucherModal: React.FC<{ preset: VoucherPreset; onClose: () => void; onDone: (msg: string) => void }> = ({ preset, onClose, onDone }) => {
  const { bankAccounts } = useERP();
  const { postVoucher } = useTreasury();
  const active = bankAccounts.filter(a => a.status === 'active');
  const [book, setBook] = useState<Book>(preset.book);
  const cats = book === 'cash' ? CASH_CATEGORIES : BANK_CATEGORIES;
  const [catId, setCatId] = useState(preset.categoryId || cats[0].id);
  const cat: CategoryDef = cats.find(c => c.id === catId) || cats[0];
  const [direction, setDirection] = useState<'receipt' | 'payment'>(preset.direction || 'receipt');
  const [accountId, setAccountId] = useState(preset.bankAccountId || active[0]?.id || '');
  const [counterId, setCounterId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [party, setParty] = useState('');
  const [purpose, setPurpose] = useState('');
  const [amount, setAmount] = useState(preset.amount ? String(preset.amount) : '');
  const [cls, setCls] = useState<TransactionClassification>('accounted');
  const [module, setModule] = useState<TreasuryModule | ''>('');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState(preset.remarks || '');
  const [file, setFile] = useState<{ name: string; size: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dir = cat.side === 'either' ? direction : cat.side;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = postVoucher({
      book, bankAccountId: book === 'bank' ? accountId : undefined, category: cat, direction: dir, date, party, purpose,
      amount: Number(amount), classification: cls, relatedModule: cat.party === 'module' ? module || undefined : undefined,
      counterAccountId: counterId || undefined, reference, remarks, attachmentName: file?.name,
    });
    if (!res.ok) return setError(res.error);
    onDone(res.value.length > 1 ? `${cat.label} recorded in both books, linked (${res.value.join(' ↔ ')}).` : `${cat.label} recorded as ${res.value[0]}.`);
  };

  const otherAccounts = active.filter(a => a.id !== accountId);
  return (
    <Modal isOpen onClose={onClose} title={book === 'cash' ? 'Direct Cash Voucher' : 'Add Bank Entry'} subtitle={book === 'cash' ? 'Central physical cash register' : 'Central bank ledger'} maxWidth="3xl">
      <form onSubmit={submit} noValidate className="space-y-4 text-xs">
        {!preset.categoryId && (
          <div className="flex rounded-lg border border-slate-200 overflow-hidden w-fit" role="group" aria-label="Book">
            {(['cash', 'bank'] as Book[]).map(b => (
              <button key={b} type="button" aria-pressed={book === b} onClick={() => { setBook(b); setCatId((b === 'cash' ? CASH_CATEGORIES : BANK_CATEGORIES)[0].id); setError(null); }}
                className={`px-4 py-2 font-semibold ${book === b ? (b === 'cash' ? 'bg-emerald-600 text-white' : 'bg-blue-700 text-white') : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
                {b === 'cash' ? 'Cashbook' : 'Bankbook'}
              </button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Transaction category" required className="sm:col-span-2">
            <select value={catId} onChange={e => { setCatId(e.target.value); setError(null); }} className={inputCls}>
              {cats.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Transaction type">
            {cat.side === 'either' ? (
              <select value={direction} onChange={e => setDirection(e.target.value as 'receipt' | 'payment')} className={inputCls}>
                <option value="receipt">{book === 'cash' ? 'Cash Receipt (increase)' : 'Deposit / credit (increase)'}</option>
                <option value="payment">{book === 'cash' ? 'Cash Payment (decrease)' : 'Withdrawal / debit (decrease)'}</option>
              </select>
            ) : (
              <div className={`${inputCls} bg-slate-50`}><Direction d={dir} book={book} /> <span className="text-slate-400">· set by category</span></div>
            )}
          </Field>
          {book === 'bank' && (
            <Field label={cat.label === 'Bank-to-Bank Transfer' ? 'From account' : 'Bank account'} required className="sm:col-span-2">
              <select value={accountId} onChange={e => setAccountId(e.target.value)} className={inputCls}>
                {active.map(a => <option key={a.id} value={a.id}>{a.bankName} · {maskAccount(a.accountNumber)}</option>)}
              </select>
            </Field>
          )}
          {cat.party === 'bank' && (
            <Field label={book === 'cash' ? (dir === 'payment' ? 'Deposited into' : 'Withdrawn from') : 'To account'} required className="sm:col-span-2">
              <select value={counterId} onChange={e => setCounterId(e.target.value)} className={inputCls}>
                <option value="">Select account…</option>
                {(book === 'bank' ? otherAccounts : active).map(a => <option key={a.id} value={a.id}>{a.bankName} · {maskAccount(a.accountNumber)}</option>)}
              </select>
              <p className="mt-1 text-[10px] text-slate-400">Both sides are recorded and linked, and counted once in totals.</p>
            </Field>
          )}
          {cat.party === 'cash' && <p className="sm:col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600"><Link2 className="inline w-3.5 h-3.5 mr-1" aria-hidden />The matching Central Cashbook entry is recorded and linked automatically.</p>}
          <Field label="Transaction date" required><input type="date" value={date} max={todayISO()} onChange={e => setDate(e.target.value)} className={inputCls} /></Field>
          {cat.party === 'module' && (
            <Field label="Related module" required>
              <select value={module} onChange={e => setModule(e.target.value as TreasuryModule)} className={inputCls}>
                <option value="">Select module…</option>
                {MODULES.map(m => <option key={m}>{m}</option>)}
              </select>
            </Field>
          )}
          {cat.party === 'free' && (
            <Field label={dir === 'receipt' ? 'Received from' : 'Paid to'} required>
              <input value={party} onChange={e => setParty(e.target.value)} className={inputCls} placeholder="Person, organization or beneficiary" />
            </Field>
          )}
          <Field label="Source / purpose" required className={cat.party === 'free' || cat.party === 'module' ? '' : 'sm:col-span-2'}>
            <input value={purpose} onChange={e => setPurpose(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Amount (₹)" required><input type="number" min={0.01} step="0.01" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className={`${inputCls} font-mono font-bold`} /></Field>
          <Field label="Classification" required>
            <select value={cls} onChange={e => setCls(e.target.value as TransactionClassification)} className={inputCls}>
              <option value="accounted">Accounted Official</option>
              <option value="non_accounted">Non-accounted Operational</option>
            </select>
          </Field>
          <Field label={book === 'cash' ? 'Reference / voucher no.' : 'Transaction reference'}><input value={reference} onChange={e => setReference(e.target.value)} className={`${inputCls} font-mono`} placeholder={book === 'cash' ? 'e.g. CV-0142' : 'UTR / cheque no.'} /></Field>
          <Field label="Remarks" className="sm:col-span-2"><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} /></Field>
          <Field label="Supporting attachment"><FilePicker value={file} onChange={setFile} /></Field>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          <button type="submit" className={primaryBtn}>Record Entry</button>
        </div>
      </form>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Bank account master
// ---------------------------------------------------------------------------

/** Lets another department's books reuse these dialogs (defaults to Central Treasury). */
export interface BooksApi {
  title: string;
  cashLabel: string;
  accounts: BankAccount[];
  ledgerBalance: (target: string) => number;
  recordCheck: ReturnType<typeof useTreasury>['recordCheck'];
  addAccount?: ReturnType<typeof useTreasury>['addAccount'];
  /** Prefilled account owner (Personal Finance names the person, not the company). */
  defaultOwner?: string;
}

export const AccountModal: React.FC<{ onClose: () => void; onDone: (msg: string) => void; api?: BooksApi }> = ({ onClose, onDone, api }) => {
  const treasury = useTreasury();
  const addAccount = api?.addAccount || treasury.addAccount;
  const [f, setF] = useState({ bankName: '', accountName: '', accountNumber: '', ifsc: '', accountType: 'Current' as BankAccount['accountType'], ownership: api?.defaultOwner ?? 'Company', openingBalance: '0', openingBalanceDate: todayISO(), status: 'active' as BankAccount['status'], remarks: '' });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF(p => ({ ...p, [k]: v }));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addAccount({ ...f, openingBalance: Number(f.openingBalance) });
    if (!res.ok) return setError(res.error);
    onDone(`${res.value.bankName} registered (${res.value.id}).`);
  };
  return (
    <Modal isOpen onClose={onClose} title="Add Bank Account" subtitle="Each account keeps its own ledger. Balances are never imported from the bank." maxWidth="2xl">
      <form onSubmit={submit} noValidate className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Bank name" required><input autoFocus value={f.bankName} onChange={e => set('bankName', e.target.value)} className={inputCls} placeholder="e.g. Axis Bank" /></Field>
          <Field label="Account name" required><input value={f.accountName} onChange={e => set('accountName', e.target.value)} className={inputCls} placeholder="e.g. Treasury Operations A/c" /></Field>
          <Field label="Account number" required><input value={f.accountNumber} inputMode="numeric" onChange={e => set('accountNumber', e.target.value)} className={`${inputCls} font-mono`} /></Field>
          <Field label="IFSC code" required><input value={f.ifsc} onChange={e => set('ifsc', e.target.value.toUpperCase())} className={`${inputCls} font-mono`} placeholder="HDFC0001234" /></Field>
          <Field label="Account type">
            <select value={f.accountType} onChange={e => set('accountType', e.target.value)} className={inputCls}>
              <option>Current</option><option>Savings</option><option>Other</option>
            </select>
          </Field>
          <Field label="Account ownership"><input value={f.ownership} onChange={e => set('ownership', e.target.value)} className={inputCls} /></Field>
          <Field label="Opening balance (₹)" required><input type="number" min={0} step="0.01" value={f.openingBalance} onChange={e => set('openingBalance', e.target.value)} className={`${inputCls} font-mono`} /></Field>
          <Field label="Opening balance date" required><input type="date" max={todayISO()} value={f.openingBalanceDate} onChange={e => set('openingBalanceDate', e.target.value)} className={inputCls} /></Field>
          <Field label="Status">
            <select value={f.status} onChange={e => set('status', e.target.value)} className={inputCls}><option value="active">Active</option><option value="inactive">Inactive</option></select>
          </Field>
          <Field label="Remarks"><input value={f.remarks} onChange={e => set('remarks', e.target.value)} className={inputCls} /></Field>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          <button type="submit" className={primaryBtn}>Add Account</button>
        </div>
      </form>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Actual balance / reconciliation
// ---------------------------------------------------------------------------

export const CheckModal: React.FC<{ kind: 'actual_balance' | 'reconciliation'; target?: string; onClose: () => void; onDone: (msg: string, warn: boolean) => void; api?: BooksApi }> = ({ kind, target: preset, onClose, onDone, api }) => {
  const { bankAccounts: centralAccounts, userName } = useERP();
  const treasury = useTreasury();
  const bankAccounts = api?.accounts || centralAccounts;
  const ledgerBalance = api?.ledgerBalance || treasury.ledgerBalance;
  const recordCheck = api?.recordCheck || treasury.recordCheck;
  const [target, setTarget] = useState(preset || bankAccounts[0]?.id || 'cash');
  const [actual, setActual] = useState('');
  const [date, setDate] = useState(todayISO());
  const [source, setSource] = useState(target === 'cash' ? 'Physical cash count' : 'Bank statement');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [status, setStatus] = useState<CheckStatus | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ diff: number; status: CheckStatus } | null>(null);
  const ledger = ledgerBalance(target);
  const diff = actual === '' ? undefined : r2(Number(actual) - ledger);
  const cash = target === 'cash';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (actual === '') return setError('Enter the actual balance.');
    const res = recordCheck({ kind, target, actual: Number(actual), date, source, reference, remarks, status: status || undefined });
    if (!res.ok) return setError(res.error);
    setDone({ diff: res.value.difference, status: res.value.status });
  };

  return (
    <Modal isOpen onClose={onClose} title={kind === 'reconciliation' ? (cash ? 'Cash Reconciliation' : 'Bank Reconciliation') : cash ? 'Count Physical Cash' : 'Update Actual Balance'}
      subtitle="Entered manually. The ledger balance is calculated from entries and is never overwritten." maxWidth="2xl">
      {done ? (
        <div className="space-y-4 text-xs">
          <div role="status" className={`flex items-start gap-2 rounded-lg border px-3 py-3 ${done.status === 'Reconciled' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-px" aria-hidden />
            <span><strong>{done.status}.</strong> {done.status === 'Reconciled' ? 'Ledger and actual balance match.' : `Difference of ${inr(Math.abs(done.diff))} (${done.diff > 0 ? 'actual is higher' : 'actual is lower'}). Investigate before recording any adjustment — nothing was changed automatically.`}</span>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={primaryBtn} onClick={() => onDone(done.status === 'Reconciled' ? 'Balance verified — reconciled.' : `Difference of ${inr(Math.abs(done.diff))} recorded for review.`, done.status !== 'Reconciled')}>Done</button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={cash ? 'Book' : 'Bank account'} required>
              <select value={target} onChange={e => { setTarget(e.target.value); setSource(e.target.value === 'cash' ? 'Physical cash count' : 'Bank statement'); }} className={inputCls} disabled={Boolean(preset)}>
                <option value="cash">{api?.cashLabel || 'Central Cash'} (physical)</option>
                {bankAccounts.map(a => <option key={a.id} value={a.id}>{a.bankName} · {maskAccount(a.accountNumber)}</option>)}
              </select>
            </Field>
            <Field label="Balance date" required><input type="date" max={todayISO()} value={date} onChange={e => setDate(e.target.value)} className={inputCls} /></Field>
            <Field label={cash ? 'Actual physical cash count (₹)' : 'Actual bank balance (₹)'} required>
              <input type="number" min={0} step="0.01" inputMode="decimal" value={actual} onChange={e => { setActual(e.target.value); setError(null); }} className={`${inputCls} font-mono font-bold`} />
            </Field>
            <Field label="Balance source">
              <select value={source} onChange={e => setSource(e.target.value)} className={inputCls}>
                {(cash ? ['Physical cash count', 'Vault register'] : ['Bank statement', 'Passbook', 'Net banking', 'Bank confirmation letter']).map(s => <option key={s}>{s}</option>)}
              </select>
            </Field>
            <Field label={cash ? 'Count sheet reference' : 'Statement / passbook reference'}><input value={reference} onChange={e => setReference(e.target.value)} className={`${inputCls} font-mono`} /></Field>
            {kind === 'reconciliation' && (
              <Field label="Reconciliation status">
                <select value={status} onChange={e => setStatus(e.target.value as CheckStatus)} className={inputCls}>
                  <option value="">Automatic (Reconciled if no difference)</option>
                  <option>Difference Found</option><option>Pending Verification</option><option>Adjustment Required</option>
                </select>
              </Field>
            )}
            <Field label="Remarks" className="sm:col-span-2"><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} /></Field>
          </div>
          <dl className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3" aria-live="polite">
            <div><dt className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Ledger balance</dt><dd className="mt-0.5 text-sm"><Amount value={ledger} bold /></dd></div>
            <div><dt className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Actual</dt><dd className="mt-0.5 text-sm">{actual === '' ? <span className="text-slate-300">—</span> : <Amount value={Number(actual)} bold tone="bank" />}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Difference</dt><dd className="mt-0.5 text-sm">{diff === undefined ? <span className="text-slate-300">—</span> : <><Amount value={diff} tone="diff" bold signed /> <span className="text-[10px] text-slate-500">{Math.abs(diff) < 0.005 ? 'Matches' : 'Mismatch'}</span></>}</dd></div>
          </dl>
          <p className="text-[11px] text-slate-500">Recorded by {userName}. Differences are flagged for review; no adjustment entry is created automatically.</p>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
            <button type="submit" className={primaryBtn}>{kind === 'reconciliation' ? 'Record Reconciliation' : 'Save Actual Balance'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Entry details (read; descriptive edit for Treasury entries)
// ---------------------------------------------------------------------------

export const EntryDrawer: React.FC<{ entry: CashBookEntry | BankBookEntry; running?: number; onClose: () => void; onDone: (m: string) => void }> = ({ entry, running, onClose, onDone }) => {
  const { updateTreasuryEntry, cashBook, bankBook } = useERP();
  const { entryReconciled } = useTreasury();
  const book: Book = 'bankAccountId' in entry ? 'bank' : 'cash';
  const editable = entry.sourceModule === 'Central Treasury';
  const [editing, setEditing] = useState(false);
  const [party, setParty] = useState(entry.partyName);
  const [purpose, setPurpose] = useState(entry.purpose || '');
  const [reference, setReference] = useState(entry.reference || '');
  const [remarks, setRemarks] = useState(entry.remarks || '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const linked = entry.transferId ? [...cashBook, ...bankBook].filter(e => e.transferId === entry.transferId && e.id !== entry.id) : [];

  const rows: [string, React.ReactNode][] = [
    ['Entry ID', <span key="i" className="font-mono">{entry.id}</span>],
    ['Date', formatDate(entry.date)],
    ['Type', <Direction key="d" d={entry.direction} book={book} />],
    ['Amount', <Amount key="a" value={entry.amount} tone={entry.direction === 'receipt' ? 'in' : 'out'} bold />],
    ...(running !== undefined ? [['Running balance', <Amount key="r" value={running} bold />] as [string, React.ReactNode]] : []),
    ['Category', categoryOf(entry)],
    ['Party / source', entry.partyName],
    ['Purpose', entry.purpose || entry.remarks || '—'],
    ['Module attribution', moduleOf(entry) || '—'],
    ['Classification', <ClassBadge key="c" cls={entry.classification} />],
    ...(book === 'bank' ? [['Account', (entry as BankBookEntry).bankName] as [string, React.ReactNode], ['Reconciliation', entryReconciled(entry) ? <Pill key="rc" tone="green">Reconciled</Pill> : <Pill key="rc" tone="slate">Unreconciled</Pill>] as [string, React.ReactNode]] : []),
    ['Reference', entry.reference || entry.sourceRecordId],
    ['Attachment', entry.attachmentName || '—'],
    ['Entered by', `${entry.enteredBy} · ${new Date(entry.timestamp).toLocaleString('en-IN')}`],
    ['Source', entry.sourceModule],
  ];

  return (
    <DetailDrawer isOpen onClose={onClose} title={`${book === 'cash' ? 'Cash' : 'Bank'} entry ${entry.id}`} subtitle={categoryOf(entry)} badge={<ClassBadge cls={entry.classification} />} size="md"
      actions={editable && !editing ? <button type="button" className={secondaryBtn} onClick={() => setEditing(true)}>Edit details</button> : undefined}>
      <div className="space-y-4 text-xs">
        {!editing ? (
          <dl className="divide-y divide-slate-100">
            {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold text-slate-900">{v}</dd></div>)}
          </dl>
        ) : (
          <form className="space-y-3" onSubmit={e => {
            e.preventDefault();
            if (!reason.trim()) return setError('Give a reason for the change.');
            const okd = updateTreasuryEntry(book, entry.id, { partyName: party.trim() || entry.partyName, purpose: purpose.trim(), reference: reference.trim(), remarks: remarks.trim() }, reason);
            if (!okd) return setError('This entry cannot be edited.');
            onDone('Entry details updated; the change is in the audit trail.');
          }}>
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">Amount, date, account and classification cannot be edited. Record an adjustment instead.</p>
            <Field label="Party / source"><input value={party} onChange={e => setParty(e.target.value)} className={inputCls} /></Field>
            <Field label="Purpose"><input value={purpose} onChange={e => setPurpose(e.target.value)} className={inputCls} /></Field>
            <Field label="Reference"><input value={reference} onChange={e => setReference(e.target.value)} className={`${inputCls} font-mono`} /></Field>
            <Field label="Remarks"><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} /></Field>
            <Field label="Reason for change" required><input value={reason} onChange={e => setReason(e.target.value)} className={inputCls} /></Field>
            <FormError message={error} />
            <div className="flex justify-end gap-2"><button type="button" className={secondaryBtn} onClick={() => setEditing(false)}>Cancel</button><button type="submit" className={primaryBtn}>Save</button></div>
          </form>
        )}
        {!editable && <p className="text-[11px] text-slate-400">Posted by the {entry.sourceModule} module. Corrections are made in that module.</p>}
        {linked.length > 0 && (
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="font-semibold text-slate-700 flex items-center gap-1"><Link2 className="w-3.5 h-3.5" aria-hidden />Linked entries · {entry.transferId}</p>
            <ul className="mt-1 space-y-1">{linked.map(l => <li key={l.id} className="flex justify-between"><span className="font-mono">{l.id}</span><span>{'bankAccountId' in l ? (l as BankBookEntry).bankName : 'Central Cash'}</span><Amount value={l.amount} tone={l.direction === 'receipt' ? 'in' : 'out'} /></li>)}</ul>
            {isContra(entry) && <p className="mt-1 text-[10px] text-slate-400">Internal movement: counted once, not as a receipt or payment.</p>}
          </div>
        )}
      </div>
    </DetailDrawer>
  );
};

// ---------------------------------------------------------------------------
// Fund transfers
// ---------------------------------------------------------------------------

export const TransferModal: React.FC<{ direction?: 'incoming' | 'outgoing'; onClose: () => void; onDone: (m: string, id: string) => void }> = ({ direction: preset, onClose, onDone }) => {
  const { bankAccounts, financeAccounts, personalAccounts, chitAccounts, rentalAccounts } = useERP();
  const { createTransfer } = useTreasury();
  const [moduleTarget, setModuleTarget] = useState('cash');
  const [owner, setOwner] = useState(DEPTS.personal.defaultOwner || '');
  const [basis, setBasis] = useState('');
  const [direction, setDirection] = useState<'incoming' | 'outgoing'>(preset || 'incoming');
  const [module, setModule] = useState<TreasuryModule>('Finance');
  const [moduleBook, setModuleBook] = useState<'Cashbook' | 'Bankbook'>('Bankbook');
  const [method, setMethod] = useState<'cash' | 'bank'>('bank');
  const [target, setTarget] = useState(bankAccounts.find(a => a.status === 'active')?.id || '');
  const [cls, setCls] = useState<TransactionClassification>('accounted');
  const [requested, setRequested] = useState('');
  const [date, setDate] = useState(todayISO());
  const [purpose, setPurpose] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState<string | null>(null);
  const incoming = direction === 'incoming';
  const dept = deptOfModule(module);
  const deptAccounts = dept ? { finance: financeAccounts, personal: personalAccounts, chit: chitAccounts, rental: rentalAccounts }[dept] : [];

  const save = (submit: boolean) => {
    const books = Boolean(dept);
    const res = createTransfer({
      direction, module, moduleBook: books ? (moduleTarget === 'cash' ? 'Cashbook' : 'Bankbook') : moduleBook, moduleTarget: books ? moduleTarget : undefined,
      origin: 'central', method, centralTarget: method === 'cash' ? 'cash' : target, classification: cls, requested: Number(requested), date, purpose, remarks,
      ...(dept === 'personal' ? { fundOwner: owner.trim(), ownershipBasis: basis } : {}),
    }, submit);
    if (!res.ok) return setError(res.error);
    onDone(`${res.value.id} ${submit ? (incoming ? 'requested' : 'sent for approval') : 'saved as draft'}. No balance has changed.`, res.value.id);
  };

  const central = (
    <Field label={incoming ? 'Destination central book' : 'Source central book'} required>
      <select value={method === 'cash' ? 'cash' : target} onChange={e => { if (e.target.value === 'cash') setMethod('cash'); else { setMethod('bank'); setTarget(e.target.value); } }} className={inputCls}>
        <option value="cash">Central Cashbook</option>
        {bankAccounts.filter(a => a.status === 'active').map(a => <option key={a.id} value={a.id}>Bankbook · {a.bankName} {maskAccount(a.accountNumber)}</option>)}
      </select>
    </Field>
  );
  const moduleSide = (
    <>
      <Field label={incoming ? 'Source module' : 'Destination module'} required>
        <select value={module} onChange={e => { setModule(e.target.value as TreasuryModule); setModuleTarget('cash'); }} className={inputCls}>{MODULES.map(m => <option key={m}>{m}</option>)}</select>
      </Field>
      {dept ? (
        <Field label={incoming ? `Source ${module} book` : `Destination ${module} book`} required>
          <select value={moduleTarget} onChange={e => setModuleTarget(e.target.value)} className={inputCls}>
            <option value="cash">{DEPTS[dept].cashLabel}</option>
            {deptAccounts.filter(a => a.status === 'active').map(a => <option key={a.id} value={a.id}>{DEPTS[dept].bankLabel} · {a.bankName} {maskAccount(a.accountNumber)}</option>)}
          </select>
        </Field>
      ) : (
        <Field label={incoming ? 'Source module book' : 'Destination module account'}>
          <select value={moduleBook} onChange={e => setModuleBook(e.target.value as 'Cashbook' | 'Bankbook')} className={inputCls}><option>Cashbook</option><option>Bankbook</option></select>
        </Field>
      )}
      {dept === 'personal' && <>
        <Field label="Fund owner" required><input value={owner} onChange={e => setOwner(e.target.value)} className={inputCls} /></Field>
        <Field label="Ownership basis" required>
          <select value={basis} onChange={e => setBasis(e.target.value)} className={inputCls}>
            <option value="">Select why the money moves…</option>
            {OWNERSHIP_BASES[incoming ? 'push' : 'pull'].map(b => <option key={b}>{b}</option>)}
          </select>
        </Field>
      </>}
    </>
  );

  return (
    <Modal isOpen onClose={onClose} title="New Fund Transfer" subtitle="Requesting or approving moves no money. Balances change only when the actual transfer is recorded." maxWidth="3xl">
      <form onSubmit={e => { e.preventDefault(); save(true); }} noValidate className="space-y-4 text-xs">
        <div className="flex rounded-lg border border-slate-200 overflow-hidden w-fit" role="group" aria-label="Direction">
          {([['incoming', 'Incoming · Module → Central'], ['outgoing', 'Outgoing · Central → Module']] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={direction === k} onClick={() => setDirection(k)} className={`px-4 py-2 font-semibold ${direction === k ? 'bg-emerald-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{l}</button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {incoming ? <>{moduleSide}{central}</> : <>{central}{moduleSide}</>}
          <Field label="Transfer method">
            <div className={`${inputCls} bg-slate-50`}>{method === 'cash' ? 'Cash' : 'Bank'} <span className="text-slate-400">· follows the central book</span></div>
          </Field>
          <Field label="Requested amount (₹)" required><input type="number" min={0.01} step="0.01" value={requested} onChange={e => setRequested(e.target.value)} className={`${inputCls} font-mono font-bold`} /></Field>
          <Field label="Transfer date" required><input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputCls} /></Field>
          <Field label="Classification">
            <select value={cls} onChange={e => setCls(e.target.value as TransactionClassification)} className={inputCls}><option value="accounted">Accounted Official</option><option value="non_accounted">Non-accounted Operational</option></select>
          </Field>
          <Field label="Purpose" required className="lg:col-span-2"><input value={purpose} onChange={e => setPurpose(e.target.value)} className={inputCls} placeholder={incoming ? 'e.g. Surplus collections swept to treasury' : 'e.g. Loan disbursement funding'} /></Field>
          <Field label="Remarks" className="sm:col-span-2 lg:col-span-3"><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} /></Field>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          <button type="button" className={secondaryBtn} onClick={() => save(false)}>Save as Draft</button>
          <button type="submit" className={primaryBtn}>{incoming ? 'Submit Request' : 'Submit for Approval'}</button>
        </div>
      </form>
    </Modal>
  );
};

/** Transfer details with the next workflow step. Each step is explicit: approval never implies money moved. */
export const TransferDrawer: React.FC<{ id: string; onClose: () => void; onDone: (m: string) => void }> = ({ id, onClose, onDone }) => {
  const { bankAccounts, userRole, financeAccounts, personalAccounts, chitAccounts, rentalAccounts } = useERP();
  const { transfers, submitTransfer, approveTransfer, initiateTransfer, settleTransfer, rejectTransfer, cancelTransfer } = useTreasury();
  const t = transfers.find(x => x.id === id);
  const [mode, setMode] = useState<null | 'approve' | 'settle' | 'reject' | 'cancel'>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!t) return null;
  const dept = deptOfModule(t.module);
  const deptName = (id: string) => (dept ? { finance: financeAccounts, personal: personalAccounts, chit: chitAccounts, rental: rentalAccounts }[dept] : []).find(a => a.id === id)?.bankName || id;
  const cap = transferCap(t);
  const done = transferDone(t);
  const remaining = r2(cap - done);
  const central = t.centralTarget === 'cash' ? 'Central Cashbook' : `Bankbook · ${bankAccounts.find(a => a.id === t.centralTarget)?.bankName || t.centralTarget}`;
  const isAdmin = userRole === 'admin';
  const canSettle = (t.direction === 'incoming' ? ['Requested', 'Partially Completed'] : ['Approved', 'Partially Approved', 'Transfer Initiated', 'Partially Completed']).includes(t.status);
  const run = (res: { ok: boolean; error?: string }, msg: string) => { if (!res.ok) return setError((res as { error: string }).error); setMode(null); setError(null); setAmount(''); setReference(''); setNote(''); onDone(msg); };

  const facts: [string, React.ReactNode][] = [
    ['Direction', t.direction === 'incoming' ? `${t.module} → Central Treasury` : `Central Treasury → ${t.module}`],
    [t.direction === 'incoming' ? 'Source' : 'Destination', `${t.module} · ${t.moduleBook}`],
    [t.direction === 'incoming' ? 'Destination' : 'Source', central],
    ['Method', t.method === 'cash' ? 'Cash' : 'Bank'],
    ['Classification', <ClassBadge key="c" cls={t.classification} />],
    ['Requested', <Amount key="r" value={t.requested} bold />],
    ...(t.direction === 'outgoing' ? [['Approved', t.approved === undefined ? '—' : <Amount key="a" value={t.approved} bold />] as [string, React.ReactNode]] : []),
    ['Actually transferred', <Amount key="d" value={done} bold tone={done ? (t.direction === 'incoming' ? 'in' : 'out') : 'muted'} />],
    ['Remaining', <Amount key="m" value={remaining} />],
    ['Transfer date', formatDate(t.date)],
    ['Purpose', t.purpose],
    ...(t.fundOwner ? [['Fund owner', t.fundOwner] as [string, React.ReactNode], ['Ownership basis', t.ownershipBasis || '—'] as [string, React.ReactNode]] : []),
    ['Module-side entry', dept && t.moduleTarget
      ? <span key="ms">{t.moduleTarget === 'cash' ? DEPTS[dept].cashLabel : `${DEPTS[dept].bankLabel} · ${deptName(t.moduleTarget)}`}{t.settlements.some(s => s.moduleEntryId) ? <span className="block font-mono text-[10px] text-slate-500">{t.settlements.map(s => s.moduleEntryId).filter(Boolean).join(', ')}</span> : null}</span>
      : <span key="ms" className="text-slate-500">Recorded in the {t.module} {t.moduleBook} in Phase 2 under {t.id}</span>],
    ...(t.origin === 'module' ? [['Raised by', <span key="o">{t.module} department</span>] as [string, React.ReactNode]] : []),
  ];

  return (
    <DetailDrawer isOpen onClose={onClose} title={t.id} subtitle={t.purpose} badge={<TransferPill status={t.status} />} size="lg">
      <div className="space-y-5 text-xs">
        <dl className="divide-y divide-slate-100">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold text-slate-900">{v}</dd></div>)}</dl>

        {!mode && (
          <div className="flex flex-wrap gap-2">
            {t.status === 'Draft' && <button type="button" className={primaryBtn} onClick={() => run(submitTransfer(t.id), `${t.id} submitted.`)}>Submit</button>}
            {t.status === 'Pending Approval' && isAdmin && <button type="button" className={primaryBtn} onClick={() => { setAmount(String(t.requested)); setMode('approve'); }}>Approve</button>}
            {['Approved', 'Partially Approved'].includes(t.status) && <button type="button" className={secondaryBtn} onClick={() => run(initiateTransfer(t.id), `${t.id} marked as initiated. No balance changed.`)}>Mark Transfer Initiated</button>}
            {canSettle && <button type="button" className={primaryBtn} onClick={() => { setAmount(String(remaining)); setMode('settle'); }}>{t.direction === 'incoming' ? 'Record Receipt' : 'Record Transfer'}</button>}
            {['Requested', 'Pending Approval'].includes(t.status) && isAdmin && <button type="button" className={secondaryBtn} onClick={() => setMode('reject')}>Reject</button>}
            {!['Completed', 'Rejected', 'Cancelled', 'Partially Completed'].includes(t.status) && <button type="button" className={secondaryBtn} onClick={() => setMode('cancel')}>Cancel</button>}
            {t.status === 'Pending Approval' && !isAdmin && <p className="text-slate-500">Awaiting Administrator approval.</p>}
          </div>
        )}

        {mode && (
          <form className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3" noValidate onSubmit={e => {
            e.preventDefault();
            if (mode === 'approve') run(approveTransfer(t.id, Number(amount), note), `${t.id} approved. Money moves only when the transfer is recorded.`);
            if (mode === 'settle') run(settleTransfer(t.id, { amount: Number(amount), date, reference, remarks: note }), `${t.direction === 'incoming' ? 'Receipt' : 'Transfer'} recorded on ${t.id} and posted to ${central}.`);
            if (mode === 'reject') run(rejectTransfer(t.id, note), `${t.id} rejected.`);
            if (mode === 'cancel') run(cancelTransfer(t.id, note), `${t.id} cancelled.`);
          }}>
            <p className="font-bold text-slate-800">{mode === 'approve' ? 'Approve transfer' : mode === 'settle' ? (t.direction === 'incoming' ? 'Record actual amount received' : 'Record actual amount transferred') : mode === 'reject' ? 'Reject transfer' : 'Cancel transfer'}</p>
            {(mode === 'approve' || mode === 'settle') && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label={mode === 'approve' ? 'Approved amount (₹)' : 'Actual amount (₹)'} required>
                  <input type="number" min={0.01} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className={`${inputCls} font-mono font-bold`} />
                </Field>
                {mode === 'settle' && <Field label="Date" required><input type="date" max={todayISO()} value={date} onChange={e => setDate(e.target.value)} className={inputCls} /></Field>}
                {mode === 'settle' && <Field label="Transaction reference" required><input value={reference} onChange={e => setReference(e.target.value)} className={`${inputCls} font-mono`} /></Field>}
              </div>
            )}
            <Field label={mode === 'reject' || mode === 'cancel' ? 'Reason' : 'Note'} required={mode === 'reject' || mode === 'cancel'}><input value={note} onChange={e => setNote(e.target.value)} className={inputCls} /></Field>
            {mode === 'settle' && <p className="text-[11px] text-slate-500">Posts one {t.direction === 'incoming' ? 'receipt to' : 'payment from'} {central} referencing {t.id}. Partial amounts are allowed up to {inr(remaining)}.</p>}
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <button type="button" className={secondaryBtn} onClick={() => { setMode(null); setError(null); }}>Back</button>
              <button type="submit" className={mode === 'reject' || mode === 'cancel' ? 'inline-flex items-center px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold' : primaryBtn}>Confirm</button>
            </div>
          </form>
        )}

        {t.settlements.length > 0 && (
          <section>
            <h4 className="font-bold text-slate-800 mb-1">Recorded transfers</h4>
            <table className="w-full"><tbody className="divide-y divide-slate-100">
              {t.settlements.map(s => <tr key={s.id}><td className="py-1.5">{formatDate(s.date)}</td><td className="font-mono">{s.reference}</td><td className="font-mono text-slate-500">{s.entryId}</td><td className="text-right"><Amount value={s.amount} tone={t.direction === 'incoming' ? 'in' : 'out'} bold /></td></tr>)}
            </tbody></table>
          </section>
        )}
        <section>
          <h4 className="font-bold text-slate-800 mb-1">History</h4>
          <ol className="space-y-1.5 border-l-2 border-slate-200 pl-3">
            {t.history.map((h, i) => <li key={i}><p className="font-semibold text-slate-800">{h.action}{h.amount !== undefined ? ` · ${inr(h.amount)}` : ''}</p><p className="text-[10px] text-slate-500">{h.by} · {new Date(h.at).toLocaleString('en-IN')}{h.note ? ` · ${h.note}` : ''}</p></li>)}
          </ol>
        </section>
      </div>
    </DetailDrawer>
  );
};

export type { FundTransfer };

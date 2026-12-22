import React, { useMemo, useState } from 'react';
import { EyeOff, ShieldCheck } from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { Modal } from '../../components/common/Modal';
import { CashBankSelector } from '../../components/common/CashBankSelector';
import { ActionResult, InvestmentClassification, InvestmentRecord, InvestmentStatus, InvestmentTxn, PaymentMode } from '../../types';
import { Field, FormError, Pill, inputCls, primaryBtn, secondaryBtn } from '../chit/chitUi';
import { FilePicker } from '../rental/rentalUi';
import { CategoryDef, Details, FieldDef, categoryOf, flowOf, num, r2, txnTypeOf } from './investCategories';
import { ScheduleState, STATE_TONE, positionOf, remainingOf, todayISO } from './investCalc';

export { Field, FormError, Pill, inputCls, primaryBtn, secondaryBtn };

export const inr = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return `₹${r.toLocaleString('en-IN', Number.isInteger(r) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** Actual amounts are solid; expected amounts are italic with a dotted underline and labelled. */
export const Amount: React.FC<{ value?: number; expected?: boolean; tone?: 'in' | 'out' | 'muted'; bold?: boolean }> = ({ value, expected, tone, bold }) => {
  if (value === undefined) return <span className="text-slate-300">—</span>;
  const color = tone === 'in' ? 'text-emerald-700' : tone === 'out' ? 'text-rose-600' : tone === 'muted' ? 'text-slate-400' : 'text-slate-800';
  return (
    <span className={`font-mono tabular-nums whitespace-nowrap ${color} ${bold ? 'font-bold' : ''} ${expected ? 'italic underline decoration-dotted decoration-slate-400 underline-offset-2' : ''}`}>
      {expected && <span className="sr-only">Expected </span>}
      {inr(value)}
    </span>
  );
};

export const ClassBadge: React.FC<{ cls?: InvestmentClassification }> = ({ cls = 'accounted' }) =>
  cls === 'accounted' ? (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-emerald-200 bg-emerald-50 text-emerald-800 whitespace-nowrap">
      <ShieldCheck className="w-3 h-3" aria-hidden />Accounted
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-dashed border-slate-400 bg-slate-50 text-slate-700 whitespace-nowrap">
      <EyeOff className="w-3 h-3" aria-hidden />Tracking only
    </span>
  );

export const STATUS_LABEL: Record<InvestmentStatus, string> = {
  draft: 'Draft', active: 'Active', upcoming: 'Upcoming', partially_realized: 'Partially Realized', matured: 'Matured', closed: 'Closed', cancelled: 'Cancelled',
};
const STATUS_TONE: Record<InvestmentStatus, 'green' | 'amber' | 'slate' | 'blue' | 'purple' | 'rose'> = {
  draft: 'slate', active: 'green', upcoming: 'blue', partially_realized: 'amber', matured: 'purple', closed: 'slate', cancelled: 'rose',
};
export const InvStatusPill: React.FC<{ status: InvestmentStatus }> = ({ status }) => <Pill tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Pill>;
export const StatePill: React.FC<{ state: ScheduleState }> = ({ state }) => <Pill tone={STATE_TONE[state]}>{state}</Pill>;

export const CategoryBadge: React.FC<{ cat: CategoryDef }> = ({ cat }) => (
  <span className="inline-flex items-center gap-1.5 text-xs text-slate-700 whitespace-nowrap">
    <cat.icon className="w-3.5 h-3.5 text-slate-500" aria-hidden />{cat.label}
  </span>
);

// ---------------------------------------------------------------------------
// Dynamic fields
// ---------------------------------------------------------------------------

export type FormValues = Record<string, string>;

/** Value shown for a field: typed value, else a suggestion, else a computed value. */
export const shownValue = (f: FieldDef, values: FormValues, resolved: Details) => {
  if (f.compute) return resolved[f.key] === undefined ? '' : String(resolved[f.key]);
  if (values[f.key] !== undefined) return values[f.key];
  const s = f.suggest?.(resolved);
  return s === undefined ? (f.default !== undefined ? String(f.default) : '') : String(s);
};

/** Typed values + defaults + suggestions, converted to numbers where the field is numeric, then computed fields. */
export const resolveValues = (fields: FieldDef[], values: FormValues): Details => {
  const out: Details = {};
  const conv = (f: FieldDef, v: string) => (f.type === 'number' || f.type === 'percent' ? (v.trim() === '' ? undefined : Number(v)) : v.trim() === '' ? undefined : v);
  fields.forEach(f => {
    if (f.compute) return;
    const raw = values[f.key] !== undefined ? values[f.key] : f.default !== undefined ? String(f.default) : undefined;
    if (raw !== undefined) { const v = conv(f, raw); if (v !== undefined) out[f.key] = v; }
  });
  fields.forEach(f => {
    if (f.compute || values[f.key] !== undefined || !f.suggest) return;
    const s = f.suggest(out);
    if (s !== undefined) out[f.key] = s;
  });
  fields.forEach(f => {
    if (!f.compute) return;
    const v = f.compute(out);
    if (v !== undefined && v !== '') out[f.key] = v;
  });
  fields.forEach(f => { if (f.showIf && !f.showIf(out)) delete out[f.key]; });
  return out;
};

export const validateFields = (fields: FieldDef[], resolved: Details): Record<string, string> => {
  const errs: Record<string, string> = {};
  fields.forEach(f => {
    if (f.compute || (f.showIf && !f.showIf(resolved))) return;
    const v = resolved[f.key];
    if (f.required && (v === undefined || v === '')) errs[f.key] = `${f.label} is required.`;
    else if ((f.type === 'number' || f.type === 'percent') && v !== undefined && (!Number.isFinite(Number(v)) || Number(v) < 0) && f.key !== 'units') errs[f.key] = 'Enter a valid number (0 or more).';
    else if (f.type === 'percent' && Number(v) > 100) errs[f.key] = 'Must be 100% or less.';
  });
  return errs;
};

export const FieldGrid: React.FC<{
  fields: FieldDef[];
  values: FormValues;
  onChange: (key: string, value: string) => void;
  errors?: Record<string, string>;
  idPrefix?: string;
}> = ({ fields, values, onChange, errors = {}, idPrefix = 'f' }) => {
  const resolved = resolveValues(fields, values);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {fields.filter(f => !f.showIf || f.showIf(resolved)).map(f => {
        const id = `${idPrefix}-${f.key}`;
        const err = errors[f.key];
        const v = shownValue(f, values, resolved);
        const cls = `${inputCls} ${f.compute ? 'bg-slate-50 text-slate-700 font-mono' : ''} ${f.type === 'number' || f.type === 'percent' ? 'font-mono' : ''} ${err ? 'border-rose-400' : ''}`;
        const common = {
          id, 'aria-invalid': Boolean(err), 'aria-describedby': err ? `${id}-err` : undefined,
          value: v, readOnly: Boolean(f.compute), className: cls,
        };
        return (
          <div key={f.key} className={f.type === 'textarea' ? 'sm:col-span-2 lg:col-span-3' : ''}>
            <label htmlFor={id} className="block text-slate-700 font-semibold mb-1 text-xs">
              {f.label} {f.required && !f.compute && <span className="text-rose-500">*</span>}
              {f.compute && <span className="ml-1 text-[10px] font-medium text-slate-400">auto</span>}
            </label>
            {f.type === 'select' ? (
              <select {...common} onChange={e => onChange(f.key, e.target.value)}>
                {!f.default && <option value="">Select…</option>}
                {f.options!.map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea {...common} rows={2} onChange={e => onChange(f.key, e.target.value)} placeholder={f.placeholder} />
            ) : (
              <input
                {...common}
                type={f.type === 'date' ? 'date' : f.type === 'number' || f.type === 'percent' ? 'number' : 'text'}
                step={f.type === 'number' || f.type === 'percent' ? 'any' : undefined}
                min={f.type === 'number' || f.type === 'percent' ? (f.key === 'units' ? undefined : 0) : undefined}
                inputMode={f.type === 'number' || f.type === 'percent' ? 'decimal' : undefined}
                placeholder={f.placeholder}
                onChange={e => onChange(f.key, e.target.value)}
              />
            )}
            {err ? <p id={`${id}-err`} role="alert" className="mt-1 text-[10px] text-rose-600">{err}</p> : f.hint && <p className="mt-1 text-[10px] text-slate-400">{f.hint}</p>}
          </div>
        );
      })}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Entry modal: record an actual, record an expectation, settle an expectation, update valuation
// ---------------------------------------------------------------------------

export type EntryPreset = { against?: InvestmentTxn; type?: string; valuation?: boolean };

export const EntryModal: React.FC<{ inv: InvestmentRecord; preset?: EntryPreset; onClose: () => void; onDone: (message: string) => void }> = ({ inv, preset = {}, onClose, onDone }) => {
  const { investmentTxns, recordInvestmentEntries, uploadDocument, bankAccounts } = useERP();
  const cat = categoryOf(inv);
  const against = preset.against;
  const pos = useMemo(() => positionOf(inv, investmentTxns), [inv, investmentTxns]);
  const cls = inv.classification || 'accounted';

  const choices = cat.txnTypes.filter(t => (preset.valuation ? t.kind === 'valuation' : t.kind !== 'valuation'));
  const [type, setType] = useState(against?.type || preset.type || choices[0].code);
  const def = txnTypeOf(cat, type);
  const flow = flowOf(def.kind);
  const [timing, setTiming] = useState<'actual' | 'expected'>('actual');
  const expected = !against && timing === 'expected' && Boolean(def.expectable);
  const cash = !expected && flow !== 'non_cash';

  const remaining = against ? remainingOf(investmentTxns, against) : undefined;
  const [amount, setAmount] = useState(against && against.flow !== 'non_cash' ? String(remaining) : '');
  const [amountTouched, setAmountTouched] = useState(Boolean(against));
  const [date, setDate] = useState(todayISO());
  const [installmentNo, setInstallmentNo] = useState(against?.installmentNo ? String(against.installmentNo) : '');
  const [label, setLabel] = useState('');
  const [values, setValues] = useState<FormValues>(() =>
    Object.fromEntries(Object.entries(against?.details || {}).map(([k, v]) => [k, String(v)]))
  );
  const [mode, setMode] = useState<PaymentMode>('bank');
  const [bankId, setBankId] = useState(bankAccounts[0]?.id || '');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [prizeDate, setPrizeDate] = useState('');
  const [file, setFile] = useState<{ name: string; size: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const fields = def.fields || [];
  const resolved = resolveValues(fields, values);
  const units = num(resolved, 'units');
  const price = num(resolved, 'price');
  // Unit trades and unit valuations: amount follows units × price until the operator types an amount.
  const derived = def.kind === 'valuation' && cat.units ? r2((pos.units || 0) * price) : def.units && def.units !== 'delta' && units > 0 && price > 0 ? r2(units * price) : undefined;
  const amountValue = def.kind === 'valuation' && cat.units ? String(derived ?? '') : amountTouched || derived === undefined ? amount : String(derived);
  const needsAmount = flow !== 'non_cash' || def.kind === 'valuation';
  const isChit = cat.id === 'external_chit';
  const installments = num(inv.details || {}, 'installments');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateFields(fields, resolved);
    const amt = Number(amountValue);
    if (needsAmount && !(amt > 0)) errs.amount = 'Enter an amount greater than zero.';
    if (!date) errs.date = 'Select a date.';
    if (def.custom && !label.trim()) errs.label = 'Name this transaction.';
    if (isChit && !against && ['dividend', 'prize', 'auction', 'subscription'].includes(type) && !installmentNo) errs.installmentNo = 'Select the installment.';
    if (def.units === 'out' && cash && units > (pos.units || 0) + 1e-9) errs.units = `Only ${pos.units || 0} ${cat.units?.label.toLowerCase()} are held.`;
    if (type === 'auction' && resolved.outcome === 'Won by company' && !(num(resolved, 'prizeAmount') > 0)) errs.prizeAmount = 'Enter the prize amount.';
    setErrors(errs);
    if (Object.keys(errs).length) return setError('Correct the highlighted fields.');

    const details = { ...resolved };
    if (def.kind === 'valuation') details.asOf = details.asOf || date;
    // An actual entry for an installment settles that installment's scheduled entry instead of duplicating it.
    const linked = against || (!expected && installmentNo
      ? investmentTxns.find(t => t.investmentId === inv.id && t.type === type && t.installmentNo === Number(installmentNo) && ['scheduled', 'partially_settled'].includes(t.status))
      : undefined);
    const entries = [{
      type, flow, amount: needsAmount ? amt : 0, label: def.custom ? label : undefined,
      status: (expected ? def.expectable : 'settled') as 'settled' | 'scheduled' | 'declared' | 'accrued',
      expectedDate: expected ? date : linked?.expectedDate,
      settledDate: expected ? undefined : date,
      installmentNo: installmentNo ? Number(installmentNo) : undefined,
      details, mode: cash ? mode : undefined, bankAccountId: cash && mode === 'bank' ? bankId : undefined,
      reference, remarks, against: linked?.id,
    }];
    // Winning an external chit auction creates a separate prize receivable; it is not cash yet.
    if (type === 'auction' && resolved.outcome === 'Won by company') {
      entries.push({
        type: 'prize', flow: 'inflow', amount: num(resolved, 'prizeAmount'), label: undefined, status: 'declared',
        expectedDate: prizeDate || date, settledDate: undefined, installmentNo: installmentNo ? Number(installmentNo) : undefined,
        details: {}, mode: undefined, bankAccountId: undefined, reference: '', remarks: 'Prize won at auction', against: undefined,
      });
    }
    const res: ActionResult = recordInvestmentEntries(inv.id, entries);
    if (!res.ok) return setError(res.message || 'Could not record the entry.');
    if (file) uploadDocument({ entityType: 'investment', entityId: inv.id, docType: 'transaction_proof', title: `${def.label} · ${res.id}`, fileName: file.name, fileSize: file.size, module: 'Investment' });
    onDone(expected ? `${def.expectedLabel || def.label} recorded as expected — not counted as cash.` : `${def.label} recorded${cash && cls === 'accounted' ? ' and posted to the company books' : cash ? ' (tracking only, not posted)' : ''}.`);
  };

  const title = preset.valuation ? 'Update Valuation' : against ? `Record ${flow === 'inflow' ? 'Receipt' : flow === 'outflow' ? 'Payment' : 'Result'} — ${def.expectedLabel || def.label}` : 'Add Transaction';

  return (
    <Modal isOpen onClose={onClose} title={title} subtitle={`${inv.id} · ${inv.name}`} maxWidth="2xl">
      <form onSubmit={submit} noValidate className="space-y-4 text-xs">
        {!against && !preset.valuation && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Transaction type" required>
              <select value={type} onChange={e => { setType(e.target.value); setValues({}); setErrors({}); setAmountTouched(false); setTiming('actual'); }} className={inputCls}>
                {choices.map(t => <option key={t.code} value={t.code}>{t.label}</option>)}
              </select>
            </Field>
            {def.expectable && (
              <Field label="Record as">
                <div className="flex rounded-lg border border-slate-200 overflow-hidden" role="group" aria-label="Actual or expected">
                  {([['actual', flow === 'inflow' ? 'Received' : flow === 'outflow' ? 'Paid' : 'Happened'], ['expected', def.expectedLabel || 'Expected']] as const).map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={timing === k} onClick={() => setTiming(k)}
                      className={`flex-1 px-3 py-2 font-semibold ${timing === k ? 'bg-emerald-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{l}</button>
                  ))}
                </div>
              </Field>
            )}
          </div>
        )}

        {against && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex flex-wrap gap-x-6 gap-y-1">
            <span>Expected <Amount value={against.amount} expected /> on {against.expectedDate || '—'}</span>
            {against.flow !== 'non_cash' && <span>Remaining <Amount value={remaining} bold /></span>}
            {against.installmentNo && <span>Installment {against.installmentNo}</span>}
          </div>
        )}

        {expected && (
          <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-blue-900">
            Recorded as <strong>{def.expectedLabel}</strong>: it appears on the schedule and is not counted as cash until you record the actual {flow === 'inflow' ? 'receipt' : 'payment'}.
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {def.custom && (
            <Field label="Transaction name" required>
              <input value={label} onChange={e => setLabel(e.target.value)} aria-invalid={Boolean(errors.label)} className={`${inputCls} ${errors.label ? 'border-rose-400' : ''}`} />
              {errors.label && <p role="alert" className="mt-1 text-[10px] text-rose-600">{errors.label}</p>}
            </Field>
          )}
          {isChit && !against && ['dividend', 'prize', 'auction', 'subscription', 'charges'].includes(type) && (
            <Field label="Installment" required={type !== 'charges'}>
              <select value={installmentNo} onChange={e => setInstallmentNo(e.target.value)} aria-invalid={Boolean(errors.installmentNo)} className={`${inputCls} ${errors.installmentNo ? 'border-rose-400' : ''}`}>
                <option value="">Select…</option>
                {Array.from({ length: installments }, (_, i) => <option key={i} value={i + 1}>Installment {i + 1}</option>)}
              </select>
              {errors.installmentNo && <p role="alert" className="mt-1 text-[10px] text-rose-600">{errors.installmentNo}</p>}
            </Field>
          )}
          <Field label={expected ? 'Expected date' : def.kind === 'valuation' ? 'Valuation date' : 'Date'} required>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputCls} />
          </Field>
          {needsAmount && (
            <Field label={def.kind === 'valuation' ? (cat.units ? `Holding value (${pos.units || 0} × ${cat.units.priceLabel})` : 'Current value (₹)') : `${expected ? 'Expected amount' : 'Amount'} (₹)`} required>
              <input type="number" min={0} step="0.01" inputMode="decimal" value={amountValue} readOnly={def.kind === 'valuation' && Boolean(cat.units)}
                onChange={e => { setAmount(e.target.value); setAmountTouched(true); }}
                aria-invalid={Boolean(errors.amount)} className={`${inputCls} font-mono font-bold ${errors.amount ? 'border-rose-400' : ''} ${def.kind === 'valuation' && cat.units ? 'bg-slate-50' : ''}`} />
              {errors.amount ? <p role="alert" className="mt-1 text-[10px] text-rose-600">{errors.amount}</p> : derived !== undefined && !amountTouched && def.kind !== 'valuation' && <p className="mt-1 text-[10px] text-slate-400">Units × price</p>}
            </Field>
          )}
        </div>

        {fields.length > 0 && <FieldGrid fields={fields} values={values} onChange={(k, v) => setValues(p => ({ ...p, [k]: v }))} errors={errors} idPrefix="tx" />}

        {type === 'auction' && resolved.outcome === 'Won by company' && (
          <Field label="Expected prize payment date">
            <input type="date" value={prizeDate} onChange={e => setPrizeDate(e.target.value)} className={inputCls} />
            <p className="mt-1 text-[10px] text-slate-400">A prize receivable is created. It counts as cash only when you record the receipt.</p>
          </Field>
        )}

        {def.kind === 'valuation' && (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600">A valuation update changes the current value only. It is never a payment or receipt and is not posted to the books.</p>
        )}

        {cash && (
          <div className="space-y-2">
            <CashBankSelector
              mode={mode}
              onModeChange={setMode}
              bankAccountId={bankId}
              onBankChange={setBankId}
              label={flow === 'inflow' ? 'Received into' : 'Paid from'}
            />
            <p className={`text-[11px] ${cls === 'accounted' ? 'text-emerald-700' : 'text-slate-500'}`}>
              {cls === 'accounted' ? 'Accounted investment: this posts to the company Cash / Bank Book once.' : 'Tracking only: recorded in the investment ledger, not posted to the company books.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Payment / receipt reference"><input value={reference} onChange={e => setReference(e.target.value)} className={`${inputCls} font-mono`} placeholder="UTR, cheque no., receipt no." /></Field>
              <Field label="Supporting document"><FilePicker value={file} onChange={setFile} /></Field>
            </div>
          </div>
        )}
        <Field label="Remarks"><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} placeholder="Optional" /></Field>

        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          <button type="submit" className={primaryBtn}>{expected ? 'Save Expected Entry' : preset.valuation ? 'Save Valuation' : 'Record'}</button>
        </div>
      </form>
    </Modal>
  );
};

/** Confirmation that needs a reason (cancel, reverse, close, reclassify). */
export const ReasonModal: React.FC<{
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  children?: React.ReactNode;
  onClose: () => void;
  onConfirm: (reason: string) => ActionResult;
}> = ({ title, description, confirmLabel, danger, children, onClose, onConfirm }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal isOpen onClose={onClose} title={title} maxWidth="lg">
      <form
        className="space-y-3 text-xs"
        onSubmit={e => {
          e.preventDefault();
          if (!reason.trim()) return setError('Give a reason.');
          const res = onConfirm(reason);
          if (!res.ok) setError(res.message || 'Not allowed.');
        }}
      >
        <div className="text-slate-600">{description}</div>
        {children}
        <Field label="Reason" required><textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} className={inputCls} autoFocus /></Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          <button type="submit" className={danger ? 'inline-flex items-center px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold' : primaryBtn}>{confirmLabel}</button>
        </div>
      </form>
    </Modal>
  );
};

/** Small transient confirmation (auto-dismiss, announced to screen readers). */
export const useToast = () => {
  const [msg, setMsg] = useState<string | null>(null);
  React.useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 4000);
    return () => clearTimeout(t);
  }, [msg]);
  const node = (
    <div role="status" aria-live="polite" className="fixed bottom-4 right-4 z-[60] max-w-sm">
      {msg && <div className="rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs text-slate-800 shadow-lg">{msg}</div>}
    </div>
  );
  return { show: setMsg, node };
};

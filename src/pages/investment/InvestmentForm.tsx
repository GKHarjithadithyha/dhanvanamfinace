import React, { useMemo, useState } from 'react';
import { ArrowLeft, CalendarClock } from 'lucide-react';
import { useERP, InvestmentEntryInput } from '../../context/ERPContext';
import { Modal } from '../../components/common/Modal';
import { CashBankSelector } from '../../components/common/CashBankSelector';
import { InvestmentClassification, InvestmentRecord, PaymentMode } from '../../types';
import { CATEGORIES, CategoryDef, flowOf, num, txnTypeOf } from './investCategories';
import { todayISO } from './investCalc';
import { Amount, ClassBadge, Field, FieldGrid, FormError, FormValues, inputCls, primaryBtn, resolveValues, secondaryBtn, validateFields } from './investUi';

/** New investment: pick a category, then the form shows that category's own fields. */
export const NewInvestmentModal: React.FC<{ onClose: () => void; onCreated: (id: string) => void }> = ({ onClose, onCreated }) => {
  const [cat, setCat] = useState<CategoryDef | null>(null);
  return (
    <Modal isOpen onClose={onClose} title={cat ? `New Investment — ${cat.label}` : 'New Investment'} subtitle={cat ? cat.blurb : 'Choose what kind of investment this is'} maxWidth="5xl">
      {cat ? <CategoryForm cat={cat} onBack={() => setCat(null)} onClose={onClose} onCreated={onCreated} /> : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" aria-label="Investment categories">
          {CATEGORIES.map(c => (
            <li key={c.id}>
              <button type="button" onClick={() => setCat(c)} className="w-full h-full text-left rounded-xl border border-slate-200 bg-white p-4 hover:border-emerald-400 hover:bg-emerald-50/40 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 transition-colors">
                <c.icon className="w-5 h-5 text-emerald-700" aria-hidden />
                <p className="mt-2 text-sm font-bold text-slate-900">{c.label}</p>
                <p className="text-xs text-slate-500 mt-0.5">{c.blurb}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
};

const CategoryForm: React.FC<{ cat: CategoryDef; onBack: () => void; onClose: () => void; onCreated: (id: string) => void }> = ({ cat, onBack, onClose, onCreated }) => {
  const { createInvestment, bankAccounts, investmentReminderDays } = useERP();
  const [values, setValues] = useState<FormValues>({});
  const [name, setName] = useState('');
  const [classification, setClassification] = useState<InvestmentClassification | ''>('');
  const [owner, setOwner] = useState('');
  const [expectedReturn, setExpectedReturn] = useState('');
  const [reminderDays, setReminderDays] = useState('');
  const [remarks, setRemarks] = useState('');
  const [mode, setMode] = useState<PaymentMode>('bank');
  const [bankId, setBankId] = useState(bankAccounts[0]?.id || '');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const d = resolveValues(cat.fields, values);
  const startDate = String(d[cat.dateKey] || '');
  const opening = cat.opening(d).filter(t => t.amount > 0);
  const planned = useMemo(() => (cat.schedule ? cat.schedule(d) : []), [cat, JSON.stringify(d)]); // eslint-disable-line react-hooks/exhaustive-deps
  const future = startDate > todayISO();
  const openingTotal = opening.reduce((s, t) => s + t.amount, 0);

  const save = (asDraft: boolean) => {
    const errs = validateFields(cat.fields, d);
    if (!classification) errs.classification = 'Choose Accounted or Tracking only.';
    if (reminderDays && !(Number(reminderDays) >= 0)) errs.reminderDays = 'Enter 0 or more days.';
    if (cat.maturityKey && d[cat.maturityKey] && startDate && String(d[cat.maturityKey]) <= startDate) errs[cat.maturityKey] = 'Must be after the start date.';
    if (cat.id === 'external_chit' && !(num(d, 'dueDay') >= 1 && num(d, 'dueDay') <= 28)) errs.dueDay = 'Enter a day between 1 and 28.';
    if (cat.id === 'mutual_fund' && d.mode === 'SIP' && !(num(d, 'sipAmount') > 0)) errs.sipAmount = 'Enter the SIP amount.';
    setErrors(errs);
    if (Object.keys(errs).length) return setError('Correct the highlighted fields.');

    // Money at the start is paid now only for an active investment; draft and future-dated ones schedule it.
    const settleNow = !asDraft && !future;
    const entries: InvestmentEntryInput[] = [
      ...opening.map(t => ({
        type: t.type, flow: flowOf(txnTypeOf(cat, t.type).kind), amount: t.amount, details: t.details,
        status: settleNow ? 'settled' as const : 'scheduled' as const,
        settledDate: settleNow ? t.expectedDate : undefined, expectedDate: t.expectedDate,
        mode: settleNow ? mode : undefined, bankAccountId: settleNow && mode === 'bank' ? bankId : undefined,
        reference: settleNow && opening.length === 1 ? reference : undefined,
      })),
      ...planned.map(t => {
        const def = txnTypeOf(cat, t.type);
        return { type: t.type, flow: flowOf(def.kind), amount: t.amount, details: t.details, installmentNo: t.installmentNo, expectedDate: t.expectedDate, status: (t.status || def.expectable || 'scheduled') as 'scheduled' | 'declared' | 'accrued' };
      }),
      ...(cat.id === 'private' && num(d, 'entryValuation') > 0
        ? [{ type: 'valuation', flow: 'non_cash' as const, amount: num(d, 'entryValuation'), status: 'settled' as const, settledDate: startDate, details: { asOf: startDate, basis: 'Valuation at entry' } }]
        : []),
    ];

    const master: Omit<InvestmentRecord, 'id' | 'totalInstalmentsPaid' | 'createdAt' | 'createdBy'> = {
      name: name.trim() || cat.defaultName(d),
      categoryId: cat.id,
      classification: classification as InvestmentClassification,
      investmentType: cat.legacyType,
      companyOrOrg: String(d[cat.counterpartyKey] || ''),
      amount: num(d, cat.amountKey),
      investmentDate: startDate,
      maturityDate: cat.maturityKey ? (d[cat.maturityKey] as string | undefined) : undefined,
      expectedReturn: expectedReturn ? Number(expectedReturn) : undefined,
      expectedMaturityAmount: cat.id === 'fixed_deposit' ? num(d, 'expectedMaturity') || undefined : undefined,
      ownerEntity: owner.trim() || undefined,
      reminderDays: reminderDays === '' ? undefined : Number(reminderDays),
      remarks: remarks.trim() || undefined,
      details: d,
      status: asDraft ? 'draft' : future ? 'upcoming' : 'active',
    };
    const res = createInvestment(master, entries);
    if (!res.ok || !res.id) return setError(res.message || 'Could not create the investment.');
    onCreated(res.id);
  };

  const fieldErr = (k: string) => errors[k] && <p role="alert" className="mt-1 text-[10px] text-rose-600">{errors[k]}</p>;

  return (
    <form onSubmit={e => { e.preventDefault(); save(false); }} noValidate className="space-y-5 text-xs">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-slate-500 hover:text-emerald-700 font-semibold"><ArrowLeft className="w-3.5 h-3.5" />Change category</button>

      <section aria-labelledby="sec-common" className="space-y-3">
        <h4 id="sec-common" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Investment</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <Field label="Investment name" className="lg:col-span-2">
            <input value={name} onChange={e => setName(e.target.value)} placeholder={cat.defaultName(d) || 'Filled from the details below'} className={inputCls} />
          </Field>
          <Field label="Owner / company entity"><input value={owner} onChange={e => setOwner(e.target.value)} className={inputCls} placeholder="Where applicable" /></Field>
        </div>
        <fieldset>
          <legend className="block text-slate-700 font-semibold mb-1">Investment classification <span className="text-rose-500">*</span></legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup">
            {([
              ['accounted', 'Accounted investment', 'Payments and receipts post to the company Cash / Bank Book.'],
              ['non_accounted', 'Non-accounted / Tracking only', 'Fully tracked here; never posted to the company books.'],
            ] as const).map(([v, l, h]) => (
              <label key={v} className={`flex items-start gap-2 rounded-xl border p-3 cursor-pointer ${classification === v ? 'border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/20' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                <input type="radio" name="classification" value={v} checked={classification === v} onChange={() => setClassification(v)} className="mt-0.5 accent-emerald-600" />
                <span><span className="flex items-center gap-2 font-semibold text-slate-900">{l} <ClassBadge cls={v} /></span><span className="block text-slate-500 mt-0.5">{h}</span></span>
              </label>
            ))}
          </div>
          {fieldErr('classification')}
        </fieldset>
      </section>

      <section aria-labelledby="sec-cat" className="space-y-3">
        <h4 id="sec-cat" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{cat.label} details</h4>
        <FieldGrid fields={cat.fields} values={values} onChange={(k, v) => setValues(p => ({ ...p, [k]: v }))} errors={errors} idPrefix="inv" />
      </section>

      <section aria-labelledby="sec-more" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <h4 id="sec-more" className="sr-only">Returns and reminders</h4>
        <Field label="Expected return (% p.a.)"><input type="number" min={0} step="any" value={expectedReturn} onChange={e => setExpectedReturn(e.target.value)} className={`${inputCls} font-mono`} placeholder="Optional" /></Field>
        <Field label="Remind me (days before due)">
          <input type="number" min={0} value={reminderDays} onChange={e => setReminderDays(e.target.value)} className={`${inputCls} font-mono`} placeholder={`Default: ${investmentReminderDays}`} />
          {fieldErr('reminderDays')}
        </Field>
        <Field label="Description / remarks"><input value={remarks} onChange={e => setRemarks(e.target.value)} className={inputCls} /></Field>
      </section>

      {(opening.length > 0 || planned.length > 0) && (
        <section aria-labelledby="sec-ledger" className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
          <h4 id="sec-ledger" className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500"><CalendarClock className="w-3.5 h-3.5" aria-hidden />Ledger entries this creates</h4>
          {opening.length > 0 && (
            <p>
              {future ? 'Scheduled for ' : 'Paid now: '}
              {opening.map(t => `${txnTypeOf(cat, t.type).label} ${t.amount.toLocaleString('en-IN')}`).join(' · ')} — total <Amount value={openingTotal} bold expected={future} />
            </p>
          )}
          {planned.length > 0 && (
            <p className="text-slate-600">
              {planned.length} expected entr{planned.length === 1 ? 'y' : 'ies'} on the schedule, from {planned[0].expectedDate} to {planned[planned.length - 1].expectedDate}
              {' '}(e.g. {txnTypeOf(cat, planned[0].type).expectedLabel || txnTypeOf(cat, planned[0].type).label}{planned[0].amount ? ` ${planned[0].amount.toLocaleString('en-IN')}` : ''}). None counts as cash until recorded.
            </p>
          )}
        </section>
      )}

      {opening.length > 0 && !future && (
        <section className="space-y-2">
          <CashBankSelector mode={mode} onModeChange={setMode} bankAccountId={bankId} onBankChange={setBankId} label="Paid from" />
          <p className={`text-[11px] ${classification === 'non_accounted' ? 'text-slate-500' : 'text-emerald-700'}`}>
            {classification === 'non_accounted' ? 'Tracking only: recorded in the investment ledger, not posted to the company books.' : 'Accounted: the opening payment posts to the company Cash / Bank Book once.'}
          </p>
          {opening.length === 1 && <Field label="Payment reference"><input value={reference} onChange={e => setReference(e.target.value)} className={`${inputCls} font-mono max-w-sm`} placeholder="UTR, cheque no." /></Field>}
        </section>
      )}

      <FormError message={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
        <button type="button" className={secondaryBtn} onClick={() => save(true)}>Save as Draft</button>
        <button type="submit" className={primaryBtn}>{future ? 'Create (Upcoming)' : 'Create Investment'}</button>
      </div>
    </form>
  );
};

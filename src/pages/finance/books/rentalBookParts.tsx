import React from 'react';
import { useERP } from '../../../context/ERPContext';
import { DeptBookEntry, RentalRef } from '../../../types';
import { Amount, Field, inputCls } from '../../treasury/treasuryUi';
import { r2 } from '../../treasury/treasuryStore';
import { Tile } from '../../treasury/TreasuryPages';

/**
 * Rental pieces used by the shared departmental book pages: property / unit / agreement / tenant / rent-period
 * context on entries, and the rent-vs-deposit-vs-advance split of the Rental Cashbook.
 */

export const useRentalNames = () => {
  const { parentProperties, childProperties, rentalAgreements, getProfileById } = useERP();
  return {
    property: (id?: string) => parentProperties.find(p => p.id === id)?.name || id || '—',
    unit: (id?: string) => childProperties.find(c => c.id === id)?.unitNumber || id || '',
    tenant: (id?: string) => (id && getProfileById(id)?.name) || id || '—',
    agreement: (id?: string) => rentalAgreements.find(a => a.id === id),
  };
};

/** Property → unit → agreement (tenant follows the agreement) and rent period, from the Rental masters. */
export const RentalContextFields: React.FC<{ value: RentalRef; onChange: (v: RentalRef) => void; needTenant: boolean; onTenantName: (name: string) => void }> = ({ value, onChange, needTenant, onTenantName }) => {
  const { parentProperties, childProperties, rentalAgreements } = useERP();
  const names = useRentalNames();
  const units = childProperties.filter(c => c.parentPropertyId === value.parentPropertyId);
  const agreements = rentalAgreements
    .filter(a => (value.childPropertyId ? a.childPropertyId === value.childPropertyId : units.some(u => u.id === a.childPropertyId)))
    .sort((a, b) => (a.status === 'active' ? -1 : 1) - (b.status === 'active' ? -1 : 1));
  const pickAgreement = (id: string) => {
    const a = rentalAgreements.find(x => x.id === id);
    onChange({ ...value, agreementId: a?.id, childPropertyId: a?.childPropertyId || value.childPropertyId, tenantProfileId: a?.tenantProfileId });
    onTenantName(a ? names.tenant(a.tenantProfileId) : '');
  };
  return (
    <>
      <Field label="Property" required={needTenant}>
        <select value={value.parentPropertyId || ''} onChange={e => { onChange({ parentPropertyId: e.target.value || undefined, period: value.period }); onTenantName(''); }} className={inputCls}>
          <option value="">{needTenant ? 'Select property…' : 'Not property-specific'}</option>
          {parentProperties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="Unit">
        <select value={value.childPropertyId || ''} disabled={!value.parentPropertyId} onChange={e => { onChange({ parentPropertyId: value.parentPropertyId, childPropertyId: e.target.value || undefined, period: value.period }); onTenantName(''); }} className={inputCls}>
          <option value="">{value.parentPropertyId ? 'Whole property' : 'Choose a property first'}</option>
          {units.map(u => <option key={u.id} value={u.id}>{u.unitNumber}</option>)}
        </select>
      </Field>
      <Field label="Rental agreement / tenant" required={needTenant}>
        <select value={value.agreementId || ''} disabled={!value.parentPropertyId} onChange={e => pickAgreement(e.target.value)} className={inputCls}>
          <option value="">{agreements.length ? 'Select agreement…' : 'No agreements'}</option>
          {agreements.map(a => <option key={a.id} value={a.id}>{a.id} · {names.tenant(a.tenantProfileId)} · {names.unit(a.childPropertyId)} ({a.status})</option>)}
        </select>
      </Field>
      <Field label="Rent period"><input type="month" value={value.period || ''} onChange={e => onChange({ ...value, period: e.target.value || undefined })} className={inputCls} /></Field>
    </>
  );
};

export const RentalPlace: React.FC<{ r?: RentalRef }> = ({ r }) => {
  const names = useRentalNames();
  if (!r?.parentPropertyId && !r?.childPropertyId) return <>—</>;
  return <span className="text-[11px] whitespace-nowrap"><span className="block font-semibold text-slate-800">{names.property(r.parentPropertyId)}</span>{r.childPropertyId && <span className="text-slate-500">{names.unit(r.childPropertyId)}</span>}</span>;
};

export const rentalStepText = (r?: RentalRef) =>
  [r?.agreementId, r?.period, r?.expenseId, r?.refundId || r?.settlementId].filter(Boolean).join(' · ') || '—';

/** Rental cash split: rent, deposits and advance are different kinds of money and are shown apart. */
export const RentalCashTiles: React.FC<{ entries: DeptBookEntry[] }> = ({ entries }) => {
  const live = entries.filter(e => !e.reversedBy && !e.reversalOf);
  const total = (cats: string[]) => r2(live.filter(e => cats.includes(e.category || '')).reduce((s, e) => s + e.amount, 0));
  return (
    <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
      <Tile label="Rent received" value={<Amount value={total(['Rent Received', 'Rent Arrears Received'])} tone="in" />} hint="Rental income incl. arrears" tone="in" />
      <Tile label="Security deposits received" value={<Amount value={total(['Security Deposit Received'])} tone="in" />} hint="Refundable — not income" />
      <Tile label="Advance rent received" value={<Amount value={total(['Advance Rent Received'])} tone="in" />} hint="Held until earned" />
      <Tile label="Deposit refunds" value={<Amount value={total(['Security Deposit Refund', 'Tenant Refund'])} tone="out" />} tone="out" />
      <Tile label="Other cash receipts" value={<Amount value={total(['Other Tenant Receipts', 'Direct Cash Receipt'])} tone="in" />} />
      <Tile label="Expense payments" value={<Amount value={total(['Expense Payment'])} tone="out" />} hint="From Expense Management" />
    </div>
  );
};

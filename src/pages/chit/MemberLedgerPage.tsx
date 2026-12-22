import React, { useMemo, useState } from 'react';
import { MemberStatement } from './MemberStatement';
import { BookUser } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { DataTable, Column } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import { useChit } from './chitStore';
import { PrizeReceived, memberSummary } from './chitCalc';
import { ChitAllocation, ChitGroupRec } from './chitTypes';
import { MemberProfileModal } from './MemberAllocationView';
import { Avatar, Money, Pill, filterCls, secondaryBtn, useMemberLookup } from './chitUi';

type Navigate = (tabId: string, subTabId?: string) => void;

const PRIZE_TEXT: Record<PrizeReceived, { label: string; tone: 'slate' | 'amber' | 'blue' | 'green' }> = {
  not_won: { label: 'Not won', tone: 'slate' },
  won_pending: { label: 'Won · verification pending', tone: 'amber' },
  won_verified: { label: 'Won · payment pending', tone: 'blue' },
  received: { label: 'Prize received', tone: 'green' },
};

interface Row {
  id: string;
  name: string;
  profileId: string;
  group: string;
  ticket: number;
  instalments: number;
  paid: number;
  outstanding: number;
  penalties: number;
  dividends: number;
  available: number;
  prize: PrizeReceived;
  allocation: ChitAllocation;
  groupRec: ChitGroupRec;
}

export const MemberLedgerPage: React.FC<{ onNavigate?: Navigate }> = ({ onNavigate }) => {
  const { data } = useChit();
  const lookup = useMemberLookup();
  const [groupFilter, setGroupFilter] = useState('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);

  const rows: Row[] = useMemo(
    () =>
      data.allocations
        .filter(a => groupFilter === 'all' || a.groupId === groupFilter)
        .map(a => {
          const g = data.groups.find(x => x.id === a.groupId)!;
          const s = memberSummary(data, g, a);
          return {
            id: a.id,
            name: lookup.nameOf(a.id),
            profileId: a.profileId,
            group: g.id,
            ticket: a.ticketNumber,
            instalments: s.instalments,
            paid: s.paid,
            outstanding: s.outstanding,
            penalties: s.penalties,
            dividends: s.dividendCreditsTotal,
            available: s.availableCredit,
            prize: s.prizeReceived,
            allocation: a,
            groupRec: g,
          };
        })
        .sort((a, b) => a.group.localeCompare(b.group) || a.ticket - b.ticket),
    [data, groupFilter, lookup]
  );

  const columns: Column<Row>[] = [
    {
      header: 'Member Name', accessor: 'name', sortable: true,
      render: (_v, r) => (
        <div className="flex items-center space-x-2.5">
          <Avatar name={r.name} />
          <button type="button" className="font-semibold text-slate-900 hover:text-emerald-700 hover:underline text-left" onClick={() => setOpenId(r.id)}>{r.name}</button>
        </div>
      ),
    },
    { header: 'Member ID', accessor: 'profileId', render: (_v, r) => <span className="font-mono text-slate-600">{r.profileId}</span> },
    { header: 'Chit Group', accessor: 'group', render: (_v, r) => <span className="font-mono text-slate-700">{r.group}</span> },
    { header: 'Ticket', accessor: 'ticket', render: (_v, r) => <span className="font-mono font-bold">#{r.ticket}</span> },
    { header: 'Monthly Instalments', accessor: 'instalments', className: 'text-right', render: (_v, r) => <Money value={r.instalments} /> },
    { header: 'Payments Received', accessor: 'paid', className: 'text-right', render: (_v, r) => <Money value={r.paid} tone="good" /> },
    { header: 'Outstanding Dues', accessor: 'outstanding', className: 'text-right', render: (_v, r) => <Money value={r.outstanding} tone={r.outstanding > 0 ? 'bad' : 'muted'} bold /> },
    { header: 'Penalties', accessor: 'penalties', className: 'text-right', render: (_v, r) => <Money value={r.penalties} tone={r.penalties > 0 ? 'bad' : 'muted'} /> },
    { header: 'Dividend Credits', accessor: 'dividends', className: 'text-right', render: (_v, r) => <Money value={r.dividends} tone={r.dividends > 0 ? 'good' : 'muted'} /> },
    { header: 'Available Credit', accessor: 'available', className: 'text-right', render: (_v, r) => <Money value={r.available} tone={r.available > 0 ? 'good' : 'muted'} bold={r.available > 0} /> },
    { header: 'Prize Received', accessor: 'prize', render: (_v, r) => <Pill tone={PRIZE_TEXT[r.prize].tone}>{PRIZE_TEXT[r.prize].label}</Pill> },
    {
      header: 'Action', className: 'text-right',
      render: (_v, r) => (
        <button type="button" className={secondaryBtn + ' !px-2.5 !py-1.5 !text-[11px]'} onClick={() => setOpenId(r.id)}>
          <BookUser className="w-3.5 h-3.5" /><span>View Ledger</span>
        </button>
      ),
    },
  ];

  const open = rows.find(r => r.id === openId);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Member Ledger"
        subtitle="Each subscriber's instalments, payments, penalties, dividend credits and prize status. Member details come from the Profile Master."
        breadcrumbs={[{ label: 'Business Modules' }, { label: 'Chit Fund' }, { label: 'Member Ledger' }]}
      />
      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={r => r.id}
        compact
        printable
        searchPlaceholder="Search member, ID, group, ticket..."
        exportFileName="chit_member_ledger"
        printTitle="Chit Fund — Member Ledger"
        emptyTitle="No members allocated"
        emptySubtitle="Allocate members to a chit group to see their ledger."
        filterComponent={
          <select aria-label="Chit group" value={groupFilter} onChange={e => setGroupFilter(e.target.value)} className={filterCls}>
            <option value="all">All groups</option>
            {data.groups.map(g => <option key={g.id} value={g.id}>{g.id} — {g.name}</option>)}
          </select>
        }
      />

      {open && (
        <Modal isOpen onClose={() => setOpenId(null)} title={`${open.name} — Ledger`} subtitle={`${open.profileId} · ${open.groupRec.name} · Ticket #${open.ticket}`} maxWidth="5xl">
          <MemberStatement group={open.groupRec} allocation={open.allocation} name={open.name} />
          <div className="mt-3 flex items-center justify-between text-xs">
            <span className="text-slate-500">Prize <Pill tone={PRIZE_TEXT[open.prize].tone}>{PRIZE_TEXT[open.prize].label}</Pill></span>
            <button type="button" className="text-emerald-700 font-semibold hover:underline" onClick={() => setProfileId(open.profileId)}>View member profile</button>
          </div>
        </Modal>
      )}
      {profileId && <MemberProfileModal profileId={profileId} onClose={() => setProfileId(null)} onNavigate={onNavigate} />}
    </div>
  );
};

/**
 * Phase 1 UI preview of the Chit monthly-operations workflow (Agent Chit, auction entry, dividend
 * disbursement, next-month subscription adjustment).
 *
 * Everything here is a temporary client-side demonstration: it is never written to the chit store,
 * ledgers or collections, and the figures are not authoritative. Phase 2 replaces this with a
 * server-side calculation service.
 */

export type DemoStatus = 'agent_chit' | 'upcoming' | 'pending_entry' | 'calculated' | 'pending_disbursement' | 'disbursed';

export interface DemoMember {
  id: string;
  name: string;
  ticket: number;
}

export interface DemoEntry {
  pool: number;
  commissionPct: number;
  winning: number;
  winnerId: string;
  stage: 'calculated' | 'pending_disbursement' | 'disbursed';
  disbursedOn?: string;
}

export interface DemoScenario {
  key: string;
  groupId: string;
  groupName: string;
  startDate: string;
  subscription: number;
  totalMembers: number;
  durationMonths: number;
  defaultCommissionPct: number;
  currentMonth: number;
  members: DemoMember[];
  /** Recorded auction values by month. Month 1 (Agent Chit) never has an entry. */
  entries: Record<number, DemoEntry>;
}

export const round2 = (v: number) => Math.round(v * 100) / 100;

/** ₹1,00,000.00 — paise shown so per-member dividends stay exact. */
export const rupee = (v: number, decimals = 2) =>
  `₹${v.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;

export const isAgentChit = (month: number) => month === 1;

export interface AuctionCalc {
  pool: number;
  commissionPct: number;
  commission: number;
  netPool: number;
  winning: number;
  dividendPool: number;
  eligible: number;
  individual: number;
  /** Paise left over when the dividend pool does not split evenly. */
  roundingDiff: number;
}

/** Pool − commission = net pool; net pool − winning amount = dividend pool, split across everyone but the winner. */
export const calcAuction = (pool: number, commissionPct: number, winning: number, memberCount: number): AuctionCalc => {
  const commission = round2((pool * commissionPct) / 100);
  const netPool = round2(pool - commission);
  const dividendPool = round2(netPool - winning);
  const eligible = Math.max(0, memberCount - 1);
  const individual = eligible > 0 ? Math.floor((dividendPool / eligible) * 100) / 100 : 0;
  return {
    pool, commissionPct, commission, netPool, winning, dividendPool, eligible, individual,
    roundingDiff: round2(dividendPool - individual * eligible),
  };
};

export const statusOf = (s: DemoScenario, month: number): DemoStatus => {
  if (isAgentChit(month)) return 'agent_chit';
  const e = s.entries[month];
  if (e) return e.stage;
  return month > s.currentMonth ? 'upcoming' : 'pending_entry';
};

export const calcFor = (s: DemoScenario, month: number): AuctionCalc | undefined => {
  const e = s.entries[month];
  return e ? calcAuction(e.pool, e.commissionPct, e.winning, s.members.length) : undefined;
};

/** Dividend a member received from a disbursed month (0 for the winner, Agent Chit or undisbursed months). */
export const dividendOf = (s: DemoScenario, month: number, memberId: string) => {
  const e = s.entries[month];
  if (!e || e.stage !== 'disbursed' || e.winnerId === memberId) return 0;
  return calcFor(s, month)!.individual;
};

export interface AdjustmentRow {
  month: number;
  regular: number;
  /** Credit available for this month: previous month's dividend plus any carried-forward balance. */
  credit: number;
  utilized: number;
  remaining: number;
  payable: number;
}

/** Month-by-month subscription adjustment for one member, months 1..upTo. */
export const adjustmentHistory = (s: DemoScenario, memberId: string, upTo: number): AdjustmentRow[] => {
  const rows: AdjustmentRow[] = [];
  let carry = 0;
  for (let m = 1; m <= upTo; m++) {
    const credit = round2(carry + (m > 1 ? dividendOf(s, m - 1, memberId) : 0));
    const utilized = Math.min(credit, s.subscription);
    const remaining = round2(credit - utilized);
    rows.push({ month: m, regular: s.subscription, credit, utilized, remaining, payable: round2(s.subscription - utilized) });
    carry = remaining;
  }
  return rows;
};

export const adjustmentFor = (s: DemoScenario, memberId: string, month: number) =>
  adjustmentHistory(s, memberId, month)[month - 1];

/** Members who have not already won an earlier auction (the company takes month 1). */
export const winnerCandidates = (s: DemoScenario, month: number) => {
  const won = new Set(Object.entries(s.entries).filter(([m]) => Number(m) !== month).map(([, e]) => e.winnerId));
  return s.members.filter(m => !won.has(m.id));
};

// ---------------------------------------------------------------------------
// Seed scenarios (mock data only)
// ---------------------------------------------------------------------------

const MOCK_NAMES = [
  'Arun Kumar', 'Priya Ramesh', 'Suresh Babu', 'Lakshmi Narayanan', 'Mohammed Irfan', 'Kavitha Selvam',
  'Rajesh Pillai', 'Deepa Menon', 'Senthil Murugan', 'Anitha Joseph', 'Vignesh Raja', 'Meena Sundaram',
  'Karthik Subramani', 'Revathi Gopal', 'Balaji Krishnan', 'Shalini Varghese', 'Ganesh Moorthy', 'Divya Prakash',
  'Prakash Natarajan', 'Sangeetha Ravi',
];

/** The illustrative example: 20 members × ₹5,000, 5% foreman commission, month 3 awaiting entry. */
export const illustrativeScenario = (): DemoScenario => {
  const members = MOCK_NAMES.map((name, i) => ({ id: `MP-DEMO-${String(i + 1).padStart(2, '0')}`, name, ticket: i + 1 }));
  return {
    key: 'illustrative',
    groupId: 'CG-DEMO-20',
    groupName: 'Illustrative Group — 20 × ₹5,000',
    startDate: '2026-09-01',
    subscription: 5000,
    totalMembers: 20,
    durationMonths: 20,
    defaultCommissionPct: 5,
    currentMonth: 3,
    members,
    entries: {
      2: { pool: 100000, commissionPct: 5, winning: 82000, winnerId: members[6].id, stage: 'disbursed', disbursedOn: '2026-10-06' },
    },
  };
};

/** A blank run of a real group, using its Master Profile allocations as the member list. */
export const groupScenario = (g: {
  id: string; name: string; startDate: string; monthlyCollection: number; totalMembers: number;
  durationMonths: number; foremanCommissionPct: number; currentMonth: number;
}, members: DemoMember[]): DemoScenario => ({
  key: 'group',
  groupId: g.id,
  groupName: g.name,
  startDate: g.startDate,
  subscription: g.monthlyCollection,
  totalMembers: g.totalMembers,
  durationMonths: g.durationMonths,
  defaultCommissionPct: g.foremanCommissionPct,
  currentMonth: Math.max(1, g.currentMonth),
  members,
  entries: {},
});

// Self-check against the illustrative figures in the Phase 1 brief (logs only on failure).
{
  const c = calcAuction(100000, 5, 80000, 20);
  console.assert(
    c.commission === 5000 && c.netPool === 95000 && c.dividendPool === 15000 && c.eligible === 19 && c.individual === 789.47 && c.roundingDiff === 0.07,
    'chitDemo: illustrative auction calculation drifted',
    c,
  );
  const s = illustrativeScenario();
  const adj = adjustmentFor(s, s.members[0].id, 3);
  console.assert(adj.credit === 684.21 && adj.payable === 4315.79, 'chitDemo: subscription adjustment drifted', adj);
}

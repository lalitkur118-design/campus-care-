import { useEffect, useState } from 'react';
import { Check, X, UserCheck, UserPlus, Hourglass } from 'lucide-react';
import { Card, Table, Badge, PageHeader, Pagination, SearchInput, FilterSelect, Spinner, ErrorNote, StatCard } from '@/components/ui';
import { listRegistrations, getRegistrationStats } from '@/lib/api';
import { usePagedList, useDebounce } from '@/lib/hooks';
import { formatDateTime } from '@/lib/utils';

const TONE = { PENDING_VERIFICATION: 'bg-ink-100 text-ink-700 ring-ink-500/20', ACTIVATED: 'bg-success-50 text-success-700 ring-success-600/20', REJECTED: 'bg-danger-50 text-danger-700 ring-danger-600/20' };
const LABEL = { PENDING_VERIFICATION: 'awaiting OTP', ACTIVATED: 'active', REJECTED: 'not eligible' };

/** Read-only: students activate themselves after email OTP verification, so there is nothing to approve here. */
export function Registrations() {
  const [status, setStatus] = useState(''); const [q, setQ] = useState(''); const search = useDebounce(q);
  const [stats, setStats] = useState(null); const [statsError, setStatsError] = useState('');
  useEffect(() => { getRegistrationStats().then(setStats).catch(e => setStatsError(e.message)); }, []);
  const list = usePagedList(listRegistrations, { status, q: search, limit: 15 }, 'requests');
  const columns = [
    { key: 'fullName', label: 'Applicant', render: r => <div><p className="font-medium">{r.fullName}</p><p className="text-xs text-ink-500">{r.email}</p></div> },
    { key: 'rollNumber', label: 'Roll number', render: r => <span className="font-mono text-xs">{r.rollNumber}</span> },
    { key: 'branch', label: 'Branch / year', render: r => `${r.branch} · ${r.academicYear}` },
    { key: 'verified', label: 'Checks', render: r => <div className="flex flex-wrap gap-1">{[['Email', r.emailVerified]].map(([l, ok]) => <Badge key={l} className={ok ? TONE.ACTIVATED : TONE.PENDING_VERIFICATION}>{ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}{l}</Badge>)}</div> },
    { key: 'status', label: 'Status', render: r => <div><Badge className={TONE[r.status]}>{LABEL[r.status] || r.status}</Badge>{r.rejectionReason && <p className="mt-1 max-w-48 text-xs text-ink-500">{r.rejectionReason}</p>}</div> },
    { key: 'createdAt', label: 'Submitted', render: r => <span className="text-xs">{formatDateTime(r.createdAt)}</span> }
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Registrations" subtitle="Read-only. Students activate their own account after institutional email OTP verification and roll-number format validation." />
      <ErrorNote>{statsError}</ErrorNote>
      {stats && (
        <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-3">
          <StatCard label="Active accounts created" value={stats.activated} icon={<UserCheck className="h-5 w-5" />} tone="text-success-700 bg-success-50" />
          <StatCard label="Last 30 days" value={stats.last30Days?.activated ?? stats.last30Days ?? 0} icon={<UserPlus className="h-5 w-5" />} />
          <StatCard label="Awaiting OTP" value={stats.inProgress} icon={<Hourglass className="h-5 w-5" />} />
        </div>
      )}
      <div className="mb-4 flex flex-wrap gap-2"><SearchInput value={q} onChange={setQ} placeholder="Search name, email or roll number" /><FilterSelect label="All statuses" value={status} onChange={setStatus} options={[{ value: 'ACTIVATED', label: 'Active' }, { value: 'PENDING_VERIFICATION', label: 'Awaiting OTP' }, { value: 'REJECTED', label: 'Not eligible' }]} /></div>
      <ErrorNote>{list.error}</ErrorNote>
      <Card className="p-2">{list.loading && !list.items.length ? <Spinner /> : <Table columns={columns} rows={list.items} empty="No registrations." />}</Card>
      <Pagination pagination={list.pagination} onPage={list.setPage} />
    </div>
  );
}

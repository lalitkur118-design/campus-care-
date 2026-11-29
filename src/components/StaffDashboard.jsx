import { useEffect, useState } from 'react';
import { ClipboardList, Inbox, CheckCheck, Loader2, CheckCircle2, Star, Timer } from 'lucide-react';
import { StatCard, PageHeader, Spinner, ErrorNote } from '@/components/ui';
import { ComplaintList } from '@/components/ComplaintList';
import { getStaffStats, listAssignedComplaints } from '@/lib/api';

const TABS = [{ id: '', label: 'All' }, { id: 'ASSIGNED', label: 'Awaiting my response' }, { id: 'ACCEPTED', label: 'Accepted' }, { id: 'IN_PROGRESS', label: 'In progress' }, { id: 'ON_HOLD', label: 'On hold' }, { id: 'RESOLVED', label: 'Resolved' }];

export function StaffDashboard({ onOpenComplaint, reloadKey, mode = 'dashboard' }) {
  const [stats, setStats] = useState(null); const [error, setError] = useState(''); const [tab, setTab] = useState(mode === 'dashboard' ? '' : '');
  useEffect(() => { getStaffStats().then(setStats).catch(e => setError(e.message)); }, [reloadKey]);
  return (
    <div className="animate-fade-in">
      <PageHeader title={mode === 'dashboard' ? 'Staff dashboard' : 'My assignments'} subtitle="Complaints assigned to you by the administrator" />
      <ErrorNote>{error}</ErrorNote>
      {mode === 'dashboard' && (!stats ? !error && <Spinner label="Loading" /> : (
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Assigned" value={stats.total} icon={<ClipboardList className="h-5 w-5" />} />
          <StatCard label="Pending assignments" value={stats.pendingAssignments} icon={<Inbox className="h-5 w-5" />} tone="text-warning-700 bg-warning-100" onClick={() => setTab('ASSIGNED')} />
          <StatCard label="Accepted" value={stats.accepted} icon={<CheckCheck className="h-5 w-5" />} onClick={() => setTab('ACCEPTED')} />
          <StatCard label="In progress" value={stats.byStatus?.IN_PROGRESS || 0} icon={<Loader2 className="h-5 w-5" />} tone="text-info-600 bg-info-50" onClick={() => setTab('IN_PROGRESS')} />
          <StatCard label="Resolved" value={stats.resolved} icon={<CheckCircle2 className="h-5 w-5" />} tone="text-success-700 bg-success-50" onClick={() => setTab('RESOLVED')} />
          <StatCard label="Average rating" value={stats.averageRating != null ? `${stats.averageRating} / 5` : '—'} icon={<Star className="h-5 w-5" />} />
          <StatCard label="Avg. resolution" value={stats.averageResolutionHours != null ? `${stats.averageResolutionHours} h` : '—'} icon={<Timer className="h-5 w-5" />} />
        </div>
      ))}
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">{TABS.map(t => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-full px-4 py-1.5 text-sm font-medium ${tab === t.id ? 'bg-primary-600 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200'}`}>{t.label}</button>)}</div>
      <ComplaintList fetcher={listAssignedComplaints} onOpen={onOpenComplaint} extraFilters={{ status: tab }} hideStatusFilter reloadKey={reloadKey} emptyText="Nothing assigned here right now." />
    </div>
  );
}

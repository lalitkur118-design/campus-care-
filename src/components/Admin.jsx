import { useEffect, useState } from 'react';
import { GraduationCap, Users, Wrench, ClipboardList, Clock, Loader2, CheckCircle2, AlertTriangle, UserCheck } from 'lucide-react';
import { StatCard, PageHeader, Spinner, ErrorNote, Card } from '@/components/ui';
import { ComplaintList } from '@/components/ComplaintList';
import { getAdminStats, listAllComplaints } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';

export function AdminOverview({ onNavigate }) {
  const [stats, setStats] = useState(null); const [error, setError] = useState('');
  useEffect(() => { getAdminStats().then(setStats).catch(e => setError(e.message)); }, []);
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!stats) return <Spinner label="Loading dashboard" />;
  const c = stats.complaints;
  return (
    <div className="animate-fade-in">
      <PageHeader title="Admin dashboard" subtitle="Live figures from the Campus Care database" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        <StatCard label="Students" value={stats.students} icon={<GraduationCap className="h-5 w-5" />} onClick={() => onNavigate('users')} />
        <StatCard label="Faculty" value={stats.faculty} icon={<Users className="h-5 w-5" />} onClick={() => onNavigate('users')} />
        <StatCard label="Staff" value={stats.staff} icon={<Wrench className="h-5 w-5" />} onClick={() => onNavigate('staff')} />
        <StatCard label="New students (30 days)" value={stats.registeredLast30Days} icon={<UserCheck className="h-5 w-5" />} tone="text-success-700 bg-success-50" onClick={() => onNavigate('registrations')} />
        <StatCard label="Total complaints" value={c.total} icon={<ClipboardList className="h-5 w-5" />} onClick={() => onNavigate('complaints')} />
        <StatCard label="Pending" value={c.pending} icon={<Clock className="h-5 w-5" />} tone="text-warning-700 bg-warning-100" onClick={() => onNavigate('complaints')} />
        <StatCard label="In progress" value={c.inProgress} icon={<Loader2 className="h-5 w-5" />} tone="text-info-600 bg-info-50" onClick={() => onNavigate('complaints')} />
        <StatCard label="Resolved" value={c.resolved} icon={<CheckCircle2 className="h-5 w-5" />} tone="text-success-700 bg-success-50" onClick={() => onNavigate('complaints')} />
        <StatCard label="Overdue" value={c.overdue} icon={<AlertTriangle className="h-5 w-5" />} tone="text-danger-700 bg-danger-50" onClick={() => onNavigate('complaints')} />
      </div>
      <h2 className="mb-2 mt-6 text-sm font-semibold text-ink-800">Recent activity</h2>
      <Card className="divide-y divide-ink-100 p-0">
        {(stats.recentActivity || []).length === 0 && <p className="p-4 text-sm text-ink-500">No activity yet.</p>}
        {(stats.recentActivity || []).map(a => (
          <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span><span className="font-medium">{a.code || 'Complaint'}</span> {a.title && <span className="text-ink-500">· {a.title}</span>}<span className="ml-2 text-ink-600">{String(a.action).replace(/_/g, ' ')}{a.toStatus ? ` → ${a.toStatus.replace(/_/g, ' ').toLowerCase()}` : ''}</span></span>
            <span className="text-xs text-ink-500">{a.by ? `${a.by} · ` : ''}{formatDateTime(a.at)}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}

export function AdminComplaints({ onOpenComplaint, reloadKey }) {
  return (
    <div className="animate-fade-in">
      <PageHeader title="Complaints" subtitle="Review, assign and monitor every complaint" />
      <ComplaintList fetcher={listAllComplaints} onOpen={onOpenComplaint} showRequester adminFilters reloadKey={reloadKey} />
    </div>
  );
}

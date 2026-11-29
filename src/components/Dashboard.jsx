import { useEffect, useState } from 'react';
import { ClipboardList, Clock, Loader2, CheckCircle2, Plus, ArrowRight } from 'lucide-react';
import { Card, Button, StatCard, StatusBadge, PageHeader, Spinner, ErrorNote } from '@/components/ui';
import { ComplaintList } from '@/components/ComplaintList';
import { getMyStats, listMyComplaints } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeAgo } from '@/lib/utils';

// Student and faculty home screen.
export function Dashboard({ onNavigate, onOpenComplaint, reloadKey }) {
  const { profile } = useAuth(); const [stats, setStats] = useState(null); const [recent, setRecent] = useState(null); const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([getMyStats(), listMyComplaints({ limit: 5 })]).then(([s, r]) => { setStats(s); setRecent(r.complaints); }).catch(e => setError(e.message));
  }, [reloadKey]);
  return (
    <div className="animate-fade-in">
      <PageHeader title={`Welcome, ${profile.name.split(' ')[0]}`} subtitle={profile.role === 'faculty' ? 'Faculty dashboard' : `${profile.department || 'Student'} dashboard`} actions={<Button onClick={() => onNavigate('new')}><Plus className="h-4 w-4" /> Submit complaint</Button>} />
      <ErrorNote>{error}</ErrorNote>
      {!stats && !error ? <Spinner label="Loading your dashboard" /> : stats && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Total complaints" value={stats.total} icon={<ClipboardList className="h-5 w-5" />} onClick={() => onNavigate('complaints')} />
            <StatCard label="Pending" value={stats.pending} icon={<Clock className="h-5 w-5" />} tone="text-warning-700 bg-warning-100" onClick={() => onNavigate('complaints')} />
            <StatCard label="In progress" value={stats.inProgress} icon={<Loader2 className="h-5 w-5" />} tone="text-info-600 bg-info-50" onClick={() => onNavigate('complaints')} />
            <StatCard label="Resolved" value={stats.resolved} icon={<CheckCircle2 className="h-5 w-5" />} tone="text-success-700 bg-success-50" onClick={() => onNavigate('complaints')} />
          </div>
          <Card className="mt-5 p-4">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold text-ink-900">Recent activity</h2><button className="flex items-center gap-1 text-xs font-medium text-primary-600 hover:underline" onClick={() => onNavigate('complaints')}>View all <ArrowRight className="h-3 w-3" /></button></div>
            {recent.length === 0 ? <p className="py-6 text-center text-sm text-ink-500">You have not submitted any complaints yet.</p> : (
              <ul className="divide-y divide-ink-100">{recent.map(c => <li key={c._id}><button onClick={() => onOpenComplaint(c._id)} className="flex w-full items-center justify-between gap-3 py-3 text-left hover:bg-ink-50"><div className="min-w-0"><p className="truncate text-sm font-medium text-ink-900">{c.title}</p><p className="text-xs text-ink-500">{c.complaintId} · updated {timeAgo(c.updatedAt)}</p></div><StatusBadge status={c.status} /></button></li>)}</ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

export function MyComplaints({ onOpenComplaint, reloadKey }) {
  return <div className="animate-fade-in"><PageHeader title="My complaints" subtitle="Track every complaint you have submitted" /><ComplaintList fetcher={listMyComplaints} onOpen={onOpenComplaint} reloadKey={reloadKey} emptyText="You have not submitted any complaints yet." /></div>;
}

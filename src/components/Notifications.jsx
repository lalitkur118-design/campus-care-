import { useState } from 'react';
import { CheckCheck, Trash2, Inbox } from 'lucide-react';
import { Card, Button, PageHeader, Pagination, Spinner, EmptyState, ErrorNote, FilterSelect, useToast } from '@/components/ui';
import { listNotifications, markNotificationRead, markAllNotificationsRead, deleteNotification } from '@/lib/api';
import { usePagedList } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/utils';
import { notificationTarget } from '@/components/NotificationBell';

export function Notifications({ onOpenComplaint, onNavigate }) {
  const { profile } = useAuth(); const toast = useToast();
  const [filter, setFilter] = useState('');
  const list = usePagedList(listNotifications, { unread: filter === 'unread' ? 'true' : '', limit: 15 }, 'notifications');
  async function open(n) {
    if (!n.isRead) { await markNotificationRead(n._id).catch(() => {}); list.reload(); }
    const target = notificationTarget(n, profile.role);
    if (target.complaint) onOpenComplaint(target.complaint); else if (target.page !== 'notifications') onNavigate(target.page);
  }
  async function readAll() { try { await markAllNotificationsRead(); toast('All notifications marked as read'); list.reload(); } catch (e) { toast(e.message, 'error'); } }
  async function remove(n) { try { await deleteNotification(n._id); list.reload(); } catch (e) { toast(e.message, 'error'); } }
  return (
    <div className="animate-fade-in">
      <PageHeader title="Notifications" subtitle="Your in-app notification history" actions={<><FilterSelect label="All" value={filter} onChange={setFilter} options={[{ value: 'unread', label: 'Unread only' }]} /><Button variant="secondary" onClick={readAll}><CheckCheck className="h-4 w-4" /> Mark all read</Button></>} />
      <ErrorNote>{list.error}</ErrorNote>
      {list.loading && !list.items.length ? <Spinner label="Loading notifications" /> : list.items.length === 0 ? <Card><EmptyState icon={<Inbox className="h-6 w-6" />} title="No notifications" subtitle="Updates about your complaints will appear here." /></Card> : (
        <Card className="divide-y divide-ink-100">
          {list.items.map(n => (
            <div key={n._id} className={`flex items-start gap-3 p-4 ${n.isRead ? '' : 'bg-primary-50/60'}`}>
              <button className="min-w-0 flex-1 text-left" onClick={() => open(n)}>
                <p className="text-sm font-semibold text-ink-900">{!n.isRead && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-primary-600" />}{n.title}</p>
                <p className="mt-0.5 text-sm text-ink-600">{n.message}</p><p className="mt-1 text-xs text-ink-400">{formatDateTime(n.createdAt)}{n.complaintId ? ' · opens complaint' : ''}</p>
              </button>
              <button aria-label="Delete notification" onClick={() => remove(n)} className="rounded-lg p-2 text-ink-400 hover:bg-ink-100 hover:text-danger-600"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </Card>
      )}
      <Pagination pagination={list.pagination} onPage={list.setPage} />
    </div>
  );
}

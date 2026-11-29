import { useEffect, useState, useRef, useCallback } from 'react';
import { Bell, CheckCheck, AlertCircle, Inbox } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { getNotifications, getUnreadCount, markNotificationRead, markAllNotificationsRead } from '@/lib/api';
import { timeAgo } from '@/lib/utils';

// Where a notification leads: its complaint when it has one, otherwise a sensible page for the role.
export function notificationTarget(n, _role) {
  if (n.complaintId) return { complaint: n.complaintId };
  return { page: 'notifications' };
}

export function NotificationBell({ onOpenComplaint, onNavigate }) {
  const { profile } = useAuth();
  const [unread, setUnread] = useState(0); const [open, setOpen] = useState(false); const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false); const [error, setError] = useState(false); const ref = useRef(null);

  const fetchUnread = useCallback(() => { getUnreadCount().then(setUnread).catch(() => {}); }, []);
  useEffect(() => { if (!profile) return undefined; fetchUnread(); const t = setInterval(fetchUnread, 15000); return () => clearInterval(t); }, [profile, fetchUnread]);
  useEffect(() => {
    const outside = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', outside); return () => document.removeEventListener('mousedown', outside);
  }, []);

  async function toggle() {
    if (open) return setOpen(false);
    setOpen(true); setLoading(true); setError(false);
    try { setItems(await getNotifications()); fetchUnread(); } catch { setError(true); } finally { setLoading(false); }
  }
  async function click(n) {
    if (!n.isRead) { markNotificationRead(n._id).catch(() => {}); setItems(list => list.map(x => (x._id === n._id ? { ...x, isRead: true } : x))); setUnread(c => Math.max(0, c - 1)); }
    setOpen(false);
    const target = notificationTarget(n, profile?.role);
    if (target.complaint) onOpenComplaint?.(target.complaint); else onNavigate?.(target.page);
  }
  async function readAll() { try { await markAllNotificationsRead(); setItems(list => list.map(x => ({ ...x, isRead: true }))); setUnread(0); } catch { /* keep list as is */ } }

  return (
    <div className="relative" ref={ref}>
      <button onClick={toggle} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} className="relative rounded-lg p-2 text-ink-600 hover:bg-ink-100">
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger-500 px-1 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-xl border border-ink-200 bg-surface shadow-xl sm:w-96">
          <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3"><h3 className="text-sm font-semibold text-ink-900">Notifications</h3>
            {unread > 0 && <button onClick={readAll} className="flex items-center gap-1 text-xs font-medium text-primary-600 hover:underline"><CheckCheck className="h-3.5 w-3.5" /> Mark all read</button>}</div>
          <div className="max-h-96 overflow-y-auto">
            {loading && <p className="p-6 text-center text-sm text-ink-500">Loading…</p>}
            {error && <p className="flex items-center justify-center gap-2 p-6 text-sm text-danger-600"><AlertCircle className="h-4 w-4" /> Could not load notifications</p>}
            {!loading && !error && items.length === 0 && <div className="flex flex-col items-center p-8 text-ink-400"><Inbox className="mb-2 h-8 w-8" /><p className="text-sm">You are all caught up</p></div>}
            {items.map(n => (
              <button key={n._id} onClick={() => click(n)} className={`block w-full border-b border-ink-100 px-4 py-3 text-left hover:bg-ink-50 ${n.isRead ? '' : 'bg-primary-50/60'}`}>
                <div className="flex items-start gap-2">{!n.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary-600" />}<div className="min-w-0"><p className="truncate text-sm font-medium text-ink-900">{n.title}</p><p className="line-clamp-2 text-xs text-ink-600">{n.message}</p><p className="mt-1 text-[11px] text-ink-400">{timeAgo(n.createdAt)}</p></div></div>
              </button>
            ))}
          </div>
          <button onClick={() => { setOpen(false); onNavigate?.('notifications'); }} className="w-full border-t border-ink-100 px-4 py-2.5 text-center text-xs font-medium text-primary-600 hover:bg-ink-50">View all notifications</button>
        </div>
      )}
    </div>
  );
}

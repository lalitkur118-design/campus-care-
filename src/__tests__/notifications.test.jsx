import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const api = vi.hoisted(() => ({ getNotifications: vi.fn(), getUnreadCount: vi.fn(), markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn() }));
vi.mock('@/lib/api', () => api);
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ profile: { role: 'student' } }) }));
import { NotificationBell, notificationTarget } from '@/components/NotificationBell';

const items = [{ _id: 'n1', title: 'Complaint assigned', message: 'Assigned to Ravi', isRead: false, complaintId: 'c1', createdAt: new Date().toISOString() }, { _id: 'n2', title: 'Old news', message: 'Read already', isRead: true, complaintId: null, createdAt: new Date().toISOString() }];
beforeEach(() => { Object.values(api).forEach(m => m.mockReset()); api.getUnreadCount.mockResolvedValue(1); api.getNotifications.mockResolvedValue(items); api.markNotificationRead.mockResolvedValue({}); api.markAllNotificationsRead.mockResolvedValue({}); });

describe('notification bell', () => {
  it('shows the unread badge and opens the related complaint on click', async () => {
    const onOpenComplaint = vi.fn(); render(<NotificationBell onOpenComplaint={onOpenComplaint} onNavigate={vi.fn()} />);
    expect(await screen.findByText('1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /notifications, 1 unread/i }));
    await userEvent.click(await screen.findByText('Complaint assigned'));
    expect(api.markNotificationRead).toHaveBeenCalledWith('n1'); expect(onOpenComplaint).toHaveBeenCalledWith('c1');
  });
  it('marks everything read and clears the badge', async () => {
    render(<NotificationBell onOpenComplaint={vi.fn()} onNavigate={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    api.getUnreadCount.mockResolvedValue(0);
    await userEvent.click(await screen.findByRole('button', { name: /mark all read/i }));
    await waitFor(() => expect(api.markAllNotificationsRead).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: /mark all read/i })).not.toBeInTheDocument());
  });
  it('routes notifications without a complaint to a page', () => {
    expect(notificationTarget({ complaintId: 'c9' }, 'admin')).toEqual({ complaint: 'c9' });
    expect(notificationTarget({ type: 'account_activated' }, 'student')).toEqual({ page: 'notifications' });
    expect(notificationTarget({ type: 'info' }, 'student')).toEqual({ page: 'notifications' });
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ComplaintList } from '@/components/ComplaintList';

const complaint = (n, extra = {}) => ({ _id: `c${n}`, complaintId: `CC-2026-00000${n}`, title: `Broken fan ${n}`, category: 'Electricity', status: 'SUBMITTED', priority: 'high', createdAt: new Date().toISOString(), ...extra });

describe('complaint list', () => {
  it('renders results with status, overdue flag and opens a complaint', async () => {
    const fetcher = vi.fn().mockResolvedValue({ complaints: [complaint(1, { dueAt: new Date(Date.now() - 86400000).toISOString() })], pagination: { page: 1, pages: 1, total: 1, limit: 10 } });
    const onOpen = vi.fn(); render(<ComplaintList fetcher={fetcher} onOpen={onOpen} />);
    expect(await screen.findByText('Broken fan 1')).toBeInTheDocument(); const card = screen.getByRole('button', { name: /open complaint CC-2026-000001/i }); expect(within(card).getByText('Submitted')).toBeInTheDocument(); expect(within(card).getByText('Overdue')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /open complaint CC-2026-000001/i })); expect(onOpen).toHaveBeenCalledWith('c1');
  });
  it('sends search and filter values to the server and pages through results', async () => {
    const fetcher = vi.fn().mockResolvedValue({ complaints: [complaint(1)], pagination: { page: 1, pages: 3, total: 25, limit: 10 } });
    render(<ComplaintList fetcher={fetcher} onOpen={vi.fn()} />); await screen.findByText('Broken fan 1');
    await userEvent.type(screen.getByLabelText(/search title/i), 'fan');
    await waitFor(() => expect(fetcher).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'fan', page: 1 })));
    await userEvent.selectOptions(screen.getByLabelText('All statuses'), 'RESOLVED');
    await waitFor(() => expect(fetcher).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'RESOLVED', q: 'fan' })));
    await userEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => expect(fetcher).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
  });
  it('shows an empty state and server errors', async () => {
    const empty = vi.fn().mockResolvedValue({ complaints: [], pagination: { page: 1, pages: 1, total: 0, limit: 10 } });
    const { unmount } = render(<ComplaintList fetcher={empty} onOpen={vi.fn()} emptyText="Nothing yet" />); expect(await screen.findByText('Nothing yet')).toBeInTheDocument(); unmount();
    render(<ComplaintList fetcher={vi.fn().mockRejectedValue(new Error('Server exploded'))} onOpen={vi.fn()} />); expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded');
  });
});

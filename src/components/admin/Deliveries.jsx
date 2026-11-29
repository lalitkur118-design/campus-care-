import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Card, Button, Badge, Table, PageHeader, Pagination, FilterSelect, Spinner, ErrorNote, useToast } from '@/components/ui';
import { listDeliveries, retryDeliveries } from '@/lib/api';
import { usePagedList } from '@/lib/hooks';
import { formatDateTime } from '@/lib/utils';

const TONE = { SENT: 'bg-success-50 text-success-700 ring-success-600/20', FAILED: 'bg-danger-50 text-danger-700 ring-danger-600/20', PENDING: 'bg-warning-100 text-warning-700 ring-warning-600/20' };

export function Deliveries() {
  const toast = useToast(); const [status, setStatus] = useState(''); const [channel, setChannel] = useState(''); const [busy, setBusy] = useState(false);
  const list = usePagedList(listDeliveries, { status, channel, limit: 25 }, 'deliveries');
  async function retry() { setBusy(true); try { const r = await retryDeliveries(); toast(`Retried ${r.attempted}: ${r.sent} sent, ${r.failed} still failing`); list.reload(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } }
  const columns = [{ key: 'createdAt', label: 'Created', render: d => <span className="text-xs">{formatDateTime(d.createdAt)}</span> }, { key: 'channel', label: 'Channel', render: d => <span className="uppercase">{d.channel}</span> }, { key: 'to', label: 'To' }, { key: 'subject', label: 'Subject' }, { key: 'status', label: 'Status', render: d => <Badge className={TONE[d.status]}>{d.status.toLowerCase()}</Badge> }, { key: 'attempts', label: 'Attempts' }, { key: 'lastError', label: 'Last error', render: d => <span className="text-xs text-danger-700">{d.lastError}</span> }];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Notification delivery" subtitle="Email and SMS delivery records" actions={<Button onClick={retry} disabled={busy}><RefreshCw className="h-4 w-4" /> {busy ? 'Retrying…' : `Retry failed${list.extra?.failed ? ` (${list.extra.failed})` : ''}`}</Button>} />
      <div className="mb-4 flex gap-2"><FilterSelect label="All statuses" value={status} onChange={setStatus} options={['SENT', 'FAILED', 'PENDING']} /><FilterSelect label="All channels" value={channel} onChange={setChannel} options={['email', 'sms']} /></div>
      <ErrorNote>{list.error}</ErrorNote>
      <Card className="p-2">{list.loading && !list.items.length ? <Spinner /> : <Table columns={columns} rows={list.items} empty="No deliveries recorded yet." />}</Card><Pagination pagination={list.pagination} onPage={list.setPage} />
    </div>
  );
}

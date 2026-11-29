import { useState } from 'react';
import { Card, Table, PageHeader, Pagination, SearchInput, Spinner, ErrorNote } from '@/components/ui';
import { listAuditLogs } from '@/lib/api';
import { usePagedList, useDebounce } from '@/lib/hooks';
import { formatDateTime } from '@/lib/utils';

export function AuditLogs() {
  const [q, setQ] = useState(''); const search = useDebounce(q); const list = usePagedList(listAuditLogs, { q: search, limit: 25 }, 'logs');
  const columns = [{ key: 'createdAt', label: 'When', render: l => <span className="text-xs">{formatDateTime(l.createdAt)}</span> }, { key: 'actorName', label: 'Actor', render: l => `${l.actorName || '—'}${l.actorRole ? ` (${l.actorRole})` : ''}` }, { key: 'action', label: 'Action', render: l => <code className="text-xs">{l.action}</code> }, { key: 'entityType', label: 'Target', render: l => <span className="text-xs">{l.entityType} {l.entityId}</span> }, { key: 'ip', label: 'IP', render: l => <span className="text-xs">{l.ip}</span> }];
  return (
    <div className="animate-fade-in"><PageHeader title="Audit logs" subtitle="Security-relevant actions, newest first" />
      <div className="mb-4"><SearchInput value={q} onChange={setQ} placeholder="Search actor, action or target id" /></div><ErrorNote>{list.error}</ErrorNote>
      <Card className="p-2">{list.loading && !list.items.length ? <Spinner /> : <Table columns={columns} rows={list.items} empty="No audit entries." />}</Card><Pagination pagination={list.pagination} onPage={list.setPage} /></div>
  );
}

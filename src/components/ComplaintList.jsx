import { useState } from 'react';
import { MapPin, Clock, ClipboardList, AlertTriangle } from 'lucide-react';
import { Card, StatusBadge, PriorityBadge, SearchInput, FilterSelect, Pagination, Spinner, EmptyState, ErrorNote } from '@/components/ui';
import { usePagedList, useDebounce } from '@/lib/hooks';
import { CATEGORIES, STATUSES, STATUS_META, formatDate, isOverdue } from '@/lib/utils';

/** Shared, filterable, paginated complaint list used by every role. */
export function ComplaintList({ fetcher, onOpen, showRequester = false, extraFilters = {}, adminFilters = false, hideStatusFilter = false, reloadKey = 0, emptyText = 'No complaints match your filters.' }) {
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [category, setCategory] = useState(''); const [priority, setPriority] = useState(''); const [overdue, setOverdue] = useState('');
  const search = useDebounce(q);
  const list = usePagedList(fetcher, { q: search, status, category, priority, overdue, limit: 10, ...extraFilters }, 'complaints', [reloadKey]);
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Search title, ID, description or location" />
        {!hideStatusFilter && <FilterSelect label="All statuses" value={status} onChange={setStatus} options={STATUSES.map(s => ({ value: s, label: STATUS_META[s].label }))} />}
        <FilterSelect label="All categories" value={category} onChange={setCategory} options={CATEGORIES} />
        <FilterSelect label="Any priority" value={priority} onChange={setPriority} options={[{ value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
        {adminFilters && <FilterSelect label="All" value={overdue} onChange={setOverdue} options={[{ value: 'true', label: 'Overdue only' }]} />}
      </div>
      <ErrorNote>{list.error}</ErrorNote>
      {list.loading && !list.items.length ? <Spinner label="Loading complaints" /> : list.items.length === 0 && !list.error ? (
        <Card><EmptyState icon={<ClipboardList className="h-6 w-6" />} title="Nothing here" subtitle={emptyText} /></Card>
      ) : (
        <div className={`space-y-3 ${list.loading ? 'opacity-60' : ''}`}>
          {list.items.map(c => (
            <Card key={c._id} className="p-4 transition hover:shadow-md">
              <button className="block w-full text-left" onClick={() => onOpen(c._id)} aria-label={`Open complaint ${c.complaintId}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0"><p className="text-xs font-medium text-ink-500">{c.complaintId} · {c.category}{c.department ? ` · ${c.department}` : ''}</p><h3 className="mt-0.5 truncate text-sm font-semibold text-ink-900 md:text-base">{c.title}</h3></div>
                  <div className="flex flex-wrap items-center gap-1.5"><StatusBadge status={c.status} /><PriorityBadge priority={c.priority} />{isOverdue(c) && <span className="inline-flex items-center gap-1 rounded-full bg-danger-50 px-2 py-0.5 text-xs font-medium text-danger-700"><AlertTriangle className="h-3 w-3" /> Overdue</span>}</div>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
                  {c.location && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{c.location}</span>}
                  <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{formatDate(c.createdAt)}</span>
                  {showRequester && c.userId?.name && <span>By {c.userId.name}</span>}
                  {c.assignedTo?.name && <span>Assigned to {c.assignedTo.name}{c.assignment?.status === 'PENDING' ? ' (awaiting response)' : ''}</span>}
                </div>
              </button>
            </Card>
          ))}
        </div>
      )}
      <Pagination pagination={list.pagination} onPage={list.setPage} />
    </div>
  );
}

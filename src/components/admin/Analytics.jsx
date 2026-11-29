import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Card, Button, PageHeader, Spinner, ErrorNote, Table, FilterSelect, inputClass, useToast } from '@/components/ui';
import { getAnalytics, downloadComplaintsCsv } from '@/lib/api';
import { STATUSES, STATUS_META, CATEGORIES } from '@/lib/utils';

function Bars({ title, rows, labelMap = x => x }) {
  const max = Math.max(1, ...rows.map(r => r.count));
  return (
    <Card className="p-4"><h3 className="mb-3 text-sm font-semibold text-ink-800">{title}</h3>
      {rows.length === 0 ? <p className="text-sm text-ink-500">No data yet.</p> : <ul className="space-y-2">{rows.map(r => <li key={r.label} className="text-xs"><div className="mb-0.5 flex justify-between text-ink-600"><span>{labelMap(r.label)}</span><span className="font-medium text-ink-900">{r.count}</span></div><div className="h-2 rounded-full bg-ink-100"><div className="h-2 rounded-full bg-primary-600" style={{ width: `${(r.count / max) * 100}%` }} /></div></li>)}</ul>}
    </Card>
  );
}

export function Analytics() {
  const toast = useToast(); const [data, setData] = useState(null); const [error, setError] = useState(''); const [f, setF] = useState({ from: '', to: '', status: '', category: '' }); const [busy, setBusy] = useState(false);
  useEffect(() => { getAnalytics().then(setData).catch(e => setError(e.message)); }, []);
  async function exportCsv() {
    setBusy(true);
    try { const blob = await downloadComplaintsCsv(f); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `complaints-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(url); toast('Report downloaded'); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  }
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Spinner label="Loading analytics" />;
  const columns = [{ key: 'name', label: 'Staff' }, { key: 'department', label: 'Department' }, { key: 'assigned', label: 'Assigned' }, { key: 'resolved', label: 'Resolved' }];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Analytics and reports" subtitle="Computed from live complaint data" />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[['Avg. resolution time', data.averageResolutionHours != null ? `${data.averageResolutionHours} h` : '—'], ['Avg. rating', data.averageRating != null ? `${data.averageRating} / 5` : '—'], ['Ratings received', data.ratingCount], ['New (30 days)', data.dailyLast30Days.reduce((t, d) => t + d.count, 0)]].map(([l, v]) => <Card key={l} className="p-4"><p className="text-xs uppercase tracking-wide text-ink-500">{l}</p><p className="mt-1 text-2xl font-bold text-ink-900">{v}</p></Card>)}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Bars title="By status" rows={data.byStatus} labelMap={s => STATUS_META[s]?.label || s} /><Bars title="By category" rows={data.byCategory} />
        <Bars title="By priority" rows={data.byPriority} /><Bars title="By department" rows={data.byDepartment} />
        <Bars title="Complaints per day (last 30 days)" rows={data.dailyLast30Days.map(d => ({ label: d.date, count: d.count }))} />
        <Card className="p-4"><h3 className="mb-2 text-sm font-semibold text-ink-800">Staff performance</h3><Table columns={columns} rows={data.staffPerformance} rowKey={r => String(r.staffId)} empty="No assignments yet." /></Card>
      </div>
      <Card className="mt-4 p-4">
        <h3 className="mb-3 text-sm font-semibold text-ink-800">Export complaints (CSV)</h3>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-ink-500">From<input type="date" className={`${inputClass} mt-1`} value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></label>
          <label className="text-xs text-ink-500">To<input type="date" className={`${inputClass} mt-1`} value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></label>
          <FilterSelect label="All statuses" value={f.status} onChange={v => setF({ ...f, status: v })} options={STATUSES.map(s => ({ value: s, label: STATUS_META[s].label }))} />
          <FilterSelect label="All categories" value={f.category} onChange={v => setF({ ...f, category: v })} options={CATEGORIES} />
          <Button onClick={exportCsv} disabled={busy}><Download className="h-4 w-4" /> {busy ? 'Preparing…' : 'Download'}</Button>
        </div>
      </Card>
    </div>
  );
}

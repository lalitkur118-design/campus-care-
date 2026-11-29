import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Card, Button, Field, Table, Badge, PageHeader, Spinner, ErrorNote, inputClass, useToast } from '@/components/ui';
import { getDepartments, createDepartment, updateDepartment } from '@/lib/api';

export function Departments() {
  const toast = useToast(); const [items, setItems] = useState(null); const [name, setName] = useState(''); const [description, setDescription] = useState(''); const [error, setError] = useState('');
  const load = useCallback(() => getDepartments(true).then(setItems).catch(e => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function add(e) { e.preventDefault(); setError(''); try { await createDepartment({ name, description }); setName(''); setDescription(''); toast('Department added'); load(); } catch (err) { setError(err.message); } }
  async function toggle(d) { try { await updateDepartment(d._id, { isActive: !d.isActive }); load(); } catch (err) { toast(err.message, 'error'); } }
  const columns = [{ key: 'name', label: 'Department', render: d => <span className="font-medium">{d.name}</span> }, { key: 'description', label: 'Description' }, { key: 'isActive', label: 'Status', render: d => <Badge className={d.isActive ? 'bg-success-50 text-success-700 ring-success-600/20' : 'bg-ink-100 text-ink-600 ring-ink-500/20'}>{d.isActive ? 'Active' : 'Inactive'}</Badge> }, { key: 'a', label: '', render: d => <Button size="sm" variant="secondary" onClick={() => toggle(d)}>{d.isActive ? 'Deactivate' : 'Activate'}</Button> }];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Departments" subtitle="Used on complaint forms and staff profiles" />
      <Card className="mb-4 p-4"><form onSubmit={add} className="flex flex-wrap items-end gap-3"><Field label="Name" required><input className={inputClass} value={name} onChange={e => setName(e.target.value)} /></Field><div className="min-w-48 flex-1"><Field label="Description"><input className={inputClass} value={description} onChange={e => setDescription(e.target.value)} /></Field></div><Button type="submit" disabled={name.trim().length < 2}><Plus className="h-4 w-4" /> Add</Button></form><div className="mt-2"><ErrorNote>{error}</ErrorNote></div></Card>
      <Card className="p-2">{!items ? <Spinner /> : <Table columns={columns} rows={items} />}</Card>
    </div>
  );
}

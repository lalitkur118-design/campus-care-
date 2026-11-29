import { useState } from 'react';
import { Plus, Pencil, Trash2, Star } from 'lucide-react';
import { Card, Button, Modal, Field, Table, Badge, PageHeader, Pagination, SearchInput, Spinner, ErrorNote, CredentialsModal, inputClass, useToast } from '@/components/ui';
import { listStaff, createStaff, updateStaff, setStaffStatus, deleteStaff, getDepartments } from '@/lib/api';
import { usePagedList, useDebounce } from '@/lib/hooks';
import { useEffect } from 'react';

const blank = { name: '', email: '', phone: '', department: '', designation: '', specialization: '' };

export function StaffAdmin() {
  const toast = useToast(); const [q, setQ] = useState(''); const search = useDebounce(q);
  const [editing, setEditing] = useState(null); const [form, setForm] = useState(blank); const [error, setError] = useState(''); const [credentials, setCredentials] = useState(null); const [confirm, setConfirm] = useState(null); const [departments, setDepartments] = useState([]);
  const list = usePagedList(listStaff, { search, limit: 15 }, 'staff');
  useEffect(() => { getDepartments().then(setDepartments).catch(() => {}); }, []);
  const set = k => e => setForm({ ...form, [k]: e.target.value });
  const open = s => { setError(''); setEditing(s || 'new'); setForm(s ? { name: s.name, email: s.email, phone: s.phone || '', department: s.department || '', designation: s.designation || '', specialization: s.specialization || '' } : blank); };

  async function save(e) {
    e.preventDefault(); setError('');
    try {
      if (editing === 'new') { const res = await createStaff(form); if (res.credentials) setCredentials(res.credentials); toast('Staff member added'); }
      else { const { email, ...rest } = form; void email; await updateStaff(editing.id, { ...rest, email: form.email }); toast('Staff updated'); }
      setEditing(null); list.reload();
    } catch (err) { setError(err.message); }
  }
  async function toggle(s) { try { await setStaffStatus(s.id, !s.isActive); list.reload(); } catch (e) { toast(e.message, 'error'); } }
  async function remove() { try { await deleteStaff(confirm.id); toast('Staff member removed'); list.reload(); } catch (e) { toast(e.message, 'error'); } finally { setConfirm(null); } }

  const columns = [
    { key: 'name', label: 'Name', render: s => <div><p className="font-medium">{s.name}</p><p className="text-xs text-ink-500">{s.email}</p></div> },
    { key: 'department', label: 'Department', render: s => <div><p>{s.department || '—'}</p><p className="text-xs text-ink-500">{s.designation}</p></div> },
    { key: 'assignedComplaints', label: 'Active work' },
    { key: 'averageRating', label: 'Rating', render: s => s.averageRating ? <span className="flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-warning-500 text-warning-500" />{s.averageRating}</span> : '—' },
    { key: 'isActive', label: 'Status', render: s => <Badge className={s.isActive ? 'bg-success-50 text-success-700 ring-success-600/20' : 'bg-ink-100 text-ink-600 ring-ink-500/20'}>{s.isActive ? 'Active' : 'Inactive'}</Badge> },
    { key: 'actions', label: '', render: s => <div className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => toggle(s)}>{s.isActive ? 'Deactivate' : 'Activate'}</Button><Button size="sm" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => open(s)}><Pencil className="h-4 w-4" /></Button><Button size="sm" variant="ghost" aria-label={`Remove ${s.name}`} onClick={() => setConfirm(s)}><Trash2 className="h-4 w-4" /></Button></div> }
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Staff" subtitle="Staff who can be assigned complaints" actions={<Button onClick={() => open()}><Plus className="h-4 w-4" /> Add staff</Button>} />
      <div className="mb-4"><SearchInput value={q} onChange={setQ} placeholder="Search name, email or department" /></div>
      <ErrorNote>{list.error}</ErrorNote>
      <Card className="p-2">{list.loading && !list.items.length ? <Spinner /> : <Table columns={columns} rows={list.items} rowKey={s => s.id} empty="No staff yet. Add a staff member to start assigning complaints." />}</Card>
      <Pagination pagination={list.pagination} onPage={list.setPage} />
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add staff member' : 'Edit staff member'}>
        <form onSubmit={save} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required><input className={inputClass} value={form.name} onChange={set('name')} /></Field>
            <Field label="Email" required><input type="email" className={inputClass} value={form.email} onChange={set('email')} /></Field>
            <Field label="Mobile (for SMS)"><input className={inputClass} value={form.phone} onChange={set('phone')} /></Field>
            <Field label="Department"><select className={inputClass} value={form.department} onChange={set('department')}><option value="">—</option>{departments.map(d => <option key={d._id}>{d.name}</option>)}</select></Field>
            <Field label="Designation"><input className={inputClass} value={form.designation} onChange={set('designation')} /></Field>
            <Field label="Specialization"><input className={inputClass} value={form.specialization} onChange={set('specialization')} /></Field>
          </div>
          {editing === 'new' && <p className="text-xs text-ink-500">A login account is created automatically. The temporary password is shown once after saving.</p>}
          <ErrorNote>{error}</ErrorNote><div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit">Save</Button></div>
        </form>
      </Modal>
      <Modal open={Boolean(confirm)} onClose={() => setConfirm(null)} title="Remove staff member" maxWidth="max-w-sm">
        <p className="text-sm text-ink-600">{confirm?.name} will be deactivated. Past assignments and ratings are kept. Active complaints must be reassigned first.</p>
        <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button><Button variant="danger" onClick={remove}>Remove</Button></div>
      </Modal>
      <CredentialsModal credentials={credentials} onClose={() => setCredentials(null)} />
    </div>
  );
}

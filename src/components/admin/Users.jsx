import { useState } from 'react';
import { Plus, KeyRound, Trash2 } from 'lucide-react';
import { Card, Button, Modal, Field, Table, Badge, PageHeader, Pagination, SearchInput, FilterSelect, Spinner, ErrorNote, CredentialsModal, inputClass, useToast } from '@/components/ui';
import { listUsers, createUser, setUserStatus, resetUserPassword, deleteUser } from '@/lib/api';
import { usePagedList, useDebounce } from '@/lib/hooks';
import { passwordProblem } from '@/lib/utils';

const randomPassword = () => `Cc${Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('')}9A`;

export function Users() {
  const toast = useToast(); const [q, setQ] = useState(''); const search = useDebounce(q); const [role, setRole] = useState(''); const [active, setActive] = useState('');
  const [creating, setCreating] = useState(false); const [credentials, setCredentials] = useState(null); const [confirm, setConfirm] = useState(null);
  const empty = { name: '', collegeId: '', email: '', username: '', mobile: '', role: 'faculty', department: '', temporaryPassword: randomPassword() };
  const [form, setForm] = useState(empty); const [error, setError] = useState('');
  const list = usePagedList(listUsers, { search, role, active, limit: 15 }, 'users');
  const set = k => e => setForm({ ...form, [k]: e.target.value });

  async function create(e) {
    e.preventDefault(); setError('');
    const problem = passwordProblem(form.temporaryPassword); if (problem) return setError(problem);
    try { const res = await createUser(form); setCredentials(res.credentials); setCreating(false); setForm({ ...empty, temporaryPassword: randomPassword() }); list.reload(); }
    catch (err) { setError(err.message); }
  }
  async function toggle(u) { try { await setUserStatus(u._id, !u.isActive); list.reload(); } catch (e) { toast(e.message, 'error'); } }
  async function reset(u) { const pw = randomPassword(); try { const res = await resetUserPassword(u._id, pw); setCredentials(res.credentials); } catch (e) { toast(e.message, 'error'); } }
  async function remove() { try { await deleteUser(confirm._id); toast('User removed'); setConfirm(null); list.reload(); } catch (e) { toast(e.message, 'error'); setConfirm(null); } }

  const columns = [
    { key: 'name', label: 'Name', render: u => <div><p className="font-medium">{u.name}</p><p className="text-xs text-ink-500">{u.email}</p></div> },
    { key: 'role', label: 'Role', render: u => <Badge className="bg-primary-50 text-primary-700 ring-primary-600/20 capitalize">{u.role}</Badge> },
    { key: 'collegeId', label: 'ID', render: u => <span className="font-mono text-xs">{u.rollNumber || u.collegeId}</span> },
    { key: 'department', label: 'Dept / branch' },
    { key: 'isActive', label: 'Status', render: u => <Badge className={u.isActive ? 'bg-success-50 text-success-700 ring-success-600/20' : 'bg-ink-100 text-ink-600 ring-ink-500/20'}>{u.isActive ? 'Active' : 'Inactive'}</Badge> },
    { key: 'actions', label: '', render: u => u.role !== 'admin' && <div className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => toggle(u)}>{u.isActive ? 'Deactivate' : 'Activate'}</Button><Button size="sm" variant="ghost" aria-label={`Reset password for ${u.name}`} onClick={() => reset(u)}><KeyRound className="h-4 w-4" /></Button><Button size="sm" variant="ghost" aria-label={`Remove ${u.name}`} onClick={() => setConfirm(u)}><Trash2 className="h-4 w-4" /></Button></div> }
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Users" subtitle="Students, faculty and staff accounts" actions={<Button onClick={() => { setError(''); setCreating(true); }}><Plus className="h-4 w-4" /> Add user</Button>} />
      <div className="mb-4 flex flex-wrap gap-2"><SearchInput value={q} onChange={setQ} placeholder="Search name, email, username or ID" /><FilterSelect label="All roles" value={role} onChange={setRole} options={['student', 'faculty', 'staff', 'admin']} /><FilterSelect label="Any status" value={active} onChange={setActive} options={[{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }]} /></div>
      <ErrorNote>{list.error}</ErrorNote>
      <Card className="p-2">{list.loading && !list.items.length ? <Spinner /> : <Table columns={columns} rows={list.items} empty="No users found." />}</Card>
      <Pagination pagination={list.pagination} onPage={list.setPage} />
      <Modal open={creating} onClose={() => setCreating(false)} title="Add user">
        <form onSubmit={create} className="space-y-3">
          <Field label="Full name" required><input className={inputClass} value={form.name} onChange={set('name')} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Role" required><select className={inputClass} value={form.role} onChange={set('role')}><option value="faculty">Faculty</option><option value="student">Student</option><option value="staff">Staff</option></select></Field>
            <Field label="College / employee ID" required><input className={inputClass} value={form.collegeId} onChange={set('collegeId')} /></Field>
            <Field label="Email" required><input type="email" className={inputClass} value={form.email} onChange={set('email')} /></Field>
            <Field label="Username" required><input className={inputClass} value={form.username} onChange={set('username')} /></Field>
            <Field label="Mobile"><input className={inputClass} value={form.mobile} onChange={set('mobile')} /></Field>
            <Field label="Department"><input className={inputClass} value={form.department} onChange={set('department')} /></Field>
          </div>
          <Field label="Temporary password" required><input className={`${inputClass} font-mono`} value={form.temporaryPassword} onChange={set('temporaryPassword')} /></Field>
          <ErrorNote>{error}</ErrorNote><div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setCreating(false)}>Cancel</Button><Button type="submit">Create user</Button></div>
        </form>
      </Modal>
      <Modal open={Boolean(confirm)} onClose={() => setConfirm(null)} title="Remove user" maxWidth="max-w-sm">
        <p className="text-sm text-ink-600">{confirm?.name} will be deactivated and hidden. Their complaints and history are kept.</p>
        <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button><Button variant="danger" onClick={remove}>Remove</Button></div>
      </Modal>
      <CredentialsModal credentials={credentials} onClose={() => setCredentials(null)} />
    </div>
  );
}

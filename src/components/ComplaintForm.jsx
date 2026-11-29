import { useEffect, useState } from 'react';
import { Send, ImagePlus, X } from 'lucide-react';
import { Card, Button, Field, inputClass, ErrorNote, PageHeader, useToast } from '@/components/ui';
import { createComplaint, getDepartments } from '@/lib/api';
import { CATEGORIES, LOCATIONS } from '@/lib/utils';

const MAX_FILES = 4; const MAX_BYTES = 5 * 1024 * 1024; const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function ImagePicker({ files, setFiles, error, setError }) {
  function add(list) {
    const next = [...files];
    for (const f of list) {
      if (!TYPES.includes(f.type)) return setError('Only JPEG, PNG or WebP images are allowed.');
      if (f.size > MAX_BYTES) return setError('Each image must be 5 MB or smaller.');
      if (next.length >= MAX_FILES) return setError(`You can attach up to ${MAX_FILES} images.`);
      next.push(f);
    }
    setError(''); setFiles(next);
  }
  return (
    <div>
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-ink-300 px-4 py-3 text-sm text-ink-600 hover:bg-ink-50">
        <ImagePlus className="h-4 w-4" /> Attach images (up to {MAX_FILES}, 5 MB each)
        <input type="file" accept={TYPES.join(',')} multiple className="sr-only" onChange={e => { add([...e.target.files]); e.target.value = ''; }} />
      </label>
      {files.length > 0 && <ul className="mt-2 flex flex-wrap gap-2">{files.map((f, i) => <li key={`${f.name}${i}`} className="flex items-center gap-1 rounded-full bg-ink-100 px-3 py-1 text-xs text-ink-700">{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button></li>)}</ul>}
      <div className="mt-2"><ErrorNote>{error}</ErrorNote></div>
    </div>
  );
}

export function ComplaintForm({ presetCategory = '', onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ title: '', category: presetCategory, department: '', location: '', description: '', priority: 'medium' });
  const [files, setFiles] = useState([]); const [fileError, setFileError] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [departments, setDepartments] = useState([]);
  useEffect(() => { getDepartments().then(setDepartments).catch(() => {}); }, []);
  const set = key => e => setForm({ ...form, [key]: e.target.value });
  async function submit(e) {
    e.preventDefault(); setError('');
    if (form.title.trim().length < 4) return setError('Give the complaint a title of at least 4 characters.');
    if (!form.category) return setError('Choose a category.');
    if (form.description.trim().length < 10) return setError('Describe the issue in at least 10 characters.');
    setBusy(true);
    try { const c = await createComplaint({ ...form, title: form.title.trim(), description: form.description.trim() }, files); toast(`Complaint ${c.complaintId} submitted`); onCreated?.(c); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <div className="animate-fade-in">
      <PageHeader title="New complaint" subtitle="Tell us what is wrong and where. You will be notified at every step." />
      <Card className="p-5 md:p-6">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Complaint title" required><input className={inputClass} maxLength={160} value={form.title} onChange={set('title')} placeholder="Briefly describe the issue" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" required><select className={inputClass} value={form.category} onChange={set('category')}><option value="">Select…</option>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Department"><select className={inputClass} value={form.department} onChange={set('department')}><option value="">Not sure / any</option>{departments.map(d => <option key={d._id}>{d.name}</option>)}</select></Field>
            <Field label="Location"><input list="cc-locations" className={inputClass} value={form.location} onChange={set('location')} placeholder="Block, room or area" /><datalist id="cc-locations">{LOCATIONS.map(l => <option key={l} value={l} />)}</datalist></Field>
            <Field label="Priority"><select className={inputClass} value={form.priority} onChange={set('priority')}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High (safety or urgent)</option></select></Field>
          </div>
          <Field label="Description" required><textarea className={`${inputClass} min-h-32`} maxLength={5000} value={form.description} onChange={set('description')} placeholder="What happened, since when, and how it affects you" /></Field>
          <ImagePicker files={files} setFiles={setFiles} error={fileError} setError={setFileError} />
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" disabled={busy}><Send className="h-4 w-4" /> {busy ? 'Submitting…' : 'Submit complaint'}</Button>
        </form>
      </Card>
    </div>
  );
}

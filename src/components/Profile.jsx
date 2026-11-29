import { useState } from 'react';
import { Card, Button, Field, inputClass, PageHeader, ErrorNote, useToast } from '@/components/ui';
import { PasswordInput } from '@/components/AuthModal';
import { useAuth } from '@/lib/auth';
import { passwordProblem, validMobile } from '@/lib/utils';

export function Profile() {
  const { profile, saveProfile, updatePassword } = useAuth(); const toast = useToast();
  const [form, setForm] = useState({ name: profile.name, mobile: profile.mobile || '', hostel: profile.hostel || '' }); const [error, setError] = useState('');
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' }); const [pwError, setPwError] = useState('');
  async function save(e) {
    e.preventDefault(); setError('');
    if (form.name.trim().length < 2) return setError('Enter your name.');
    if (form.mobile && !validMobile(form.mobile)) return setError('Enter a valid 10-digit mobile number.');
    const res = await saveProfile({ name: form.name.trim(), mobile: form.mobile || undefined, hostel: form.hostel }); if (res.error) setError(res.error); else toast('Profile updated');
  }
  async function changePw(e) {
    e.preventDefault(); setPwError('');
    const problem = passwordProblem(pw.next); if (problem) return setPwError(problem); if (pw.next !== pw.confirm) return setPwError('Passwords do not match.');
    const res = await updatePassword(pw.next, pw.current); if (res.error) setPwError(res.error); else { toast('Password changed'); setPw({ current: '', next: '', confirm: '' }); }
  }
  const read = [['Role', profile.role], ['Email', profile.email], ['Username', profile.username], ['Roll no. / ID', profile.rollNumber || profile.collegeId], ['Department / branch', profile.department], ['Year', profile.year]].filter(([, v]) => v);
  return (
    <div className="animate-fade-in">
      <PageHeader title="My profile" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5"><dl className="mb-4 grid grid-cols-2 gap-3 text-sm">{read.map(([k, v]) => <div key={k}><dt className="text-xs text-ink-500">{k}</dt><dd className="font-medium capitalize-first text-ink-900 break-words">{v}</dd></div>)}</dl>
          <form onSubmit={save} className="space-y-3"><Field label="Full name"><input className={inputClass} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field><Field label="Mobile number (used for SMS alerts)"><input className={inputClass} value={form.mobile} onChange={e => setForm({ ...form, mobile: e.target.value })} /></Field>{(profile.role === 'student' || profile.role === 'faculty') && <Field label="Hostel"><input className={inputClass} value={form.hostel} onChange={e => setForm({ ...form, hostel: e.target.value })} /></Field>}<ErrorNote>{error}</ErrorNote><Button type="submit">Save profile</Button></form></Card>
        <Card className="p-5"><h2 className="mb-3 text-sm font-semibold text-ink-900">Change password</h2><form onSubmit={changePw} className="space-y-3"><PasswordInput label="Current password" value={pw.current} onChange={v => setPw({ ...pw, current: v })} /><PasswordInput label="New password" autoComplete="new-password" value={pw.next} onChange={v => setPw({ ...pw, next: v })} /><PasswordInput label="Confirm new password" autoComplete="new-password" value={pw.confirm} onChange={v => setPw({ ...pw, confirm: v })} /><ErrorNote>{pwError}</ErrorNote><Button type="submit">Change password</Button></form></Card>
      </div>
    </div>
  );
}

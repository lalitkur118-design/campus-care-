import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import { Navbar } from '@/components/Navbar';
import { AuthModal } from '@/components/AuthModal';
import { AppShell, navFor } from '@/components/AppShell';
import { Home } from '@/components/Home';

import { Button, ToastProvider, ErrorNote } from '@/components/ui';
import { PasswordInput } from '@/components/AuthModal';
import { passwordProblem } from '@/lib/utils';
import { Check, KeyRound } from 'lucide-react';

// Signed-in pages are split into separate chunks so the public landing page stays small.
const Dashboard = lazy(() => import('@/components/Dashboard').then(m => ({ default: m.Dashboard })));
const MyComplaints = lazy(() => import('@/components/Dashboard').then(m => ({ default: m.MyComplaints })));
const AdminOverview = lazy(() => import('@/components/Admin').then(m => ({ default: m.AdminOverview })));
const AdminComplaints = lazy(() => import('@/components/Admin').then(m => ({ default: m.AdminComplaints })));
const StaffDashboard = lazy(() => import('@/components/StaffDashboard').then(m => ({ default: m.StaffDashboard })));
const ComplaintDetail = lazy(() => import('@/components/ComplaintDetail').then(m => ({ default: m.ComplaintDetail })));
const ComplaintForm = lazy(() => import('@/components/ComplaintForm').then(m => ({ default: m.ComplaintForm })));
const Notifications = lazy(() => import('@/components/Notifications').then(m => ({ default: m.Notifications })));
const Profile = lazy(() => import('@/components/Profile').then(m => ({ default: m.Profile })));
const Registrations = lazy(() => import('@/components/admin/Registrations').then(m => ({ default: m.Registrations })));
const Users = lazy(() => import('@/components/admin/Users').then(m => ({ default: m.Users })));
const StaffAdmin = lazy(() => import('@/components/admin/StaffAdmin').then(m => ({ default: m.StaffAdmin })));
const Departments = lazy(() => import('@/components/admin/Departments').then(m => ({ default: m.Departments })));
const Analytics = lazy(() => import('@/components/admin/Analytics').then(m => ({ default: m.Analytics })));
const AuditLogs = lazy(() => import('@/components/admin/AuditLogs').then(m => ({ default: m.AuditLogs })));
const Deliveries = lazy(() => import('@/components/admin/Deliveries').then(m => ({ default: m.Deliveries })));
const PageSpinner = () => <div className="flex justify-center py-16"><div className="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-primary-600" role="status" aria-label="Loading page" /></div>;

function FirstLoginScreen() {
  const { updatePassword, signOut } = useAuth();
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setError('');
    const problem = passwordProblem(password); if (problem) return setError(problem); if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true); const result = await updatePassword(password); setBusy(false); if (result.error) setError(result.error);
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-50 px-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-2xl bg-surface p-8 shadow-sm">
        <KeyRound className="mx-auto h-12 w-12 text-primary-600" /><h1 className="text-center text-xl font-bold text-ink-900">Create your new password</h1>
        <p className="text-center text-sm text-ink-500">Your administrator gave you a temporary password. Set a private one to continue.</p>
        <PasswordInput label="New password" autoComplete="new-password" value={password} onChange={setPassword} /><PasswordInput label="Confirm new password" autoComplete="new-password" value={confirm} onChange={setConfirm} />
        <ErrorNote>{error}</ErrorNote><Button type="submit" className="w-full" disabled={busy}><Check className="h-4 w-4" /> {busy ? 'Updating…' : 'Set new password'}</Button>
        <button type="button" onClick={signOut} className="w-full text-sm text-ink-500 hover:text-ink-700">Logout</button>
      </form>
    </div>
  );
}

function SignedIn({ pendingComplaint, clearPending }) {
  const { profile } = useAuth();
  const [page, setPage] = useState('dashboard'); const [viewing, setViewing] = useState(pendingComplaint); const [reloadKey, setReloadKey] = useState(0);
  const allowed = useMemo(() => navFor(profile.role).map(([id]) => id), [profile.role]);
  useEffect(() => { if (pendingComplaint) clearPending(); }, [pendingComplaint, clearPending]);
  const navigate = id => { setPage(allowed.includes(id) ? id : 'dashboard'); window.scrollTo(0, 0); };
  const changed = () => setReloadKey(k => k + 1);
  const { role } = profile;
  const view = {
    dashboard: role === 'admin' ? <AdminOverview onNavigate={navigate} /> : role === 'staff' ? <StaffDashboard onOpenComplaint={setViewing} reloadKey={reloadKey} /> : <Dashboard onNavigate={navigate} onOpenComplaint={setViewing} reloadKey={reloadKey} />,
    new: <ComplaintForm onCreated={c => { changed(); setPage('complaints'); setViewing(c._id); }} />,
    complaints: role === 'admin' ? <AdminComplaints onOpenComplaint={setViewing} reloadKey={reloadKey} /> : <MyComplaints onOpenComplaint={setViewing} reloadKey={reloadKey} />,
    assignments: <StaffDashboard mode="assignments" onOpenComplaint={setViewing} reloadKey={reloadKey} />,
    notifications: <Notifications onOpenComplaint={setViewing} onNavigate={navigate} />,
    profile: <Profile />, registrations: <Registrations />, users: <Users />, staff: <StaffAdmin />, departments: <Departments />, analytics: <Analytics />, audit: <AuditLogs />, deliveries: <Deliveries />
  }[page];
  return (
    <AppShell page={page} onNavigate={navigate} onOpenComplaint={setViewing}>
      <Suspense fallback={<PageSpinner />}>
        {view}
        {viewing && <ComplaintDetail complaintId={viewing} onClose={() => setViewing(null)} onChanged={changed} />}
      </Suspense>
    </AppShell>
  );
}

function AppContent() {
  const { loading, profile, mustChangePassword } = useAuth();
  const [page, setPage] = useState('home'); const [authMode, setAuthMode] = useState(null);
  const [pendingComplaint, setPendingComplaint] = useState(() => new URLSearchParams(window.location.search).get('complaint'));
  const clearPending = () => { setPendingComplaint(null); window.history.replaceState({}, '', window.location.pathname); };

  useEffect(() => { if (pendingComplaint && !loading && !profile) setAuthMode('login'); }, [pendingComplaint, loading, profile]);
  if (loading) return <div className="flex h-screen items-center justify-center"><div className="h-10 w-10 animate-spin rounded-full border-2 border-ink-200 border-t-primary-600" role="status" aria-label="Loading" /></div>;
  if (profile && mustChangePassword) return <FirstLoginScreen />;
  if (profile) return <SignedIn pendingComplaint={pendingComplaint} clearPending={clearPending} />;

  const navigate = next => { setPage(next); window.scrollTo(0, 0); };
  return (
    <div className="min-h-screen bg-ink-50">
      <Navbar current={page} onNavigate={navigate} onLogin={() => setAuthMode('login')} onRegister={() => setAuthMode('register')} />
     <main>
        <Home onNavigate={navigate} onLogin={() => setAuthMode('login')} />
     </main>
      <AuthModal open={Boolean(authMode)} initialMode={authMode || 'login'} onClose={() => setAuthMode(null)} />
    </div>
  );
}

export default function App() { return <AuthProvider><ToastProvider><AppContent /></ToastProvider></AuthProvider>; }

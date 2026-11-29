import { useState } from 'react';
import { GraduationCap, LayoutDashboard, FilePlus2, ClipboardList, Bell, UserCircle, Users, Wrench, UserCheck, Building2, BarChart3, ScrollText, Mail, LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { NotificationBell } from '@/components/NotificationBell';
import { ThemeToggle } from '@/components/Navbar';
import { initials, avatarColor } from '@/lib/utils';

const NAV = {
  student: [['dashboard', 'Dashboard', LayoutDashboard], ['new', 'New complaint', FilePlus2], ['complaints', 'My complaints', ClipboardList], ['notifications', 'Notifications', Bell], ['profile', 'Profile', UserCircle]],
  faculty: [['dashboard', 'Dashboard', LayoutDashboard], ['new', 'New complaint', FilePlus2], ['complaints', 'My complaints', ClipboardList], ['notifications', 'Notifications', Bell], ['profile', 'Profile', UserCircle]],
  staff: [['dashboard', 'Dashboard', LayoutDashboard], ['assignments', 'My assignments', ClipboardList], ['notifications', 'Notifications', Bell], ['profile', 'Profile', UserCircle]],
  admin: [['dashboard', 'Overview', LayoutDashboard], ['complaints', 'Complaints', ClipboardList], ['registrations', 'Registrations', UserCheck], ['users', 'Users', Users], ['staff', 'Staff', Wrench], ['departments', 'Departments', Building2], ['analytics', 'Analytics & reports', BarChart3], ['audit', 'Audit logs', ScrollText], ['deliveries', 'Email & SMS delivery', Mail], ['notifications', 'Notifications', Bell], ['profile', 'Profile', UserCircle]]
};
export const navFor = role => NAV[role] || NAV.student;

export function AppShell({ page, onNavigate, onOpenComplaint, children }) {
  const { profile, signOut } = useAuth(); const [open, setOpen] = useState(false);
  const items = navFor(profile.role);
  const go = id => { onNavigate(id); setOpen(false); };
  const sidebar = (
    <nav aria-label="Primary" className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-5 py-4 text-lg font-bold text-primary-600"><GraduationCap className="h-6 w-6" /> Campus Care</div>
      <ul className="flex-1 space-y-1 overflow-y-auto px-3 pb-3">
        {items.map(([id, label, Icon]) => (
          <li key={id}><button onClick={() => go(id)} aria-current={page === id ? 'page' : undefined} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${page === id ? 'bg-primary-600 text-white' : 'text-ink-600 hover:bg-ink-100'}`}><Icon className="h-4 w-4 shrink-0" /> {label}</button></li>
        ))}
      </ul>
      <div className="border-t border-ink-100 p-3">
        <div className="mb-2 flex items-center gap-3 px-2"><span className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold ${avatarColor(profile.name)}`}>{initials(profile.name)}</span><div className="min-w-0"><p className="truncate text-sm font-medium text-ink-900">{profile.name}</p><p className="text-xs capitalize text-ink-500">{profile.role}</p></div></div>
        <button onClick={signOut} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-ink-600 hover:bg-ink-100"><LogOut className="h-4 w-4" /> Logout</button>
      </div>
    </nav>
  );
  return (
    <div className="min-h-screen bg-ink-50 lg:flex">
      <aside className="hidden w-64 shrink-0 border-r border-ink-200 bg-surface lg:sticky lg:top-0 lg:block lg:h-screen">{sidebar}</aside>
      {open && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-ink-950/50" onClick={() => setOpen(false)} /><aside className="relative h-full w-72 max-w-[85vw] bg-surface shadow-xl">{sidebar}</aside></div>}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-ink-200 bg-surface/95 px-4 py-2.5 backdrop-blur md:px-8">
          <button aria-label={open ? 'Close menu' : 'Open menu'} className="rounded-lg p-2 text-ink-600 hover:bg-ink-100 lg:hidden" onClick={() => setOpen(!open)}>{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
          <div className="hidden lg:block" />
          <div className="flex items-center gap-1"><ThemeToggle /><NotificationBell onOpenComplaint={onOpenComplaint} onNavigate={onNavigate} /></div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}

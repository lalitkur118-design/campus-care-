import { useState } from 'react';
import { GraduationCap, Menu, X, Sun, Moon } from 'lucide-react';
import { Button } from '@/components/ui';
import { useTheme } from '@/lib/theme';

export function ThemeToggle({ className = '' }) {
  const { dark, toggle } = useTheme();
  return <button type="button" onClick={toggle} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} className={`rounded-lg p-2 text-ink-600 hover:bg-ink-100 ${className}`}>{dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>;
}

// Public (logged-out) navigation. Signed-in users get the sidebar layout in AppShell.
export function Navbar({ current, onNavigate, onLogin, onRegister }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const navItems = [];
  const go = id => { onNavigate(id); setMobileOpen(false); };
  return (
    <nav className="sticky top-0 z-50 flex items-center justify-between bg-surface px-4 py-3 shadow-sm md:px-8" aria-label="Main">
      <button onClick={() => go('home')} className="flex items-center gap-2 text-lg font-bold text-primary-600"><GraduationCap className="h-6 w-6" /> Campus Care</button>
      <div className="hidden items-center gap-1 lg:flex">{navItems.map(item => <button key={item.id} onClick={() => go(item.id)} className={`rounded-full px-4 py-2 text-sm font-medium transition-all ${current === item.id ? 'bg-primary-600 text-white' : 'text-ink-600 hover:bg-primary-50 hover:text-primary-600'}`}>{item.label}</button>)}</div>
      <div className="hidden items-center gap-2 lg:flex"><ThemeToggle /><Button size="sm" variant="secondary" onClick={onRegister}>Register</Button><Button size="sm" onClick={onLogin}>Login</Button></div>
      <div className="flex items-center gap-1 lg:hidden"><ThemeToggle /><button aria-label="Menu" className="rounded-lg p-2 text-ink-600 hover:bg-ink-100" onClick={() => setMobileOpen(!mobileOpen)}>{mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button></div>
      {mobileOpen && (
        <div className="absolute left-0 right-0 top-full flex flex-col gap-1 border-b border-ink-200 bg-surface p-4 shadow-lg lg:hidden">
          {navItems.map(item => <button key={item.id} onClick={() => go(item.id)} className={`rounded-lg px-4 py-2.5 text-left text-sm font-medium ${current === item.id ? 'bg-primary-600 text-white' : 'text-ink-600 hover:bg-ink-100'}`}>{item.label}</button>)}
          <div className="mt-2 flex gap-2"><Button size="sm" className="flex-1" onClick={() => { setMobileOpen(false); onLogin(); }}>Login</Button><Button size="sm" variant="secondary" className="flex-1" onClick={() => { setMobileOpen(false); onRegister(); }}>Register</Button></div>
        </div>
      )}
    </nav>
  );
}

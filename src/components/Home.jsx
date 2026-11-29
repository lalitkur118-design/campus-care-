import { Button } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { SERVICE_META } from '@/lib/utils';
import { ArrowRight, ShieldCheck, Clock, Users, Bell, Brain, Route, Activity } from 'lucide-react';

export function Home({ onNavigate, onLogin }) {
  const { profile } = useAuth();
  const services = ['water', 'food', 'electricity', 'maintenance'];

  return (
    <div className="animate-fade-in">
      <section className="relative overflow-hidden bg-gradient-to-br from-primary-600 via-cyan-500 to-cyan-600 px-6 py-20 text-center text-white md:py-28">
        <div className="absolute inset-0 opacity-10" style={{ backgroundImage: 'radial-gradient(circle at 20% 50%, white 1px, transparent 1px)', backgroundSize: '40px 40px' }} />
        <div className="relative mx-auto max-w-3xl">
          <h1 className="text-4xl font-bold leading-tight md:text-5xl">Campus Care</h1>
          <p className="mt-4 text-lg font-light opacity-95 md:text-xl">A dedicated platform to streamline essential campus services — water, food, electricity, and maintenance — all in one place.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {profile ? (
              <Button size="md" variant="secondary" onClick={() => onNavigate('dashboard')} className="text-base">Go to Dashboard <ArrowRight className="h-4 w-4" /></Button>
            ) : (
              <Button size="md" variant="secondary" onClick={onLogin} className="text-base">Get Started <ArrowRight className="h-4 w-4" /></Button>
            )}
            <button onClick={() => onNavigate('about')} className="rounded-lg border-2 border-white/40 px-5 py-2.5 text-sm font-medium text-white hover:bg-surface/10 transition-colors">Learn More</button>
          </div>
        </div>
      </section>

      <section className="bg-ink-50 py-16">
        <div className="mx-auto max-w-5xl px-6">
          <div className="mb-10 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-600 to-cyan-500 text-white">
              <Activity className="h-6 w-6" />
            </div>
            <h2 className="text-2xl font-bold text-ink-900 md:text-3xl">Smart Campus Care</h2>
            <p className="mt-2 text-ink-500">Transparent complaint handling from submission to resolution</p>
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Brain, title: 'Priority Handling', desc: 'Urgent issues are flagged so administrators can review and act on critical problems first.', color: 'bg-primary-50 text-primary-600' },
              { icon: Route, title: 'Staff Assignment', desc: 'Administrators review each request and assign it to the right staff member.', color: 'bg-cyan-50 text-cyan-600' },
              { icon: Activity, title: 'Real-Time Tracking', desc: 'Watch your request status update live as staff process it — from pending to in-progress to resolved, without refreshing the page.', color: 'bg-teal-50 text-teal-600' },
              { icon: Bell, title: 'Instant Alerts', desc: 'Get in-app, email and SMS updates whenever your complaint changes.', color: 'bg-orange-50 text-orange-600' },
            ].map(f => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="rounded-2xl border border-ink-200/70 bg-surface p-5 shadow-sm transition-all hover:-translate-y-1 hover:shadow-md">
                  <div className={`mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl ${f.color}`}><Icon className="h-5 w-5" /></div>
                  <h3 className="text-center text-sm font-semibold text-ink-900">{f.title}</h3>
                  <p className="mt-1.5 text-center text-xs text-ink-500">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16">
        <div className="mb-10 text-center">
          <h2 className="text-2xl font-bold text-ink-900 md:text-3xl">Our Services</h2>
          <p className="mt-2 text-ink-500">Quick access to all campus services. Submit and track requests in real-time.</p>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {services.map(type => {
            const meta = SERVICE_META[type];
            const Icon = meta.icon;
            return (
              <button key={type} onClick={() => onNavigate(type)} className="group rounded-2xl border border-ink-200/70 bg-surface p-6 text-center shadow-sm transition-all hover:-translate-y-1 hover:shadow-lg">
                <div className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl ${meta.light} ${meta.color} ring-1 ${meta.ring} transition-transform group-hover:scale-110`}>
                  <Icon className="h-7 w-7" />
                </div>
                <h3 className="font-semibold text-ink-900">{meta.label} Management</h3>
                <p className="mt-1.5 text-sm text-ink-500">Submit and track {meta.label.toLowerCase()} requests across campus.</p>
              </button>
            );
          })}
        </div>
      </section>

      <section className="bg-surface py-16">
        <div className="mx-auto max-w-5xl px-6">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-3">
            {[
              { icon: Users, title: '5000+', sub: 'Active Users' },
              { icon: Clock, title: '24/7', sub: 'Support Available' },
              { icon: ShieldCheck, title: '98%', sub: 'Satisfaction Rate' },
            ].map(s => {
              const Icon = s.icon;
              return (
                <div key={s.title} className="text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary-50 text-primary-600"><Icon className="h-6 w-6" /></div>
                  <p className="text-3xl font-bold text-ink-900">{s.title}</p>
                  <p className="text-sm text-ink-500">{s.sub}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-16">
        <h2 className="mb-8 text-center text-2xl font-bold text-ink-900">How It Works</h2>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {[
            { step: '1', title: 'Get Your Account', desc: 'Your Campus Care Administrator creates your account and gives you login credentials.' },
            { step: '2', title: 'Submit a Request', desc: 'Choose a service category, describe your issue, and attach a photo if needed.' },
            { step: '3', title: 'Track Progress', desc: 'Monitor your request status in real-time from your dashboard.' },
          ].map(s => (
            <div key={s.step} className="relative rounded-2xl border border-ink-200/70 bg-surface p-6 shadow-sm">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-primary-600 to-cyan-500 text-lg font-bold text-white">{s.step}</div>
              <h3 className="font-semibold text-ink-900">{s.title}</h3>
              <p className="mt-1.5 text-sm text-ink-500">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-gradient-to-r from-primary-600 to-cyan-500 px-6 py-14 text-center text-white">
        <div className="mx-auto max-w-2xl">
          <Bell className="mx-auto mb-4 h-10 w-10" />
          <h2 className="text-2xl font-bold">Ready to get started?</h2>
          <p className="mt-2 opacity-90">Join Campus Care today and manage all your campus service requests in one place.</p>
          <button onClick={onLogin} className="mt-6 rounded-lg bg-surface px-6 py-3 text-sm font-semibold text-primary-600 hover:bg-ink-50 transition-colors">Login to Your Account</button>
        </div>
      </section>

      <footer className="bg-ink-900 py-6 text-center text-sm text-ink-400">
        <p>&copy; 2026 Campus Care. All Rights Reserved. | Designed for better campus life.</p>
      </footer>
    </div>
  );
}

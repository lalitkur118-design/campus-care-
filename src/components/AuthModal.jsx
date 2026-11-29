import { useEffect, useState } from 'react';
import { Eye, EyeOff, UserCircle, MailCheck, CheckCircle2 } from 'lucide-react';
import { Button, Modal, Field, inputClass, ErrorNote } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { registerStudent, verifyRegistration, resendRegistrationOtp, forgotPassword, resetPassword } from '@/lib/api';
import { validRollNumber, validMobile, validCollegeEmail, passwordProblem } from '@/lib/utils';

export function PasswordInput({ value, onChange, label = 'Password', autoComplete = 'current-password', required = true }) {
  const [show, setShow] = useState(false);
  return (
    <Field label={label} required={required}>
      <div className="relative">
        <input type={show ? 'text' : 'password'} autoComplete={autoComplete} className={`${inputClass} pr-11`} value={value} onChange={e => onChange(e.target.value)} />
        <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-ink-400 hover:text-ink-700">
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </Field>
  );
}

function LoginForm({ onSuccess, go }) {
  const { signIn } = useAuth();
  const [identifier, setIdentifier] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setError('');
    if (!identifier.trim() || !password) return setError('Enter your email, roll number, mobile number or username, and your password.');
    setBusy(true); const result = await signIn(identifier.trim(), password); setBusy(false);
    if (result.error) setError(result.error); else onSuccess(result.user);
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-center gap-2 rounded-lg bg-primary-50 px-3 py-2.5 text-sm text-primary-700"><UserCircle className="h-4 w-4 shrink-0" /> Sign in with your college email, roll number, verified mobile number or staff username.</div>
      <Field label="Email, roll number, mobile or username" required><input autoComplete="username" className={inputClass} value={identifier} onChange={e => setIdentifier(e.target.value)} /></Field>
      <PasswordInput value={password} onChange={setPassword} />
      <ErrorNote>{error}</ErrorNote>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Signing in…' : 'Login'}</Button>
      <div className="flex justify-between text-sm">
        <button type="button" className="text-primary-600 hover:underline" onClick={() => go('forgot')}>Forgot password?</button>
        <button type="button" className="text-primary-600 hover:underline" onClick={() => go('register')}>New student? Register</button>
      </div>
    </form>
  );
}

function RegisterForm({ onCreated, go }) {
  const empty = { fullName: '', email: '', rollNumber: '', mobile: '', password: '', confirm: '' };
  const [f, setF] = useState(empty); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const set = key => value => setF(prev => ({ ...prev, [key]: value }));
  async function submit(e) {
    e.preventDefault(); setError('');
    if (f.fullName.trim().length < 2) return setError('Enter your full name.');
    if (!validCollegeEmail(f.email.trim())) return setError('Use your official college email ending in @recb.ac.in.');
    if (!validRollNumber(f.rollNumber)) return setError('Roll number must be 13 digits: 2-digit year, college code 0735, then 7 digits (e.g. 2307350130034).');
    if (!validMobile(f.mobile)) return setError('Enter a valid 10-digit mobile number.');
    const problem = passwordProblem(f.password); if (problem) return setError(problem);
    if (f.password !== f.confirm) return setError('Passwords do not match.');
    setBusy(true);
    try { const { confirm, ...payload } = f; onCreated(await registerStudent({ ...payload, confirmPassword: confirm, fullName: f.fullName.trim(), email: f.email.trim() }), f); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Full name" required><input autoComplete="name" className={inputClass} value={f.fullName} onChange={e => set('fullName')(e.target.value)} /></Field>
      <Field label="Official college email" required><input type="email" autoComplete="email" placeholder="name@recb.ac.in" className={inputClass} value={f.email} onChange={e => set('email')(e.target.value)} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Roll number (13 digits)" required><input inputMode="numeric" maxLength={13} placeholder="2307350130034" className={inputClass} value={f.rollNumber} onChange={e => set('rollNumber')(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Mobile number" required><input type="tel" inputMode="tel" autoComplete="tel" className={inputClass} value={f.mobile} onChange={e => set('mobile')(e.target.value)} /></Field>
      </div>
      <PasswordInput label="Password" autoComplete="new-password" value={f.password} onChange={set('password')} />
      <PasswordInput label="Confirm password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} />
      <ErrorNote>{error}</ErrorNote>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Sending code…' : 'Register and send verification code'}</Button>
      <p className="text-center text-sm text-ink-500">Already registered? <button type="button" className="text-primary-600 hover:underline" onClick={() => go('login')}>Login</button></p>
    </form>
  );
}

const formatClock = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

function EmailOtpStep({ created, onUpdate, onRejected, go }) {
  const requestId = created.requestId;
  const cooldownStart = created.resendCooldownSeconds ?? 60; const ttlStart = created.otpExpiresInSeconds ?? 600;
  const [otp, setOtp] = useState(''); const [error, setError] = useState(''); const [info, setInfo] = useState(''); const [busy, setBusy] = useState(false); const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(cooldownStart); const [expiresIn, setExpiresIn] = useState(ttlStart);
  useEffect(() => { if (cooldown <= 0) return undefined; const t = setTimeout(() => setCooldown(c => c - 1), 1000); return () => clearTimeout(t); }, [cooldown]);
  useEffect(() => { if (expiresIn <= 0) return undefined; const t = setTimeout(() => setExpiresIn(c => c - 1), 1000); return () => clearTimeout(t); }, [expiresIn]);
  async function verify(e) {
    e?.preventDefault(); setError(''); setInfo('');
    if (!/^\d{6}$/.test(otp)) return setError('Enter the 6-digit code.');
    setBusy(true);
    try { onUpdate(await verifyRegistration(requestId, otp)); }
    catch (err) { if (err.status === 422) onRejected(err.message); else if (err.status === 409) onUpdate({ requestId, status: 'ACTIVATED', emailVerified: true }); else setError(err.message); }
    finally { setBusy(false); }
  }
  async function resend() {
    setError(''); setInfo(''); setResending(true);
    try { const r = await resendRegistrationOtp(requestId); setCooldown(r.resendCooldownSeconds || 60); setExpiresIn(r.otpExpiresInSeconds || 600); setInfo(r.message || 'A new code has been sent to your email.'); setOtp(''); }
    catch (err) { setError(err.message); if (err.data?.retryAfterSeconds) setCooldown(err.data.retryAfterSeconds); }
    finally { setResending(false); }
  }
  return (
    <form onSubmit={verify} className="space-y-3">
      <div className="flex items-start gap-2 rounded-lg bg-primary-50 px-3 py-2.5 text-sm text-primary-700"><MailCheck className="mt-0.5 h-4 w-4 shrink-0" /><p>{created.message || 'A 6-digit verification code has been sent to your registered email address.'}{created.email && <span className="block break-all font-medium">{created.email}</span>}</p></div>
      <Field label="Email verification code" required><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" className={inputClass} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))} /></Field>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Verifying…' : 'Verify Email'}</Button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
        <span>{expiresIn > 0 ? `Code expires in ${formatClock(expiresIn)} · 5 attempts` : 'This code has expired. Request a new one.'}</span>
        <button type="button" className="text-primary-600 disabled:text-ink-400" disabled={cooldown > 0 || resending} onClick={resend}>{cooldown > 0 ? `Resend Email OTP in ${cooldown}s` : 'Resend Email OTP'}</button>
      </div>
      <ErrorNote>{error}</ErrorNote>{info && <p role="status" className="text-xs text-success-700">{info}</p>}
      <button type="button" className="w-full text-sm text-primary-600 hover:underline" onClick={() => go('login')}>Back to login</button>
    </form>
  );
}

function VerifyStep({ created, go }) {
  const [status, setStatus] = useState(created); const [rejected, setRejected] = useState('');
  if (rejected) return <div className="space-y-3 text-center"><ErrorNote>{rejected}</ErrorNote><p className="text-sm text-ink-500">Contact the college office to confirm your roll number details.</p><Button variant="secondary" onClick={() => go('login')}>Back to login</Button></div>;
  if (status.status === 'ACTIVATED') return (
    <div className="space-y-3 text-center"><CheckCircle2 className="mx-auto h-12 w-12 text-success-600" /><h3 className="text-lg font-semibold text-ink-900">Your account is active</h3>
      <p className="text-sm text-ink-500">Your email is verified and your account has been activated. You can sign in now.</p><Button onClick={() => go('login')}>Sign in</Button></div>
  );
  if (status.emailVerified) return (
    <div className="space-y-3 text-center"><CheckCircle2 className="mx-auto h-12 w-12 text-success-600" /><h3 className="text-lg font-semibold text-ink-900">Email verified</h3>
      <p className="text-sm text-ink-500">{status.message || 'Finishing your registration…'} Try signing in in a moment.</p><Button onClick={() => go('login')}>Sign in</Button></div>
  );
  return <EmailOtpStep created={status} onUpdate={update => setStatus(prev => ({ ...prev, ...update }))} onRejected={setRejected} go={go} />;
}

function ForgotFlow({ go }) {
  const [step, setStep] = useState('request'); const [identifier, setIdentifier] = useState(''); const [otp, setOtp] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);
  async function request(e) { e.preventDefault(); setError(''); if (identifier.trim().length < 3) return setError('Enter your email, roll number, mobile number or username.'); setBusy(true); try { await forgotPassword(identifier.trim()); setStep('reset'); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  async function reset(e) {
    e.preventDefault(); setError('');
    if (!/^\d{6}$/.test(otp)) return setError('Enter the 6-digit code.');
    const problem = passwordProblem(pw); if (problem) return setError(problem); if (pw !== pw2) return setError('Passwords do not match.');
    setBusy(true); try { await resetPassword(identifier.trim(), otp, pw); setDone(true); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  if (done) return <div className="space-y-3 text-center"><CheckCircle2 className="mx-auto h-12 w-12 text-success-600" /><p className="text-sm text-ink-600">Password updated. You can now sign in.</p><Button onClick={() => go('login')}>Go to login</Button></div>;
  if (step === 'request') return (
    <form onSubmit={request} className="space-y-4"><p className="text-sm text-ink-600">We will send a 6-digit code to the email address on your account.</p>
      <Field label="Email, roll number, mobile or username" required><input className={inputClass} value={identifier} onChange={e => setIdentifier(e.target.value)} /></Field>
      <ErrorNote>{error}</ErrorNote><Button type="submit" className="w-full" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</Button>
      <button type="button" className="w-full text-sm text-primary-600 hover:underline" onClick={() => go('login')}>Back to login</button></form>
  );
  return (
    <form onSubmit={reset} className="space-y-4"><p className="text-sm text-ink-600">If an account matches, a code is on its way. Codes expire in 10 minutes.</p>
      <Field label="6-digit code" required><input inputMode="numeric" maxLength={6} className={inputClass} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))} /></Field>
      <PasswordInput label="New password" autoComplete="new-password" value={pw} onChange={setPw} /><PasswordInput label="Confirm new password" autoComplete="new-password" value={pw2} onChange={setPw2} />
      <ErrorNote>{error}</ErrorNote><Button type="submit" className="w-full" disabled={busy}>{busy ? 'Updating…' : 'Reset password'}</Button>
      <button type="button" className="w-full text-sm text-primary-600 hover:underline" onClick={() => { setStep('request'); setError(''); }}>Request a new code</button></form>
  );
}

const TITLES = { login: 'Login to Campus Care', register: 'Student registration', verify: 'Verify your email', forgot: 'Reset your password' };

export function AuthModal({ open, onClose, onAuthSuccess, initialMode = 'login' }) {
  const [mode, setMode] = useState(initialMode); const [created, setCreated] = useState(null);
  useEffect(() => { if (open) setMode(initialMode); }, [open, initialMode]);
  function close() { setCreated(null); onClose(); }
  return (
    <Modal open={open} onClose={close} title={TITLES[mode]} maxWidth="max-w-md">
      {mode === 'login' && <LoginForm go={setMode} onSuccess={user => { close(); onAuthSuccess?.(user); }} />}
      {mode === 'register' && <RegisterForm go={setMode} onCreated={(data, form) => { setCreated({ ...data, email: form.email.trim() }); setMode('verify'); }} />}
      {mode === 'verify' && created && <VerifyStep created={created} go={setMode} />}
      {mode === 'forgot' && <ForgotFlow go={setMode} />}
    </Modal>
  );
}

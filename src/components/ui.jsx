import { useEffect, createContext, useContext, useState, useCallback } from 'react';
import { X, ChevronLeft, ChevronRight, Search, Star } from 'lucide-react';
import { STATUS_META, PRIORITY_META } from '@/lib/utils';

export function Badge({ children, className = '' }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}>{children}</span>;
}

export function Card({ children, className = '' }) {
  return <div className={`rounded-2xl border border-ink-200/70 bg-surface shadow-sm ${className}`}>{children}</div>;
}

export function Button({
  children, onClick, variant = 'primary', size = 'md', type = 'button', disabled = false, className = '',
}) {
  const base = 'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed';
  const sizes = { sm: 'px-3 py-1.5 text-sm', md: 'px-4 py-2.5 text-sm' };
  const variants = {
    primary: 'bg-primary-600 text-white hover:bg-primary-700 shadow-sm shadow-primary-600/20',
    secondary: 'bg-surface text-ink-700 border border-ink-200 hover:bg-ink-50',
    ghost: 'text-ink-600 hover:bg-ink-100',
    danger: 'bg-danger-50 text-danger-700 hover:bg-danger-100 border border-danger-200',
    success: 'bg-success-500 text-white hover:bg-success-600 shadow-sm',
  };
  return <button type={type} onClick={onClick} disabled={disabled} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}>{children}</button>;
}

export function Modal({ open, onClose, title, children, maxWidth = 'max-w-lg' }) {
  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink-950/40 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={title} className={`relative w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl bg-surface shadow-2xl animate-scale-in`}>
        <div className="sticky top-0 flex items-center justify-between border-b border-ink-100 bg-surface/95 backdrop-blur px-6 py-4 rounded-t-2xl z-10">
          <h2 className="text-lg font-semibold text-ink-900">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 transition-colors"><X className="h-5 w-5" /></button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, required = false }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink-700">{label}{required && <span className="text-danger-500"> *</span>}</span>
      {children}
    </label>
  );
}

export const inputClass = 'w-full rounded-lg border border-ink-200 bg-surface px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 transition-colors';
export const selectClass = inputClass + ' appearance-none bg-no-repeat pr-10 cursor-pointer';

export function EmptyState({ icon, title, subtitle, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-ink-100 text-ink-400">{icon}</div>
      <h3 className="text-base font-semibold text-ink-900">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-ink-500">{subtitle}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Spinner({ label }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-primary-600" />
      {label && <p className="text-sm text-ink-500">{label}</p>}
    </div>
  );
}

export function Toast({ message, type, onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, [onClose]);
  return (
    <div className="fixed top-20 right-5 z-[100] animate-slide-up">
      <div className={`rounded-xl px-5 py-3.5 text-sm font-medium shadow-lg ${type === 'success' ? 'bg-success-600 text-white' : 'bg-danger-600 text-white'}`}>
        {message}
      </div>
    </div>
  );
}


export function StatusBadge({ status }) {
  const meta = STATUS_META[status] || { label: status, class: 'bg-ink-100 text-ink-700 ring-ink-500/20' };
  return <Badge className={meta.class}>{meta.label}</Badge>;
}

export function PriorityBadge({ priority }) {
  const meta = PRIORITY_META[priority] || PRIORITY_META.medium;
  return <Badge className={meta.class}>{meta.label}</Badge>;
}

export function StatCard({ label, value, icon, tone = 'text-primary-600 bg-primary-50', onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={`rounded-2xl border border-ink-200/70 bg-surface p-4 text-left shadow-sm ${onClick ? 'transition hover:-translate-y-0.5 hover:shadow-md' : ''}`}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-500">{label}</p>
        {icon && <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tone}`}>{icon}</span>}
      </div>
      <p className="mt-2 text-2xl font-bold text-ink-900">{value ?? '–'}</p>
    </Tag>
  );
}

export function Pagination({ pagination, onPage }) {
  if (!pagination || pagination.pages <= 1) return pagination ? <p className="px-1 pt-3 text-xs text-ink-500">{pagination.total} result{pagination.total === 1 ? '' : 's'}</p> : null;
  const { page, pages, total } = pagination;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
      <p className="text-xs text-ink-500">{total} results · page {page} of {pages}</p>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft className="h-4 w-4" /> Prev</Button>
        <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next <ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…' }) {
  return (
    <div className="relative min-w-48 flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
      <input aria-label={placeholder} className={`${inputClass} pl-9`} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  );
}

export function FilterSelect({ value, onChange, options, label }) {
  return (
    <select aria-label={label} className={`${inputClass} w-auto min-w-36`} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{label}</option>
      {options.map(o => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  );
}

export function StarRating({ value, onChange, readOnly = false }) {
  return (
    <div className="flex gap-1" role={readOnly ? 'img' : 'radiogroup'} aria-label={`Rating ${value || 0} of 5`}>
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} type="button" disabled={readOnly} onClick={() => onChange?.(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`} className="disabled:cursor-default">
          <Star className={`h-6 w-6 ${n <= (value || 0) ? 'fill-warning-500 text-warning-500' : 'text-ink-300'}`} />
        </button>
      ))}
    </div>
  );
}

export function ErrorNote({ children }) { return children ? <p role="alert" className="rounded-lg bg-danger-50 px-3 py-2 text-sm text-danger-700">{children}</p> : null; }

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-xl font-bold text-ink-900 md:text-2xl">{title}</h1>{subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const ToastContext = createContext(() => {});
export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const notify = useCallback((message, type = 'success') => setToast({ message, type, id: Date.now() }), []);
  return (
    <ToastContext.Provider value={notify}>
      {children}
      {toast && <Toast key={toast.id} message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);

export function Table({ columns, rows, rowKey = r => r._id || r.id, empty = 'Nothing to show.' }) {
  if (!rows.length) return <p className="py-10 text-center text-sm text-ink-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead><tr className="border-b border-ink-200 text-xs uppercase tracking-wide text-ink-500">{columns.map(c => <th key={c.key} scope="col" className="px-3 py-2.5 font-medium">{c.label}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={rowKey(r)} className="border-b border-ink-100 last:border-0">{columns.map(c => <td key={c.key} className="px-3 py-2.5 align-top text-ink-800">{c.render ? c.render(r) : r[c.key]}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function CredentialsModal({ credentials, onClose }) {
  if (!credentials) return null;
  return (
    <Modal open onClose={onClose} title="Login credentials" maxWidth="max-w-md">
      <p className="text-sm text-ink-600">Share these with the user now. The temporary password is not shown again, and they must change it at first login.</p>
      <dl className="mt-4 space-y-2 rounded-xl bg-ink-50 p-4 text-sm"><div className="flex justify-between"><dt className="text-ink-500">Username</dt><dd className="font-mono font-semibold text-ink-900">{credentials.username}</dd></div><div className="flex justify-between"><dt className="text-ink-500">Temporary password</dt><dd className="font-mono font-semibold text-ink-900">{credentials.temporaryPassword}</dd></div></dl>
      <Button className="mt-4 w-full" onClick={onClose}>Done</Button>
    </Modal>
  );
}

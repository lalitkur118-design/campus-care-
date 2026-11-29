import { useEffect, useState } from 'react';

const KEY = 'campus_care_theme';

function stored() { try { return localStorage.getItem(KEY); } catch { return null; } }
export function prefersDark() {
  const saved = stored();
  if (saved) return saved === 'dark';
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}
export function applyTheme(dark) { document.documentElement.classList.toggle('dark', dark); }
export function initTheme() { applyTheme(prefersDark()); }

export function useTheme() {
  const [dark, setDark] = useState(prefersDark);
  useEffect(() => { applyTheme(dark); }, [dark]);
  function toggle() { setDark(current => { const next = !current; try { localStorage.setItem(KEY, next ? 'dark' : 'light'); } catch { /* storage unavailable */ } return next; }); }
  return { dark, toggle };
}

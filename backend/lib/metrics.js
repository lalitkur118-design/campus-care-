// Minimal Prometheus-style counters/gauges (no dependency). Label values must be low-cardinality (never ids, emails or paths with ids).
const counters = new Map(); const gauges = new Map();
const key = (name, labels = {}) => `${name}${Object.keys(labels).sort().map(k => `|${k}=${labels[k]}`).join('')}`;
const fmt = k => { const [name, ...pairs] = k.split('|'); return pairs.length ? `${name}{${pairs.map(p => { const [a, ...b] = p.split('='); return `${a}="${b.join('=').replace(/["\\\n]/g, '')}"`; }).join(',')}}` : name; };
export const metrics = {
  inc(name, labels, by = 1) { const k = key(name, labels); counters.set(k, (counters.get(k) || 0) + by); },
  observe(name, labels, value) { this.inc(`${name}_sum`, labels, value); this.inc(`${name}_count`, labels, 1); },
  set(name, value, labels) { gauges.set(key(name, labels), value); },
  render() { return [...counters, ...gauges].map(([k, v]) => `${fmt(k)} ${v}`).join('\n') + '\n'; },
  reset() { counters.clear(); gauges.clear(); }
};

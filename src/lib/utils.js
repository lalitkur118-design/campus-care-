import { Droplet, Utensils, Zap, Wrench } from 'lucide-react';

export function formatDate(value) {
  return new Date(value).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(value) {
  return new Date(value).toLocaleString('en-IN', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function timeAgo(value) {
  const diff = Date.now() - new Date(value).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value);
}

export function initials(name = '') {
  return name.split(' ').map(p => p[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
}

export function avatarColor(name = '') {
  const colors = ['bg-primary-100 text-primary-700', 'bg-cyan-100 text-cyan-700', 'bg-warning-100 text-warning-700', 'bg-danger-100 text-danger-700', 'bg-ink-200 text-ink-700'];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

export const SERVICE_META = {
  water: { label: 'Water', category: 'Water supply', icon: Droplet, color: 'text-water-500', bg: 'bg-water-500', light: 'bg-blue-50', ring: 'ring-blue-200' },
  food: { label: 'Food', category: 'Mess', icon: Utensils, color: 'text-food-500', bg: 'bg-food-500', light: 'bg-red-50', ring: 'ring-red-200' },
  electricity: { label: 'Electricity', category: 'Electricity', icon: Zap, color: 'text-elec-500', bg: 'bg-elec-500', light: 'bg-orange-50', ring: 'ring-orange-200' },
  maintenance: { label: 'Maintenance', category: 'Maintenance', icon: Wrench, color: 'text-main-500', bg: 'bg-main-500', light: 'bg-teal-50', ring: 'ring-teal-200' },
};

export const CATEGORIES = ['Hostel', 'Mess', 'Electricity', 'Water supply', 'Internet/Wi-Fi', 'Classroom', 'Laboratory', 'Library', 'Cleaning', 'Maintenance', 'Security', 'Other'];
export const STATUSES = ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'REOPENED', 'REJECTED', 'CLOSED'];

export const STATUS_META = {
  SUBMITTED: { label: 'Submitted', class: 'bg-ink-100 text-ink-700 ring-ink-500/20' },
  UNDER_REVIEW: { label: 'Under review', class: 'bg-info-50 text-info-600 ring-info-500/20' },
  ASSIGNED: { label: 'Assigned', class: 'bg-primary-100 text-primary-700 ring-primary-600/20' },
  ACCEPTED: { label: 'Accepted', class: 'bg-primary-100 text-primary-700 ring-primary-600/20' },
  IN_PROGRESS: { label: 'In progress', class: 'bg-warning-100 text-warning-700 ring-warning-600/20' },
  ON_HOLD: { label: 'On hold', class: 'bg-ink-200 text-ink-700 ring-ink-500/20' },
  RESOLVED: { label: 'Resolved', class: 'bg-success-50 text-success-700 ring-success-600/20' },
  REOPENED: { label: 'Reopened', class: 'bg-danger-50 text-danger-700 ring-danger-600/20' },
  REJECTED: { label: 'Rejected', class: 'bg-danger-50 text-danger-700 ring-danger-600/20' },
  CLOSED: { label: 'Closed', class: 'bg-ink-100 text-ink-600 ring-ink-500/20' },
};
export const statusLabel = status => STATUS_META[status]?.label || status;

export const PRIORITY_META = {
  low: { label: 'Low', class: 'bg-ink-100 text-ink-600 ring-ink-500/20' },
  medium: { label: 'Medium', class: 'bg-warning-100 text-warning-700 ring-warning-600/20' },
  high: { label: 'High', class: 'bg-danger-50 text-danger-700 ring-danger-600/20' },
};

export const BRANCHES = [ 'Information Technology', 'Electrical Engineering', 'Civil Engineering'];
export const ACADEMIC_YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];

export const LOCATIONS  = ['Hostel - Boys (BH-1)', 'Hostel - Boys (BH-2)', 'Hostel - Boys (BH-3)','Hostel - Boys (BH-4)','Hostel - Boys (BH-5)', 'Hostel - Girls (GH-1)', 'Hostel - Girls (GH-2)', 'Day Scholar','Collage Campus'];

export const isOverdue = c => Boolean(c?.dueAt) && new Date(c.dueAt) < new Date() && !['RESOLVED', 'CLOSED', 'REJECTED'].includes(c.status);

// Mirrors the server rules so forms can give instant feedback; the server remains the authority.
export const validRollNumber = v => /^[0-9]{2}0735[0-9]{7}$/.test(v);
export const validMobile = v => /^(?:\+?91|0)?[6-9]\d{9}$/.test(v.replace(/[\s()-]/g, ''));
export const validCollegeEmail = (v, domains = ['recb.ac.in', 'recbijnor.ac.in']) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && domains.includes(v.split('@')[1].toLowerCase());
export function passwordProblem(p) {
  if (p.length < 8) return 'Use at least 8 characters';
  if (!/[a-z]/.test(p) || !/[A-Z]/.test(p) || !/\d/.test(p)) return 'Include an uppercase letter, a lowercase letter and a number';
  return null;
}

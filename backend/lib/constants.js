export const CATEGORIES = ['Hostel', 'Mess', 'Electricity', 'Water supply', 'Internet/Wi-Fi', 'Classroom', 'Laboratory', 'Library', 'Cleaning', 'Maintenance', 'Security', 'Other'];
export const STATUSES = ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'REOPENED', 'REJECTED', 'CLOSED'];
export const PRIORITIES = ['low', 'medium', 'high'];
export const OPEN_STATUSES = ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'ON_HOLD', 'REOPENED'];
export const ACTIVE_WORK_STATUSES = ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'ON_HOLD'];
export const FINISHED_STATUSES = ['RESOLVED', 'CLOSED', 'REJECTED'];
export const ROLES = ['student', 'faculty', 'staff', 'admin'];
export const SLA_DAYS = { high: 2, medium: 5, low: 7 };
export const REOPEN_WINDOW_DAYS = 14;
export const DEFAULT_DEPARTMENTS = ['Hostel', 'Mess', 'Electrical', 'Plumbing & Water', 'IT & Network', 'Academics', 'Library', 'Housekeeping', 'Maintenance', 'Security', 'Administration'];

// Allowed admin status transitions (RESOLVED -> REOPENED is owner-only, handled separately).
export const ADMIN_TRANSITIONS = {
  SUBMITTED: ['UNDER_REVIEW', 'REJECTED'],
  UNDER_REVIEW: ['REJECTED'],
  ASSIGNED: ['UNDER_REVIEW', 'REJECTED'],
  ACCEPTED: ['IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'REJECTED'],
  IN_PROGRESS: ['ON_HOLD', 'RESOLVED', 'REJECTED'],
  ON_HOLD: ['IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  RESOLVED: ['CLOSED'],
  REOPENED: ['UNDER_REVIEW', 'IN_PROGRESS', 'REJECTED'],
  REJECTED: ['UNDER_REVIEW'],
  CLOSED: []
};
export const STAFF_TRANSITIONS = {
  ACCEPTED: ['IN_PROGRESS', 'ON_HOLD'],
  IN_PROGRESS: ['ON_HOLD', 'RESOLVED'],
  ON_HOLD: ['IN_PROGRESS']
};

// Legacy values -> new values, used by the migration only.
export const LEGACY_STATUS_MAP = { Pending: 'SUBMITTED', Assigned: 'ASSIGNED', 'In Progress': 'IN_PROGRESS', Resolved: 'RESOLVED', Closed: 'CLOSED', Reopened: 'REOPENED' };
export const LEGACY_CATEGORY_MAP = { Water: 'Water supply', Cleanliness: 'Cleaning' };

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TOKEN_KEY = 'campus_care_token';

export function getToken() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } }
export function setToken(token) { try { localStorage.setItem(TOKEN_KEY, token); } catch { /* storage unavailable */ } }
export function clearToken() { try { localStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ } }

function toQuery(params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export async function apiFetch(path, options = {}) {
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try { response = await fetch(`${API_BASE}${path}`, { ...options, headers }); }
  catch { throw new Error('Cannot reach the server. Check your connection and try again.'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token && !path.startsWith('/auth/login')) { clearToken(); window.dispatchEvent(new Event('campus-care:unauthorized')); }
    const error = new Error(data.message || 'Request failed');
    error.status = response.status; error.data = data;
    throw error;
  }
  return data;
}
const json = (method, body) => ({ method, body: JSON.stringify(body ?? {}) });

// Authenticated binary fetch (images / CSV); returns a blob.
export async function fetchBlob(path) {
  const token = getToken();
  const response = await fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error('Download failed');
  return response.blob();
}

/* Auth */
export async function login(identifier, password) {
  const data = await apiFetch('/auth/login', json('POST', { identifier, password }));
  setToken(data.token);
  return data.user;
}
export async function logout() {
  // Best effort: revoke the token on the server, but always clear it locally.
  try { await apiFetch('/auth/logout', json('POST')); } catch { /* token is cleared regardless */ }
  clearToken();
}
export async function changePassword(newPassword, currentPassword = '') {
  const data = await apiFetch('/auth/change-password', json('POST', { newPassword, currentPassword }));
  if (data.token) setToken(data.token);
  return data;
}
export async function getMe() { return (await apiFetch('/auth/me')).user; }
export async function updateProfile(payload) { return (await apiFetch('/auth/profile', json('PUT', payload))).user; }
export const registerStudent = payload => apiFetch('/auth/register', json('POST', payload));
// Registration is verified by the institutional email OTP only.
export const verifyRegistration = (requestId, otp) => apiFetch('/auth/register/verify', json('POST', { requestId, otp }));
export const resendRegistrationOtp = requestId => apiFetch('/auth/register/resend', json('POST', { requestId }));
export const forgotPassword = identifier => apiFetch('/auth/forgot-password', json('POST', { identifier }));
export const resetPassword = (identifier, otp, newPassword) => apiFetch('/auth/reset-password', json('POST', { identifier, otp, newPassword }));

/* Complaints */
export const listMyComplaints = params => apiFetch(`/complaints/my${toQuery(params)}`);
export const listAllComplaints = params => apiFetch(`/complaints/admin${toQuery(params)}`);
export const listAssignedComplaints = params => apiFetch(`/complaints/assigned${toQuery(params)}`);
export async function getComplaints(params = { limit: 100 }) { return (await listMyComplaints(params)).complaints; }
export async function getAssignedComplaints(params = { limit: 100 }) { return (await listAssignedComplaints(params)).complaints; }
export function createComplaint(fields, files = []) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== '') form.append(k, v);
  files.forEach(f => form.append('images', f));
  return apiFetch('/complaints', { method: 'POST', body: form }).then(d => d.complaint);
}
export const getComplaint = id => apiFetch(`/complaints/${id}`);
export const assignComplaint = (id, staffId, remarks) => apiFetch(`/complaints/${id}/assign`, json('POST', { staffId, remarks }));
export const respondToAssignment = (id, action, reason) => apiFetch(`/complaints/${id}/respond`, json('POST', { action, reason }));
export const updateComplaintStatus = (id, status, remarks) => apiFetch(`/complaints/${id}/status`, json('PUT', { status, remarks }));
export function addResolution(id, notes, markResolved, files = []) {
  const form = new FormData(); form.append('notes', notes); form.append('markResolved', String(markResolved));
  files.forEach(f => form.append('evidence', f));
  return apiFetch(`/complaints/${id}/resolution`, { method: 'POST', body: form });
}
export const reopenComplaint = (id, reason) => apiFetch(`/complaints/${id}/reopen`, json('POST', { reason }));
export const closeComplaint = id => apiFetch(`/complaints/${id}/close`, json('POST'));
export const submitFeedback = (id, rating, comment) => apiFetch(`/complaints/${id}/feedback`, json('POST', { rating, comment }));
export const getMyStats = () => apiFetch('/complaints/my/stats');
export const getStaffStats = () => apiFetch('/complaints/assigned/stats');
export const fetchComplaintFile = (id, filename) => fetchBlob(`/complaints/${id}/files/${filename}`);
/** Short-lived signed URL when the server stores images in object storage; `url` is null when the API itself must serve the bytes. */
export const getComplaintFileUrl = (id, filename) => apiFetch(`/complaints/${id}/files/${filename}/url`);
export const getDepartments = async (all = false) => (await apiFetch(`/departments${all ? '?all=true' : ''}`)).departments;

/* Admin */
export const getAdminStats = () => apiFetch('/admin/stats');
export const getAnalytics = () => apiFetch('/admin/analytics');
export const downloadComplaintsCsv = params => fetchBlob(`/admin/reports/complaints.csv${toQuery(params)}`);
export const listRegistrations = params => apiFetch(`/admin/registrations${toQuery(params)}`);
export const getRegistrationStats = () => apiFetch('/admin/registrations/stats');
export const createDepartment = payload => apiFetch('/admin/departments', json('POST', payload));
export const updateDepartment = (id, payload) => apiFetch(`/admin/departments/${id}`, json('PUT', payload));
export const listAuditLogs = params => apiFetch(`/admin/audit-logs${toQuery(params)}`);
export const listDeliveries = params => apiFetch(`/admin/notification-deliveries${toQuery(params)}`);
export const retryDeliveries = () => apiFetch('/admin/notification-deliveries/retry', json('POST'));

/* Users and staff (admin) */
export const listUsers = params => apiFetch(`/admin/users${toQuery(params)}`);
export async function getUsers(search = '') { return (await listUsers({ search, limit: 100 })).users; }
export const createUser = payload => apiFetch('/admin/users', json('POST', payload));
export async function updateUser(id, payload) { return (await apiFetch(`/admin/users/${id}`, json('PUT', payload))).user; }
export async function setUserStatus(id, isActive) { return (await apiFetch(`/admin/users/${id}/status`, json('PATCH', { isActive }))).user; }
export const resetUserPassword = (id, temporaryPassword) => apiFetch(`/admin/users/${id}/reset-password`, json('POST', { temporaryPassword }));
export const deleteUser = id => apiFetch(`/admin/users/${id}`, { method: 'DELETE' });
export const listStaff = params => apiFetch(`/admin/staff${toQuery(params)}`);
export async function getStaff() { return (await listStaff({ limit: 100 })).staff; }
export const createStaff = payload => apiFetch('/admin/staff', json('POST', payload));
export async function updateStaff(id, payload) { return (await apiFetch(`/admin/staff/${id}`, json('PUT', payload))).staff; }
export async function setStaffStatus(id, isActive) { return (await apiFetch(`/admin/staff/${id}/status`, json('PATCH', { isActive }))).staff; }
export const deleteStaff = id => apiFetch(`/admin/staff/${id}`, { method: 'DELETE' });

/* Notifications */
export const listNotifications = params => apiFetch(`/notifications${toQuery(params)}`);
export async function getNotifications() { return (await listNotifications({ limit: 20 })).notifications; }
export async function getUnreadCount() { return (await apiFetch('/notifications/unread-count')).count; }
export async function markNotificationRead(id) { return (await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' })).notification; }
export const markAllNotificationsRead = () => apiFetch('/notifications/read-all', { method: 'PATCH' });
export const deleteNotification = id => apiFetch(`/notifications/${id}`, { method: 'DELETE' });

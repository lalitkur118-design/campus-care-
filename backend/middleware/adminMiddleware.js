import { requireRole } from './authMiddleware.js';

export const requireAdmin = requireRole('admin');
export const requireStaffOrAdmin = requireRole('admin', 'staff');
export const requireRequester = requireRole('student', 'faculty');
export const requireStaff = requireRole('staff');

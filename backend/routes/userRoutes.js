import { Router } from 'express';
import { createUser, listUsers, getUser, updateUser, updateStatus, resetPassword, deleteUser } from '../controllers/userController.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireAdmin } from '../middleware/adminMiddleware.js';
import { body, validate, idParam } from '../lib/http.js';

const router = Router();
router.use(protect, requireAdmin);
router.post('/', validate(
  body('name').isString().trim().isLength({ min: 2, max: 120 }), body('collegeId').isString().trim().isLength({ min: 2, max: 80 }),
  body('email').isEmail().normalizeEmail({ gmail_remove_dots: false }), body('username').matches(/^[a-zA-Z0-9._-]{3,40}$/).withMessage('Username must be 3-40 letters, numbers, . _ -'),
  body('temporaryPassword').isString(), body('role').optional().isIn(['student', 'faculty', 'staff']),
  body('department').optional().isString().isLength({ max: 120 }), body('year').optional().isString().isLength({ max: 40 }), body('hostel').optional().isString().isLength({ max: 120 }), body('mobile').optional({ values: 'falsy' }).isString()
), createUser);
router.get('/', listUsers);
router.get('/:id', validate(idParam()), getUser);
router.put('/:id', validate(idParam(), body('email').optional().isEmail().normalizeEmail({ gmail_remove_dots: false }), body('name').optional().isString().trim().isLength({ min: 2, max: 120 }), body('role').optional().isIn(['student', 'faculty', 'staff'])), updateUser);
router.patch('/:id/status', validate(idParam(), body('isActive').isBoolean()), updateStatus);
router.post('/:id/reset-password', validate(idParam(), body('temporaryPassword').isString()), resetPassword);
router.delete('/:id', validate(idParam()), deleteUser);
export default router;

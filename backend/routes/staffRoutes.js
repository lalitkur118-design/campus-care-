import { Router } from 'express';
import { createStaff, listStaff, getStaff, updateStaff, toggleStaffStatus, deleteStaff } from '../controllers/staffController.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireAdmin } from '../middleware/adminMiddleware.js';
import { body, validate, idParam } from '../lib/http.js';

const router = Router();
router.use(protect, requireAdmin);
const fields = (required) => [
  required ? body('name').isString().trim().isLength({ min: 2, max: 120 }) : body('name').optional().isString().trim().isLength({ min: 2, max: 120 }),
  required ? body('email').isEmail().normalizeEmail({ gmail_remove_dots: false }) : body('email').optional().isEmail().normalizeEmail({ gmail_remove_dots: false }),
  body('phone').optional({ values: 'falsy' }).isString(), body('department').optional().isString().isLength({ max: 120 }),
  body('designation').optional().isString().isLength({ max: 120 }), body('specialization').optional().isString().isLength({ max: 120 })
];
router.post('/', validate(...fields(true), body('username').optional().matches(/^[a-zA-Z0-9._-]{3,40}$/), body('temporaryPassword').optional().isString().isLength({ min: 8, max: 128 })), createStaff);
router.get('/', listStaff);
router.get('/:id', validate(idParam()), getStaff);
router.put('/:id', validate(idParam(), ...fields(false)), updateStaff);
router.patch('/:id/status', validate(idParam(), body('isActive').isBoolean()), toggleStaffStatus);
router.delete('/:id', validate(idParam()), deleteStaff);
export default router;

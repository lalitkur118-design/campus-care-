import { Router } from 'express';
import * as c from '../controllers/complaintController.js';
import { myStats, staffStats } from '../controllers/statsController.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireAdmin, requireRequester, requireStaff, requireStaffOrAdmin } from '../middleware/adminMiddleware.js';
import { acceptImages } from '../lib/upload.js';
import { body, param, validate, idParam } from '../lib/http.js';
import { CATEGORIES, STATUSES, PRIORITIES } from '../lib/constants.js';

const router = Router();
router.use(protect);

router.post('/', requireRequester, acceptImages('images'), validate(
  body('category').isIn(CATEGORIES).withMessage('Choose a valid category'),
  body('title').isString().trim().isLength({ min: 4, max: 160 }).withMessage('Title must be 4-160 characters'),
  body('description').isString().trim().isLength({ min: 10, max: 5000 }).withMessage('Description must be 10-5000 characters'),
  body('location').optional().isString().trim().isLength({ max: 160 }),
  body('department').optional().isString().trim().isLength({ max: 120 }),
  body('priority').optional().isIn(PRIORITIES)
), c.createComplaint);

router.get('/my', requireRequester, c.myComplaints);
router.get('/my/stats', requireRequester, myStats);
router.get('/assigned', requireStaff, c.assignedComplaints);
router.get('/assigned/stats', requireStaff, staffStats);
router.get('/admin', requireAdmin, c.allComplaints);

router.get('/:id/history', validate(idParam()), c.getComplaintHistory);
router.get('/:id/files/:filename', validate(idParam(), param('filename').matches(/^[a-f0-9-]{36}\.(jpg|png|webp)$/)), c.downloadFile);
router.get('/:id/files/:filename/url', validate(idParam(), param('filename').matches(/^[a-f0-9-]{36}\.(jpg|png|webp)$/)), c.fileUrl);
router.get('/:id', validate(idParam()), c.getComplaint);

router.post('/:id/assign', requireAdmin, validate(idParam(), body('staffId').isMongoId(), body('remarks').optional().isString().isLength({ max: 1000 })), c.assignComplaint);
router.post('/:id/respond', requireStaff, validate(idParam(), body('action').isIn(['accept', 'reject']), body('reason').custom((v, { req }) => req.body.action !== 'reject' || (typeof v === 'string' && v.trim().length >= 3)).withMessage('Give a reason for rejecting the assignment'), body('reason').optional().isString().isLength({ max: 1000 })), c.respondToAssignment);
router.put('/:id/status', requireStaffOrAdmin, validate(idParam(), body('status').isIn(STATUSES), body('remarks').optional().isString().isLength({ max: 1000 }), body('resolutionDetails').optional().isString().isLength({ max: 3000 })), c.updateStatus);
router.post('/:id/resolution', requireStaffOrAdmin, acceptImages('evidence'), validate(idParam(), body('notes').isString().trim().isLength({ min: 5, max: 3000 }).withMessage('Resolution notes must be 5-3000 characters'), body('markResolved').optional().isIn(['true', 'false', true, false])), c.addResolution);
router.post('/:id/reopen', requireRequester, validate(idParam(), body('reason').isString().trim().isLength({ min: 5, max: 1000 }).withMessage('Tell us why you are reopening this complaint')), c.reopenComplaint);
router.post('/:id/close', requireRequester, validate(idParam()), c.closeComplaint);
router.post('/:id/feedback', requireRequester, validate(idParam(), body('rating').isInt({ min: 1, max: 5 }).toInt().withMessage('Rating must be 1-5'), body('comment').optional().isString().isLength({ max: 1000 })), c.submitFeedback);
export default router;

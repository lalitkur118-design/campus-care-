import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { listDepartments } from '../controllers/adminController.js';

const router = Router();
router.get('/', protect, listDepartments);
export default router;

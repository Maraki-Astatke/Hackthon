import express from 'express';
import {
  getUserProfile,
  updateProfile,
  changePassword,
  searchUsers,
  getMyProfile
} from '../controllers/userController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Public routes
router.get('/search', searchUsers);
router.get('/:id', getUserProfile);

// Protected routes (require authentication)
router.use(authenticateToken);

// User management routes
router.get('/profile/me', getMyProfile);
router.put('/profile', updateProfile);
router.put('/password', changePassword);

// Admin-only routes (optional - add later if needed)
// router.get('/', requireRole(['admin']), getAllUsers);
// router.put('/:id/role', requireRole(['admin']), updateUserRole);

export default router;
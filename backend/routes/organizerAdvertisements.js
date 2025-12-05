import express from 'express';
import {
  getAllAdvertisements,
  approveAdvertisement,
  rejectAdvertisement,
  getAdvertisementStats
} from '../controllers/organizerAdvertisementController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// All routes require organizer role
router.use(requireRole(['organizer']));

// Get all advertisements
router.get('/', getAllAdvertisements);

// Get advertisement statistics
router.get('/stats', getAdvertisementStats);

// Approve advertisement
router.post('/:id/approve', approveAdvertisement);

// Reject advertisement
router.post('/:id/reject', rejectAdvertisement);

export default router;


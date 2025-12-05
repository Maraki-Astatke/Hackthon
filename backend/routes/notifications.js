import express from 'express';
import {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  deleteAllRead
} from '../controllers/notificationController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// GET /api/notifications - Get all notifications
router.get('/', getNotifications);

// GET /api/notifications/unread/count - Get unread count
router.get('/unread/count', getUnreadCount);

// PATCH /api/notifications/:id/read - Mark notification as read
router.patch('/:id/read', markAsRead);

// PATCH /api/notifications/read/all - Mark all as read
router.patch('/read/all', markAllAsRead);

// DELETE /api/notifications/:id - Delete a notification
router.delete('/:id', deleteNotification);

// DELETE /api/notifications/read/all - Delete all read notifications
router.delete('/read/all', deleteAllRead);

export default router;


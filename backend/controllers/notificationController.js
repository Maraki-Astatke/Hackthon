import { query } from '../config/database.js';

// Helper function to create a notification
export const createNotification = async (userId, notificationData) => {
  try {
    const {
      title,
      message,
      type,
      related_entity_type,
      related_entity_id,
      action_url,
      expires_at
    } = notificationData;

    // Validate required fields
    if (!userId) {
      throw new Error('User ID is required to create notification');
    }
    if (!title || !message) {
      throw new Error('Title and message are required to create notification');
    }

    console.log('Creating notification:', {
      userId,
      title,
      type,
      related_entity_type,
      related_entity_id
    });

    // Ensure userId is an integer
    const userIdInt = typeof userId === 'string' ? parseInt(userId) : userId;
    
    if (isNaN(userIdInt)) {
      throw new Error(`Invalid user ID: ${userId} (type: ${typeof userId})`);
    }

    const result = await query(
      `INSERT INTO notifications (
        user_id, title, message, type, 
        related_entity_type, related_entity_id, 
        action_url, is_read, created_at, expires_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, false, NOW(), $8)
      RETURNING *`,
      [
        userIdInt,
        title,
        message,
        type,
        related_entity_type,
        related_entity_id,
        action_url,
        expires_at || null
      ]
    );

    console.log('Notification created successfully:', {
      id: result.rows[0].id,
      userId: result.rows[0].user_id,
      title: result.rows[0].title
    });

    return result.rows[0];
  } catch (error) {
    console.error('Create notification error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      stack: error.stack
    });
    throw error;
  }
};

// GET - Get all notifications for the current user
export const getNotifications = async (req, res) => {
  try {
    const userId = req.user.id;
    const { unread_only = false, limit = 50 } = req.query;

    let whereClause = 'WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > NOW())';
    let queryParams = [userId];

    if (unread_only === 'true') {
      whereClause += ' AND is_read = false';
    }

    const result = await query(
      `SELECT * FROM notifications
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${queryParams.length + 1}`,
      [...queryParams, parseInt(limit)]
    );

    // Get unread count
    const unreadCountResult = await query(
      `SELECT COUNT(*) as count 
       FROM notifications 
       WHERE user_id = $1 AND is_read = false 
       AND (expires_at IS NULL OR expires_at > NOW())`,
      [userId]
    );

    res.json({
      notifications: result.rows,
      unread_count: parseInt(unreadCountResult.rows[0].count)
    });

  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({
      message: 'Internal server error fetching notifications'
    });
  }
};

// GET - Get unread notification count
export const getUnreadCount = async (req, res) => {
  try {
    const userId = req.user.id;

    const result = await query(
      `SELECT COUNT(*) as count 
       FROM notifications 
       WHERE user_id = $1 AND is_read = false 
       AND (expires_at IS NULL OR expires_at > NOW())`,
      [userId]
    );

    res.json({
      unread_count: parseInt(result.rows[0].count)
    });

  } catch (error) {
    console.error('Get unread count error:', error);
    res.status(500).json({
      message: 'Internal server error fetching unread count'
    });
  }
};

// PATCH - Mark notification as read
export const markAsRead = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const result = await query(
      `UPDATE notifications 
       SET is_read = true 
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [id, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Notification not found'
      });
    }

    res.json({
      message: 'Notification marked as read',
      notification: result.rows[0]
    });

  } catch (error) {
    console.error('Mark as read error:', error);
    res.status(500).json({
      message: 'Internal server error marking notification as read'
    });
  }
};

// PATCH - Mark all notifications as read
export const markAllAsRead = async (req, res) => {
  try {
    const userId = req.user.id;

    await query(
      `UPDATE notifications 
       SET is_read = true 
       WHERE user_id = $1 AND is_read = false`,
      [userId]
    );

    res.json({
      message: 'All notifications marked as read'
    });

  } catch (error) {
    console.error('Mark all as read error:', error);
    res.status(500).json({
      message: 'Internal server error marking all notifications as read'
    });
  }
};

// DELETE - Delete a notification
export const deleteNotification = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const result = await query(
      `DELETE FROM notifications 
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [id, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Notification not found'
      });
    }

    res.json({
      message: 'Notification deleted successfully'
    });

  } catch (error) {
    console.error('Delete notification error:', error);
    res.status(500).json({
      message: 'Internal server error deleting notification'
    });
  }
};

// DELETE - Delete all read notifications
export const deleteAllRead = async (req, res) => {
  try {
    const userId = req.user.id;

    await query(
      `DELETE FROM notifications 
       WHERE user_id = $1 AND is_read = true`,
      [userId]
    );

    res.json({
      message: 'All read notifications deleted successfully'
    });

  } catch (error) {
    console.error('Delete all read error:', error);
    res.status(500).json({
      message: 'Internal server error deleting read notifications'
    });
  }
};


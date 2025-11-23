import { query } from '../config/database.js';
import bcrypt from 'bcryptjs';

// Get user profile (public)
export const getUserProfile = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await query(
      `SELECT id, username, email, bio, skills, profile_picture_url, 
              role, profile_visibility, created_at
       FROM users 
       WHERE id = $1 AND (profile_visibility = 'public' OR id = $2)`,
      [id, req.user?.id] // Allow users to see their own private profile
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'User not found or profile is private'
      });
    }

    const user = result.rows[0];
    
    // Hide email if not the owner and profile is public
    if (user.id !== req.user?.id) {
      delete user.email;
    }

    res.json({
      user
    });

  } catch (error) {
    console.error('Get user profile error:', error);
    res.status(500).json({
      message: 'Internal server error fetching user profile'
    });
  }
};

// Update user profile
export const updateProfile = async (req, res) => {
  try {
    const { bio, skills, profile_picture_url, profile_visibility } = req.body;
    const userId = req.user.id;

    // Build dynamic update query
    const updates = {};
    const allowedFields = ['bio', 'skills', 'profile_picture_url', 'profile_visibility'];
    
    allowedFields.forEach(field => {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    });

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        message: 'No valid fields to update'
      });
    }

    const setClause = Object.keys(updates)
      .map((key, index) => `${key} = $${index + 1}`)
      .join(', ');

    const values = Object.values(updates);
    values.push(userId);

    const result = await query(
      `UPDATE users 
       SET ${setClause}, updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING id, username, email, bio, skills, profile_picture_url, 
                 role, profile_visibility, created_at, updated_at`,
      values
    );

    res.json({
      message: 'Profile updated successfully',
      user: result.rows[0]
    });

  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({
      message: 'Internal server error updating profile'
    });
  }
};

// Change password
export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user.id;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        message: 'Current password and new password are required'
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        message: 'New password must be at least 6 characters long'
      });
    }

    // Get current password hash
    const userResult = await query(
      'SELECT password_hash FROM users WHERE id = $1',
      [userId]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        message: 'User not found'
      });
    }

    const currentPasswordHash = userResult.rows[0].password_hash;

    // Verify current password
    const isCurrentPasswordValid = await bcrypt.compare(currentPassword, currentPasswordHash);
    if (!isCurrentPasswordValid) {
      return res.status(401).json({
        message: 'Current password is incorrect'
      });
    }

    // Hash new password
    const saltRounds = 12;
    const newPasswordHash = await bcrypt.hash(newPassword, saltRounds);

    // Update password
    await query(
      'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
      [newPasswordHash, userId]
    );

    res.json({
      message: 'Password updated successfully'
    });

  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({
      message: 'Internal server error changing password'
    });
  }
};

// Search users
export const searchUsers = async (req, res) => {
  try {
    const { search, skills, role, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    let whereConditions = ["profile_visibility = 'public'"];
    let queryParams = [];

    if (search) {
      whereConditions.push(`(username ILIKE $${queryParams.length + 1} OR email ILIKE $${queryParams.length + 1})`);
      queryParams.push(`%${search}%`);
    }

    if (skills) {
      const skillArray = skills.split(',').map(skill => skill.trim());
      whereConditions.push(`skills && $${queryParams.length + 1}`);
      queryParams.push(skillArray);
    }

    if (role) {
      whereConditions.push(`role = $${queryParams.length + 1}`);
      queryParams.push(role);
    }

    const whereClause = whereConditions.length > 0 
      ? `WHERE ${whereConditions.join(' AND ')}` 
      : '';

    // Get users
    const result = await query(
      `SELECT id, username, bio, skills, profile_picture_url, role, created_at
       FROM users 
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${queryParams.length + 1} OFFSET $${queryParams.length + 2}`,
      [...queryParams, limit, offset]
    );

    // Get total count
    const countResult = await query(
      `SELECT COUNT(*) FROM users ${whereClause}`,
      queryParams
    );

    const total = parseInt(countResult.rows[0].count);
    const totalPages = Math.ceil(total / limit);

    res.json({
      users: result.rows,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages
      }
    });

  } catch (error) {
    console.error('Search users error:', error);
    res.status(500).json({
      message: 'Internal server error searching users'
    });
  }
};

// Get current user's full profile (private)
export const getMyProfile = async (req, res) => {
  try {
    const result = await query(
      `SELECT id, email, username, bio, skills, profile_picture_url, 
              role, profile_visibility, is_verified, created_at, updated_at
       FROM users 
       WHERE id = $1`,
      [req.user.id]
    );

    res.json({
      user: result.rows[0]
    });

  } catch (error) {
    console.error('Get my profile error:', error);
    res.status(500).json({
      message: 'Internal server error fetching profile'
    });
  }
};
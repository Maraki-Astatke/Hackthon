import { query } from '../config/database.js';
import bcrypt from 'bcryptjs';
import fetch from 'node-fetch';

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
    const {
      username,
      email,
      bio,
      skills,
      profile_picture_url,
      profile_visibility
    } = req.body;
    const userId = req.user.id;

    const updates = {};

    if (username !== undefined) {
      const trimmedUsername = username.trim();
      if (!trimmedUsername) {
        return res.status(400).json({
          message: 'Username cannot be empty'
        });
      }

      if (trimmedUsername !== req.user.username) {
        const usernameCheck = await query(
          'SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id <> $2',
          [trimmedUsername, userId]
        );

        if (usernameCheck.rows.length > 0) {
          return res.status(400).json({
            message: 'Username is already taken'
          });
        }
      }

      updates.username = trimmedUsername;
    }

    if (email !== undefined) {
      const trimmedEmail = email.trim().toLowerCase();
      if (!trimmedEmail) {
        return res.status(400).json({
          message: 'Email cannot be empty'
        });
      }

      if (trimmedEmail !== req.user.email?.toLowerCase()) {
        const emailCheck = await query(
          'SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2',
          [trimmedEmail, userId]
        );

        if (emailCheck.rows.length > 0) {
          return res.status(400).json({
            message: 'Email address is already in use'
          });
        }
      }

      updates.email = trimmedEmail;
    }

    if (bio !== undefined) {
      updates.bio = bio;
    }

    if (skills !== undefined) {
      updates.skills = Array.isArray(skills)
        ? skills
        : typeof skills === 'string'
          ? skills.split(',').map(skill => skill.trim()).filter(Boolean)
          : [];
    }

    if (profile_picture_url !== undefined) {
      updates.profile_picture_url = profile_picture_url;
    }

    if (profile_visibility !== undefined) {
      const visibility = profile_visibility === 'private' ? 'private' : 'public';
      updates.profile_visibility = visibility;
    }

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

// Upload profile picture
export const uploadProfilePicture = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        message: 'No file uploaded'
      });
    }

    const relativePath = `/uploads/profile_pics/${req.file.filename}`;

    await query(
      'UPDATE users SET profile_picture_url = $1, updated_at = NOW() WHERE id = $2',
      [relativePath, req.user.id]
    );

    res.json({
      message: 'Profile picture updated successfully',
      profile_picture_url: relativePath
    });

  } catch (error) {
    console.error('Upload profile picture error:', error);
    res.status(500).json({
      message: 'Internal server error uploading profile picture'
    });
  }
};

// Proxy external images (like Google profile pictures) to bypass CORS
export const proxyImage = async (req, res) => {
  try {
    const { url } = req.query;

    if (!url) {
      return res.status(400).json({ message: 'URL parameter is required' });
    }

    // Validate URL to prevent SSRF attacks
    const allowedDomains = [
      'googleusercontent.com',
      'google.com',
      'github.com',
      'githubusercontent.com'
    ];

    const urlObj = new URL(url);
    const hostname = urlObj.hostname.toLowerCase();
    
    const isAllowed = allowedDomains.some(domain => hostname.includes(domain));
    
    if (!isAllowed) {
      return res.status(403).json({ message: 'Domain not allowed' });
    }

    // Fetch the image
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; HackathonPlatform/1.0)'
      }
    });

    if (!response.ok) {
      return res.status(response.status).json({ message: 'Failed to fetch image' });
    }

    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.startsWith('image/')) {
      return res.status(400).json({ message: 'URL does not point to an image' });
    }

    // Set appropriate headers
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400'); // Cache for 1 day
    res.setHeader('Access-Control-Allow-Origin', '*');

    // Stream the image
    response.body.pipe(res);

  } catch (error) {
    console.error('Proxy image error:', error);
    res.status(500).json({ message: 'Internal server error proxying image' });
  }
};
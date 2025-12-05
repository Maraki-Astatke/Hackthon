import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { query } from '../config/database.js';

// Generate JWT Token
const generateToken = (userId) => {
  return jwt.sign(
    { userId }, 
    process.env.JWT_SECRET, 
    { expiresIn: '7d' }
  );
};

// Register new user
export const register = async (req, res) => {
  try {
    const { email, password, username, role = 'participant' } = req.body;

    const trimmedEmail = email?.trim().toLowerCase();
    const trimmedUsername = username?.trim();

    // Validation
    if (!trimmedEmail || !password) {
      return res.status(400).json({ 
        message: 'Email and password are required' 
      });
    }

    // Check if user already exists
    const existingUser = await query(
      'SELECT id FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($2)',
      [trimmedEmail, trimmedUsername]
    );

    if (existingUser.rows.length > 0) {
      return res.status(400).json({ 
        message: 'User already exists with this email or username' 
      });
    }

    // Hash password
    const saltRounds = 12;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // Create user
    const result = await query(
      `INSERT INTO users (email, password_hash, username, role) 
       VALUES ($1, $2, $3, $4) 
       RETURNING id, email, username, role, profile_picture_url, created_at`,
      [trimmedEmail, hashedPassword, trimmedUsername, role]
    );

    const user = result.rows[0];
    const token = generateToken(user.id);

    res.status(201).json({
      message: 'User registered successfully',
      token,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
        profile_picture_url: user.profile_picture_url
      }
    });

  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ 
      message: 'Internal server error during registration' 
    });
  }
};

// Login user
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    const trimmedEmail = email?.trim().toLowerCase();

    if (!trimmedEmail || !password) {
      return res.status(400).json({ 
        message: 'Email and password are required' 
      });
    }

    // Find user
    const result = await query(
      'SELECT id, email, password_hash, username, role, profile_picture_url FROM users WHERE LOWER(email) = LOWER($1)',
      [trimmedEmail]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ 
        message: 'Invalid email or password' 
      });
    }

    const user = result.rows[0];

    // Check password
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({ 
        message: 'Invalid email or password' 
      });
    }

    // Generate token
    const token = generateToken(user.id);

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
        profile_picture_url: user.profile_picture_url
      }
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ 
      message: 'Internal server error during login' 
    });
  }
};

// Get current user profile
export const getMe = async (req, res) => {
  try {
    // Ensure we return all necessary user fields including role
    const userResult = await query(
      'SELECT id, email, username, role, profile_picture_url, created_at FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        message: 'User not found'
      });
    }

    res.json({
      user: userResult.rows[0]
    });
  } catch (error) {
    console.error('Get me error:', error);
    res.status(500).json({ 
      message: 'Internal server error' 
    });
  }
};

// Request password reset
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const trimmedEmail = email?.trim().toLowerCase();

    if (!trimmedEmail) {
      return res.status(400).json({ 
        message: 'Email is required' 
      });
    }

    // Find user
    const userResult = await query(
      'SELECT id, email, username FROM users WHERE LOWER(email) = LOWER($1)',
      [trimmedEmail]
    );

    // Always return success message (security best practice - don't reveal if email exists)
    if (userResult.rows.length === 0) {
      return res.json({ 
        message: 'If an account with that email exists, a password reset link has been sent.' 
      });
    }

    const user = userResult.rows[0];

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 3600000); // 1 hour from now

    // Invalidate any existing tokens for this user
    await query(
      'UPDATE password_reset_tokens SET used = TRUE WHERE user_id = $1 AND used = FALSE',
      [user.id]
    );

    // Store reset token
    await query(
      'INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES ($1, $2, $3)',
      [user.id, resetToken, expiresAt]
    );

    // Generate reset URL
    const resetUrl = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password?token=${resetToken}`;

    // TODO: Send email with reset link
    // For now, we'll log it (in production, use nodemailer or similar)
    console.log(`Password reset link for ${user.email}: ${resetUrl}`);
    
    // In development, you might want to return the token for testing
    // In production, remove this and only send via email
    if (process.env.NODE_ENV === 'development') {
      console.log(`🔐 Reset Token (DEV ONLY): ${resetToken}`);
    }

    res.json({ 
      message: 'If an account with that email exists, a password reset link has been sent.',
      // Only include in development
      ...(process.env.NODE_ENV === 'development' && { resetUrl })
    });

  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ 
      message: 'Internal server error' 
    });
  }
};

// Reset password with token
export const resetPassword = async (req, res) => {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res.status(400).json({ 
        message: 'Token and password are required' 
      });
    }

    if (password.length < 6) {
      return res.status(400).json({ 
        message: 'Password must be at least 6 characters long' 
      });
    }

    // Find valid token
    const tokenResult = await query(
      `SELECT prt.user_id, prt.expires_at, prt.used, u.email
       FROM password_reset_tokens prt
       JOIN users u ON prt.user_id = u.id
       WHERE prt.token = $1 AND prt.used = FALSE`,
      [token]
    );

    if (tokenResult.rows.length === 0) {
      return res.status(400).json({ 
        message: 'Invalid or expired reset token' 
      });
    }

    const tokenData = tokenResult.rows[0];

    // Check if token is expired
    if (new Date() > new Date(tokenData.expires_at)) {
      return res.status(400).json({ 
        message: 'Reset token has expired' 
      });
    }

    // Hash new password
    const saltRounds = 12;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // Update user password
    await query(
      'UPDATE users SET password_hash = $1 WHERE id = $2',
      [hashedPassword, tokenData.user_id]
    );

    // Mark token as used
    await query(
      'UPDATE password_reset_tokens SET used = TRUE WHERE token = $1',
      [token]
    );

    res.json({ 
      message: 'Password has been reset successfully' 
    });

  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ 
      message: 'Internal server error' 
    });
  }
};

// Google OAuth callback
export const googleCallback = async (req, res) => {
  try {
    // Passport attaches the object returned from done() to req.user
    // We return { user, isNew } from the strategy, so req.user = { user, isNew }
    const oauthData = req.user;
    
    if (!oauthData || !oauthData.user) {
      console.error('Google OAuth callback: No user data found', req.user);
      return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=oauth_failed`);
    }

    const { user, isNew } = oauthData;
    const token = generateToken(user.id);

    // Redirect to frontend with token in URL
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    res.redirect(`${frontendUrl}/oauth-callback?token=${token}&provider=google&isNew=${isNew || false}`);
  } catch (error) {
    console.error('Google OAuth callback error:', error);
    console.error('Error details:', error.message, error.stack);
    res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=oauth_failed`);
  }
};

// GitHub OAuth callback
export const githubCallback = async (req, res) => {
  try {
    // Passport attaches the object returned from done() to req.user
    // We return { user, isNew } from the strategy, so req.user = { user, isNew }
    const oauthData = req.user;
    
    if (!oauthData || !oauthData.user) {
      console.error('GitHub OAuth callback: No user data found', req.user);
      return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=oauth_failed`);
    }

    const { user, isNew } = oauthData;
    const token = generateToken(user.id);

    // Redirect to frontend with token in URL
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    res.redirect(`${frontendUrl}/oauth-callback?token=${token}&provider=github&isNew=${isNew || false}`);
  } catch (error) {
    console.error('GitHub OAuth callback error:', error);
    console.error('Error details:', error.message, error.stack);
    res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=oauth_failed`);
  }
};
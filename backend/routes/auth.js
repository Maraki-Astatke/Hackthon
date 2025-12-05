import express from 'express';
import passport from '../config/passport.js';
import { register, login, getMe, forgotPassword, resetPassword, googleCallback, githubCallback } from '../controllers/authController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

// Public routes
router.post('/register', register);
router.post('/login', login);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);

// OAuth routes
// Google OAuth
router.get('/google', (req, res, next) => {
  console.log('Initiating Google OAuth...');
  console.log('Client ID:', process.env.GOOGLE_CLIENT_ID ? process.env.GOOGLE_CLIENT_ID.substring(0, 20) + '...' : 'NOT SET');
  console.log('Callback URL:', process.env.GOOGLE_CALLBACK_URL || '/api/auth/google/callback');
  passport.authenticate('google', { scope: ['profile', 'email'] })(req, res, next);
});

router.get('/google/callback', 
  (req, res, next) => {
    console.log('Google OAuth callback received, code:', req.query.code);
    passport.authenticate('google', { 
      session: false, 
      failureRedirect: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=oauth_failed` 
    })(req, res, (err) => {
      if (err) {
        console.error('Google OAuth authentication error:', err);
        console.error('Error code:', err.code);
        console.error('Error message:', err.message);
        if (err.code === 'invalid_client') {
          console.error('⚠️  INVALID_CLIENT ERROR - Check:');
          console.error('   1. Client ID matches Google Console');
          console.error('   2. Client Secret matches Google Console');
          console.error('   3. Callback URL in Google Console is: http://localhost:3002/api/auth/google/callback');
          console.error('   4. OAuth consent screen is published (if in production)');
        }
        return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=oauth_failed`);
      }
      next();
    });
  },
  googleCallback
);

// GitHub OAuth
router.get('/github', (req, res, next) => {
  console.log('Initiating GitHub OAuth...');
  passport.authenticate('github', { scope: ['user:email'] })(req, res, next);
});

router.get('/github/callback',
  (req, res, next) => {
    console.log('GitHub OAuth callback received, code:', req.query.code);
    passport.authenticate('github', { 
      session: false, 
      failureRedirect: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=oauth_failed` 
    })(req, res, (err) => {
      if (err) {
        console.error('GitHub OAuth authentication error:', err);
        return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=oauth_failed`);
      }
      next();
    });
  },
  githubCallback
);

// Protected routes (require authentication)
router.get('/me', authenticateToken, getMe);

export default router;
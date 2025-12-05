import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Strategy as GitHubStrategy } from 'passport-github2';
import { query } from './database.js';
import jwt from 'jsonwebtoken';

// Generate JWT Token
const generateToken = (userId) => {
  return jwt.sign(
    { userId },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
};

// Google OAuth Strategy
passport.use(
  new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: process.env.GOOGLE_CALLBACK_URL || '/api/auth/google/callback',
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        console.log('Google OAuth: Profile received successfully');
        const email = profile.emails?.[0]?.value?.toLowerCase();
        const oauthId = profile.id.toString();
        const displayName = profile.displayName || profile.name?.givenName || 'User';
        const profilePicture = profile.photos?.[0]?.value;

        console.log('Google OAuth profile received:', {
          email,
          oauthId,
          displayName,
          hasPicture: !!profilePicture
        });

        if (!email) {
          console.error('Google OAuth: No email found in profile');
          return done(new Error('No email found in Google profile'), null);
        }

        // Check if user exists with this OAuth ID
        let userResult = await query(
          'SELECT * FROM users WHERE oauth_provider = $1 AND oauth_id = $2',
          ['google', oauthId]
        );

        if (userResult.rows.length > 0) {
          // User exists with OAuth
          return done(null, { user: userResult.rows[0], isNew: false });
        }

        // Check if user exists with this email (for account linking)
        userResult = await query(
          'SELECT * FROM users WHERE LOWER(email) = LOWER($1)',
          [email]
        );

        if (userResult.rows.length > 0) {
          // Link OAuth to existing account
          await query(
            'UPDATE users SET oauth_provider = $1, oauth_id = $2 WHERE id = $3',
            ['google', oauthId, userResult.rows[0].id]
          );
          
          // Update profile picture if not set
          if (!userResult.rows[0].profile_picture_url && profilePicture) {
            await query(
              'UPDATE users SET profile_picture_url = $1 WHERE id = $2',
              [profilePicture, userResult.rows[0].id]
            );
          }

          const updatedUser = await query('SELECT * FROM users WHERE id = $1', [userResult.rows[0].id]);
          return done(null, { user: updatedUser.rows[0], isNew: false });
        }

        // Create new user
        const username = displayName.toLowerCase().replace(/\s+/g, '') + Math.floor(Math.random() * 1000);
        const result = await query(
          `INSERT INTO users (email, username, oauth_provider, oauth_id, profile_picture_url, role) 
           VALUES ($1, $2, $3, $4, $5, $6) 
           RETURNING *`,
          [email, username, 'google', oauthId, profilePicture || null, 'participant']
        );

        return done(null, { user: result.rows[0], isNew: true });
      } catch (error) {
        console.error('Google OAuth error:', error);
        console.error('Error stack:', error.stack);
        console.error('Error message:', error.message);
        return done(error, null);
      }
    }
  )
);

// GitHub OAuth Strategy
passport.use(
  new GitHubStrategy(
    {
      clientID: process.env.GITHUB_CLIENT_ID,
      clientSecret: process.env.GITHUB_CLIENT_SECRET,
      callbackURL: process.env.GITHUB_CALLBACK_URL || '/api/auth/github/callback',
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const email = profile.emails?.[0]?.value?.toLowerCase() || profile.username + '@github.noreply';
        const oauthId = profile.id.toString();
        const displayName = profile.displayName || profile.username || 'User';
        const profilePicture = profile.photos?.[0]?.value || profile._json?.avatar_url;

        console.log('GitHub OAuth profile received:', {
          email,
          oauthId,
          displayName,
          username: profile.username,
          hasPicture: !!profilePicture
        });

        // Check if user exists with this OAuth ID
        let userResult = await query(
          'SELECT * FROM users WHERE oauth_provider = $1 AND oauth_id = $2',
          ['github', oauthId]
        );

        if (userResult.rows.length > 0) {
          // User exists with OAuth
          return done(null, { user: userResult.rows[0], isNew: false });
        }

        // Check if user exists with this email (for account linking)
        if (email && !email.includes('@github.noreply')) {
          userResult = await query(
            'SELECT * FROM users WHERE LOWER(email) = LOWER($1)',
            [email]
          );

          if (userResult.rows.length > 0) {
            // Link OAuth to existing account
            await query(
              'UPDATE users SET oauth_provider = $1, oauth_id = $2 WHERE id = $3',
              ['github', oauthId, userResult.rows[0].id]
            );
            
            // Update profile picture if not set
            if (!userResult.rows[0].profile_picture_url && profilePicture) {
              await query(
                'UPDATE users SET profile_picture_url = $1 WHERE id = $2',
                [profilePicture, userResult.rows[0].id]
              );
            }

            const updatedUser = await query('SELECT * FROM users WHERE id = $1', [userResult.rows[0].id]);
            return done(null, { user: updatedUser.rows[0], isNew: false });
          }
        }

        // Create new user
        const username = profile.username || displayName.toLowerCase().replace(/\s+/g, '') + Math.floor(Math.random() * 1000);
        const result = await query(
          `INSERT INTO users (email, username, oauth_provider, oauth_id, profile_picture_url, role) 
           VALUES ($1, $2, $3, $4, $5, $6) 
           RETURNING *`,
          [email, username, 'github', oauthId, profilePicture || null, 'participant']
        );

        return done(null, { user: result.rows[0], isNew: true });
      } catch (error) {
        console.error('GitHub OAuth error:', error);
        console.error('Error stack:', error.stack);
        console.error('Error message:', error.message);
        return done(error, null);
      }
    }
  )
);

export default passport;


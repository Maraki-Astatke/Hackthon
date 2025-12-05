-- Add OAuth fields to users table
-- This migration adds support for OAuth authentication (Google, GitHub)

-- Add OAuth provider and ID columns
ALTER TABLE users 
ADD COLUMN IF NOT EXISTS oauth_provider VARCHAR(50),
ADD COLUMN IF NOT EXISTS oauth_id VARCHAR(255);

-- Make password_hash nullable (OAuth users don't need passwords)
ALTER TABLE users 
ALTER COLUMN password_hash DROP NOT NULL;

-- Create unique index for OAuth provider + ID combination
-- This ensures one OAuth account can only be linked to one user
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_oauth ON users(oauth_provider, oauth_id) 
WHERE oauth_provider IS NOT NULL;

-- Add comment for documentation
COMMENT ON COLUMN users.oauth_provider IS 'OAuth provider name (google, github, etc.)';
COMMENT ON COLUMN users.oauth_id IS 'User ID from OAuth provider';


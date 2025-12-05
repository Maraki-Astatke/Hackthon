-- Fix chat_participants table constraints and indexes
-- This migration addresses the errors with ON CONFLICT and missing fields

-- Add unique constraint to prevent duplicate participants
-- This is required for ON CONFLICT DO NOTHING to work
DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint 
        WHERE conname = 'unique_chat_user'
    ) THEN
        ALTER TABLE chat_participants 
          ADD CONSTRAINT unique_chat_user 
          UNIQUE (chat_id, user_id);
    END IF;
END $$;

-- Add foreign key constraints if they don't exist
DO $$ 
BEGIN
    -- Foreign key to chats table
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint 
        WHERE conname = 'fk_chat_participants_chat'
    ) THEN
        ALTER TABLE chat_participants 
          ADD CONSTRAINT fk_chat_participants_chat 
          FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE;
    END IF;
    
    -- Foreign key to users table
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint 
        WHERE conname = 'fk_chat_participants_user'
    ) THEN
        ALTER TABLE chat_participants 
          ADD CONSTRAINT fk_chat_participants_user 
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;

-- Add indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_chat_participants_chat_id 
  ON chat_participants(chat_id) WHERE is_active = true;
  
CREATE INDEX IF NOT EXISTS idx_chat_participants_user_id 
  ON chat_participants(user_id) WHERE is_active = true;
  
CREATE INDEX IF NOT EXISTS idx_chat_participants_is_active 
  ON chat_participants(is_active) WHERE is_active = true;

-- Set default values for existing rows that might be NULL
UPDATE chat_participants 
SET is_active = true 
WHERE is_active IS NULL;

UPDATE chat_participants 
SET role = 'member' 
WHERE role IS NULL;

-- Add NOT NULL constraints if columns don't have them
DO $$ 
BEGIN
    -- Make is_active NOT NULL with default
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'chat_participants' 
        AND column_name = 'is_active' 
        AND is_nullable = 'YES'
    ) THEN
        ALTER TABLE chat_participants 
          ALTER COLUMN is_active SET DEFAULT true,
          ALTER COLUMN is_active SET NOT NULL;
    END IF;
END $$;


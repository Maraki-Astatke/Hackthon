-- Fix the CHECK constraint on chats.chat_type to allow 'sponsor_team' type
-- This migration drops the existing constraint and creates a new one with all valid chat types

-- Drop the existing constraint if it exists
ALTER TABLE chats 
DROP CONSTRAINT IF EXISTS chats_chat_type_check;

-- Add the correct CHECK constraint with all valid chat type values
ALTER TABLE chats 
ADD CONSTRAINT chats_chat_type_check 
CHECK (chat_type IN (
  'team',
  'hackathon',
  'direct',
  'group',
  'sponsor',
  'sponsor_team'
));

-- Verify the constraint was added
-- You can check with: SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'chats'::regclass AND conname = 'chats_chat_type_check';


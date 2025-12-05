-- Fix the CHECK constraint on chat_participants.role to allow 'sponsor' and 'lead' roles
-- This migration drops the existing constraint and creates a new one with all valid role values

-- Drop the existing constraint if it exists
ALTER TABLE chat_participants 
DROP CONSTRAINT IF EXISTS chat_participants_role_check;

-- Add the correct CHECK constraint with all valid role values
ALTER TABLE chat_participants 
ADD CONSTRAINT chat_participants_role_check 
CHECK (role IN (
  'member',
  'admin',
  'moderator',
  'sponsor',
  'lead'
));

-- Verify the constraint was added
-- You can check with: SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'chat_participants'::regclass AND conname = 'chat_participants_role_check';


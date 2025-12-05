-- Fix the CHECK constraint on chats to allow 'sponsor_team' type
-- This constraint ensures data integrity by requiring specific fields for specific chat types

-- Drop the existing constraint if it exists
ALTER TABLE chats 
DROP CONSTRAINT IF EXISTS chats_check;

-- Add the correct CHECK constraint with all valid chat type combinations
ALTER TABLE chats 
ADD CONSTRAINT chats_check 
CHECK (
  -- Team chats must have team_id
  ((chat_type = 'team') AND (team_id IS NOT NULL)) OR 
  -- Organizer-sponsor chats must have hackathon_id
  ((chat_type = 'organizer_sponsor') AND (hackathon_id IS NOT NULL)) OR 
  -- Mentor-team chats must have team_id
  ((chat_type = 'mentor_team') AND (team_id IS NOT NULL)) OR 
  -- Event-wide chats must have hackathon_id
  ((chat_type = 'event_wide') AND (hackathon_id IS NOT NULL)) OR
  -- Sponsor-team chats must have team_id (hackathon_id is optional but can be set)
  ((chat_type = 'sponsor_team') AND (team_id IS NOT NULL))
);

-- Verify the constraint was added
-- You can check with: SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'chats'::regclass AND conname = 'chats_check';


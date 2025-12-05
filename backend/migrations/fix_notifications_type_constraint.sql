-- Fix the CHECK constraint on notifications.type to allow all notification types we use
-- This migration drops the existing constraint and creates a new one with all valid notification types

-- Drop the existing constraint if it exists
ALTER TABLE notifications 
DROP CONSTRAINT IF EXISTS notifications_type_check;

-- Add the correct CHECK constraint with all valid notification type values
ALTER TABLE notifications 
ADD CONSTRAINT notifications_type_check 
CHECK (type IN (
  'team_invite',
  'team_request',
  'team_request_accepted',
  'team_request_rejected',
  'team_member_joined',
  'event_update',
  'project_feedback',
  'sponsorship_offer',
  'sponsorship_request',
  'sponsorship_approved',
  'sponsorship_rejected',
  'sponsorship_cancelled',
  'chat_message',
  'system_alert',
  'connection_request',
  'connection_approved',
  'connection_declined'
));

-- Verify the constraint was added
-- You can check with: SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'notifications'::regclass AND conname = 'notifications_type_check';


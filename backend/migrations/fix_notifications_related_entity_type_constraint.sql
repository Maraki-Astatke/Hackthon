-- Fix the CHECK constraint on notifications.related_entity_type to allow 'connection_request'
-- This migration drops the existing constraint and creates a new one with all valid related entity types

-- Drop the existing constraint if it exists
ALTER TABLE notifications 
DROP CONSTRAINT IF EXISTS notifications_related_entity_type_check;

-- Add the correct CHECK constraint with all valid related entity type values
ALTER TABLE notifications 
ADD CONSTRAINT notifications_related_entity_type_check 
CHECK (related_entity_type IS NULL OR related_entity_type IN (
  'hackathon',
  'team',
  'project',
  'sponsorship',
  'connection_request'
));

-- Verify the constraint was added
-- You can check with: SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'notifications'::regclass AND conname = 'notifications_related_entity_type_check';


-- Fix the CHECK constraint on hackathon_sponsors.status to allow all valid status values
-- This migration drops the existing constraint (if it exists) and creates a new one with the correct allowed values

-- Drop the existing constraint if it exists
ALTER TABLE hackathon_sponsors 
DROP CONSTRAINT IF EXISTS hackathon_sponsors_status_check;

-- Add the correct CHECK constraint with all valid status values
ALTER TABLE hackathon_sponsors 
ADD CONSTRAINT hackathon_sponsors_status_check 
CHECK (status IN ('pending', 'approved', 'rejected', 'active', 'completed'));

-- Verify the constraint was added
-- You can check with: SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'hackathon_sponsors'::regclass AND conname = 'hackathon_sponsors_status_check';


-- Fix the CHECK constraint on project_evaluations.status to allow all valid status values
-- This migration drops the existing constraint (if it exists) and creates a new one with the correct allowed values

-- Drop the existing constraint if it exists
ALTER TABLE project_evaluations 
DROP CONSTRAINT IF EXISTS project_evaluations_status_check;

-- Add the correct CHECK constraint with all valid status values
ALTER TABLE project_evaluations 
ADD CONSTRAINT project_evaluations_status_check 
CHECK (status IN ('assigned', 'completed', 'conflict'));

-- Verify the constraint was added
-- You can check with: SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'project_evaluations'::regclass AND conname = 'project_evaluations_status_check';


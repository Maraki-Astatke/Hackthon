-- Fix the CHECK constraint on judging_criteria.weight
-- The current constraint limits weight to 0-1, but we want to allow higher weights for more flexibility
-- This migration updates the constraint to allow weights from 0 to 9.99

-- Drop the existing constraint if it exists
ALTER TABLE judging_criteria 
DROP CONSTRAINT IF EXISTS judging_criteria_weight_check;

-- Add a new CHECK constraint that allows weights from 0 to 9.99
-- This allows for more flexible weighting (e.g., 1.5x, 2.0x importance)
ALTER TABLE judging_criteria 
ADD CONSTRAINT judging_criteria_weight_check 
CHECK (weight >= 0 AND weight <= 9.99);

-- Verify the constraint was added
-- You can check with: SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'judging_criteria'::regclass AND conname = 'judging_criteria_weight_check';


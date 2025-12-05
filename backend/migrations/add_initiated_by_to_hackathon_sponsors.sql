-- Add initiated_by column to hackathon_sponsors table
-- This tracks whether the sponsorship was initiated by the sponsor (request) or organizer (direct add)

-- Add the column with default value 'sponsor' for existing records
ALTER TABLE hackathon_sponsors 
ADD COLUMN IF NOT EXISTS initiated_by VARCHAR(20) DEFAULT 'sponsor';

-- Add CHECK constraint to ensure only valid values
ALTER TABLE hackathon_sponsors 
DROP CONSTRAINT IF EXISTS hackathon_sponsors_initiated_by_check;

ALTER TABLE hackathon_sponsors 
ADD CONSTRAINT hackathon_sponsors_initiated_by_check 
CHECK (initiated_by IN ('sponsor', 'organizer'));

-- Update existing records to have 'sponsor' as default (they were all sponsor requests)
UPDATE hackathon_sponsors 
SET initiated_by = 'sponsor' 
WHERE initiated_by IS NULL;

-- Create index for faster queries
CREATE INDEX IF NOT EXISTS idx_hackathon_sponsors_initiated_by ON hackathon_sponsors(initiated_by);


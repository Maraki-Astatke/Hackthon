-- Add resolved_at column to project_evaluations table
-- This allows us to track when conflicts are resolved while keeping the history

ALTER TABLE project_evaluations
ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP WITH TIME ZONE;

-- Create index for faster queries on resolved conflicts
CREATE INDEX IF NOT EXISTS idx_project_evaluations_resolved_at 
ON project_evaluations(resolved_at) 
WHERE resolved_at IS NOT NULL;


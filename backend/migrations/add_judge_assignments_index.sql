-- Optional performance optimization: Composite index for common query pattern
-- This index helps speed up queries that filter by judge_id and status together

CREATE INDEX IF NOT EXISTS idx_project_evaluations_judge_status 
ON project_evaluations(judge_id, status);

-- This index is useful for queries like:
-- SELECT * FROM project_evaluations WHERE judge_id = X AND status = 'assigned'



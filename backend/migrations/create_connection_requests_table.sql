-- Create connection_requests table
-- This table stores requests from sponsors to connect with teams or participants

CREATE TABLE IF NOT EXISTS connection_requests (
    id SERIAL PRIMARY KEY,
    sponsor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('team', 'participant')),
    target_id INTEGER NOT NULL, -- team_id or user_id depending on target_type
    project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, -- Optional: link to project
    message TEXT, -- Sponsor's message explaining why they want to connect
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'expired')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    responded_at TIMESTAMP WITH TIME ZONE,
    response_message TEXT -- Team/participant's response message
);

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_connection_requests_sponsor_id ON connection_requests(sponsor_id);
CREATE INDEX IF NOT EXISTS idx_connection_requests_target ON connection_requests(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_connection_requests_status ON connection_requests(status) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_connection_requests_project_id ON connection_requests(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_connection_requests_created_at ON connection_requests(created_at DESC);

-- Ensure one pending request per sponsor-target combination
-- This is a partial unique index that only applies to pending requests
CREATE UNIQUE INDEX IF NOT EXISTS idx_connection_requests_unique_pending 
ON connection_requests(sponsor_id, target_type, target_id) 
WHERE status = 'pending';

-- Add comments for documentation
COMMENT ON TABLE connection_requests IS 'Stores connection requests from sponsors to teams or participants';
COMMENT ON COLUMN connection_requests.target_type IS 'Type of target: team or participant';
COMMENT ON COLUMN connection_requests.target_id IS 'ID of the team or participant';
COMMENT ON COLUMN connection_requests.status IS 'Request status: pending, approved, declined, or expired';


-- Create mentor_resources table
-- This table stores files (PDFs, videos) uploaded by mentors
CREATE TABLE IF NOT EXISTS mentor_resources (
    id SERIAL PRIMARY KEY,
    mentor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    file_path VARCHAR(500) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_type VARCHAR(50) NOT NULL, -- 'pdf' or 'video'
    file_size BIGINT NOT NULL, -- Size in bytes
    mime_type VARCHAR(100), -- e.g., 'application/pdf', 'video/mp4'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT mentor_resources_file_type_check CHECK (file_type IN ('pdf', 'video'))
);

-- Create mentor_resource_recipients table
-- This junction table links resources to teams (one resource can be shared with multiple teams)
CREATE TABLE IF NOT EXISTS mentor_resource_recipients (
    id SERIAL PRIMARY KEY,
    resource_id INTEGER NOT NULL REFERENCES mentor_resources(id) ON DELETE CASCADE,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    hackathon_id INTEGER NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(resource_id, team_id)
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_mentor_resources_mentor_id ON mentor_resources(mentor_id);
CREATE INDEX IF NOT EXISTS idx_mentor_resources_hackathon_id ON mentor_resources(hackathon_id);
CREATE INDEX IF NOT EXISTS idx_mentor_resources_file_type ON mentor_resources(file_type);
CREATE INDEX IF NOT EXISTS idx_mentor_resources_created_at ON mentor_resources(created_at);

CREATE INDEX IF NOT EXISTS idx_mentor_resource_recipients_resource_id ON mentor_resource_recipients(resource_id);
CREATE INDEX IF NOT EXISTS idx_mentor_resource_recipients_team_id ON mentor_resource_recipients(team_id);
CREATE INDEX IF NOT EXISTS idx_mentor_resource_recipients_hackathon_id ON mentor_resource_recipients(hackathon_id);


-- Create mentor_assignments table
-- This table links mentors to teams for mentoring relationships
CREATE TABLE IF NOT EXISTS mentor_assignments (
    id SERIAL PRIMARY KEY,
    mentor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    hackathon_id INTEGER NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
    assigned_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    UNIQUE(mentor_id, team_id),
    CONSTRAINT mentor_assignments_status_check CHECK (status IN ('active', 'completed', 'cancelled'))
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_mentor_assignments_mentor_id ON mentor_assignments(mentor_id);
CREATE INDEX IF NOT EXISTS idx_mentor_assignments_team_id ON mentor_assignments(team_id);
CREATE INDEX IF NOT EXISTS idx_mentor_assignments_hackathon_id ON mentor_assignments(hackathon_id);
CREATE INDEX IF NOT EXISTS idx_mentor_assignments_status ON mentor_assignments(status);

-- Create mentoring_sessions table
-- This table tracks individual mentoring sessions between mentors and teams
CREATE TABLE IF NOT EXISTS mentoring_sessions (
    id SERIAL PRIMARY KEY,
    mentor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    hackathon_id INTEGER NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    scheduled_at TIMESTAMP WITH TIME ZONE NOT NULL,
    duration_minutes INTEGER DEFAULT 60,
    status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
    meeting_link VARCHAR(500),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT mentoring_sessions_status_check CHECK (status IN ('scheduled', 'completed', 'cancelled', 'in_progress'))
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_mentoring_sessions_mentor_id ON mentoring_sessions(mentor_id);
CREATE INDEX IF NOT EXISTS idx_mentoring_sessions_team_id ON mentoring_sessions(team_id);
CREATE INDEX IF NOT EXISTS idx_mentoring_sessions_hackathon_id ON mentoring_sessions(hackathon_id);
CREATE INDEX IF NOT EXISTS idx_mentoring_sessions_scheduled_at ON mentoring_sessions(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_mentoring_sessions_status ON mentoring_sessions(status);

-- Create mentor_feedback table
-- This table stores feedback provided by mentors to teams
CREATE TABLE IF NOT EXISTS mentor_feedback (
    id SERIAL PRIMARY KEY,
    session_id INTEGER REFERENCES mentoring_sessions(id) ON DELETE SET NULL,
    mentor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    feedback_type VARCHAR(50) NOT NULL DEFAULT 'general',
    feedback_text TEXT NOT NULL,
    rating INTEGER CHECK (rating >= 1 AND rating <= 5),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_mentor_feedback_mentor_id ON mentor_feedback(mentor_id);
CREATE INDEX IF NOT EXISTS idx_mentor_feedback_team_id ON mentor_feedback(team_id);
CREATE INDEX IF NOT EXISTS idx_mentor_feedback_session_id ON mentor_feedback(session_id);
CREATE INDEX IF NOT EXISTS idx_mentor_feedback_project_id ON mentor_feedback(project_id);

-- Create mentor_availability table
-- This table stores mentor availability preferences
CREATE TABLE IF NOT EXISTS mentor_availability (
    id SERIAL PRIMARY KEY,
    mentor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
    is_available BOOLEAN DEFAULT true,
    available_hours_start TIME,
    available_hours_end TIME,
    timezone VARCHAR(50) DEFAULT 'UTC',
    notes TEXT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(mentor_id, hackathon_id)
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_mentor_availability_mentor_id ON mentor_availability(mentor_id);
CREATE INDEX IF NOT EXISTS idx_mentor_availability_hackathon_id ON mentor_availability(hackathon_id);


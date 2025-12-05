-- Create hackathon_mentors table if it doesn't exist
-- This table links mentors to hackathons

CREATE TABLE IF NOT EXISTS hackathon_mentors (
    id SERIAL PRIMARY KEY,
    hackathon_id INTEGER NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
    mentor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(hackathon_id, mentor_id)
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_hackathon_mentors_hackathon_id ON hackathon_mentors(hackathon_id);
CREATE INDEX IF NOT EXISTS idx_hackathon_mentors_mentor_id ON hackathon_mentors(mentor_id);


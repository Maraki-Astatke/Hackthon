-- Create hackathon_judges table if it doesn't exist
-- This table links judges to hackathons

CREATE TABLE IF NOT EXISTS hackathon_judges (
    id SERIAL PRIMARY KEY,
    hackathon_id INTEGER NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
    judge_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(hackathon_id, judge_id)
);

-- Create index for faster queries
CREATE INDEX IF NOT EXISTS idx_hackathon_judges_hackathon_id ON hackathon_judges(hackathon_id);
CREATE INDEX IF NOT EXISTS idx_hackathon_judges_judge_id ON hackathon_judges(judge_id);


-- Create project_evaluations table if it doesn't exist
-- This table tracks which projects are assigned to which judges for evaluation

CREATE TABLE IF NOT EXISTS project_evaluations (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    judge_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    overall_score NUMERIC(4,2),
    overall_feedback TEXT,
    submitted_at TIMESTAMP WITH TIME ZONE,
    status VARCHAR(20) NOT NULL DEFAULT 'assigned',
    UNIQUE(project_id, judge_id),
    CONSTRAINT project_evaluations_status_check CHECK (status IN ('assigned', 'completed', 'conflict'))
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_project_evaluations_project_id ON project_evaluations(project_id);
CREATE INDEX IF NOT EXISTS idx_project_evaluations_judge_id ON project_evaluations(judge_id);
CREATE INDEX IF NOT EXISTS idx_project_evaluations_status ON project_evaluations(status);

-- Create scores table if it doesn't exist
-- This table stores individual scores for each evaluation criterion

CREATE TABLE IF NOT EXISTS scores (
    id SERIAL PRIMARY KEY,
    evaluation_id INTEGER NOT NULL REFERENCES project_evaluations(id) ON DELETE CASCADE,
    criterion_id INTEGER NOT NULL REFERENCES judging_criteria(id) ON DELETE CASCADE,
    score INTEGER NOT NULL CHECK (score >= 0),
    feedback TEXT,
    UNIQUE(evaluation_id, criterion_id)
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_scores_evaluation_id ON scores(evaluation_id);
CREATE INDEX IF NOT EXISTS idx_scores_criterion_id ON scores(criterion_id);

-- Create judging_criteria table if it doesn't exist
-- This table defines the evaluation criteria for projects

CREATE TABLE IF NOT EXISTS judging_criteria (
    id SERIAL PRIMARY KEY,
    hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    weight NUMERIC(3,2) DEFAULT 1.0,
    max_score INTEGER,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for faster queries
CREATE INDEX IF NOT EXISTS idx_judging_criteria_hackathon_id ON judging_criteria(hackathon_id);



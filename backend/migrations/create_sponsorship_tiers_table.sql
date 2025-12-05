-- Create sponsorship_tiers table
-- This table defines the different sponsorship tiers available for hackathons
CREATE TABLE IF NOT EXISTS sponsorship_tiers (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    min_amount DECIMAL(10, 2) NOT NULL,
    benefits TEXT[] DEFAULT ARRAY[]::TEXT[],
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for faster queries
CREATE INDEX IF NOT EXISTS idx_sponsorship_tiers_min_amount ON sponsorship_tiers(min_amount);

-- Insert default sponsorship tiers
INSERT INTO sponsorship_tiers (name, description, min_amount, benefits) VALUES
    (
        'Bronze',
        'Basic sponsorship tier with essential benefits',
        500.00,
        ARRAY['Logo on event website', 'Social media mention', 'Thank you in closing ceremony']
    ),
    (
        'Silver',
        'Enhanced sponsorship tier with increased visibility',
        1500.00,
        ARRAY['All Bronze benefits', 'Logo on event banners', 'Booth space at event', 'Mention in opening ceremony']
    ),
    (
        'Gold',
        'Premium sponsorship tier with maximum exposure',
        5000.00,
        ARRAY['All Silver benefits', 'Keynote speaking opportunity', 'Premium booth location', 'Logo on all promotional materials', 'Dedicated social media posts']
    ),
    (
        'Platinum',
        'Elite sponsorship tier with exclusive benefits',
        10000.00,
        ARRAY['All Gold benefits', 'Title sponsorship opportunity', 'Exclusive networking event', 'Custom branding opportunities', 'Direct access to participants']
    )
ON CONFLICT (name) DO NOTHING;


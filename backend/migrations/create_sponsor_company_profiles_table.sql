-- Create sponsor_company_profiles table
-- This table stores company profile information for sponsors
CREATE TABLE IF NOT EXISTS sponsor_company_profiles (
    id SERIAL PRIMARY KEY,
    sponsor_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    company_name VARCHAR(255) NOT NULL,
    website VARCHAR(500),
    industry VARCHAR(100),
    company_size VARCHAR(50),
    description TEXT,
    contact_email VARCHAR(255),
    contact_phone VARCHAR(50),
    address TEXT,
    founded_year INTEGER,
    logo_url VARCHAR(500),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for faster queries
CREATE INDEX IF NOT EXISTS idx_sponsor_company_profiles_sponsor_id ON sponsor_company_profiles(sponsor_id);

-- Add logo_url column if it doesn't exist (for existing tables)
DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'sponsor_company_profiles' 
        AND column_name = 'logo_url'
    ) THEN
        ALTER TABLE sponsor_company_profiles ADD COLUMN logo_url VARCHAR(500);
    END IF;
END $$;


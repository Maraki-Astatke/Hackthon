-- Fix the logo_url check constraint to allow relative paths
-- Remove the old constraint that only allows full URLs
ALTER TABLE sponsor_company_profiles 
DROP CONSTRAINT IF EXISTS sponsor_company_profiles_logo_url_check;

-- Add a new constraint that allows:
-- 1. NULL values
-- 2. Full URLs (http:// or https://)
-- 3. Relative paths starting with /uploads/
ALTER TABLE sponsor_company_profiles 
ADD CONSTRAINT sponsor_company_profiles_logo_url_check 
CHECK (
  logo_url IS NULL 
  OR logo_url ~ '^https?://' 
  OR logo_url ~ '^/uploads/'
);


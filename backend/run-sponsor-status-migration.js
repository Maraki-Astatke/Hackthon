import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { query } from './config/database.js';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function runMigration() {
  try {
    console.log('🔄 Running migration: fix_hackathon_sponsors_status_constraint.sql');
    
    const migrationPath = join(__dirname, 'migrations', 'fix_hackathon_sponsors_status_constraint.sql');
    const migrationSQL = readFileSync(migrationPath, 'utf8');
    
    // Execute the migration
    await query(migrationSQL);
    
    console.log('✅ Migration completed successfully!');
    console.log('📋 The CHECK constraint on hackathon_sponsors.status has been updated to allow: pending, approved, rejected, active, completed');
    
    // Verify the constraint
    const constraintCheck = await query(`
      SELECT conname, pg_get_constraintdef(oid) as definition
      FROM pg_constraint 
      WHERE conrelid = 'hackathon_sponsors'::regclass 
      AND conname = 'hackathon_sponsors_status_check'
    `);
    
    if (constraintCheck.rows.length > 0) {
      console.log('✅ Constraint verified:', constraintCheck.rows[0].definition);
    } else {
      console.warn('⚠️ Warning: Could not verify constraint exists');
    }
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    console.error('Error details:', error);
    process.exit(1);
  }
}

runMigration();


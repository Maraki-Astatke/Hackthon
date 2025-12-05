import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { query } from './config/database.js';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function fixConstraint() {
  try {
    console.log('🔄 Fixing judging_criteria weight constraint...');
    
    const migrationPath = join(__dirname, 'migrations', 'fix_judging_criteria_weight_constraint.sql');
    const migrationSQL = readFileSync(migrationPath, 'utf8');
    
    // Execute the migration
    await query(migrationSQL);
    
    console.log('✅ Constraint fixed successfully!');
    console.log('📋 Weight can now be between 0 and 9.99 (was previously limited to 0-1)');
    
    // Verify the constraint
    const constraintCheck = await query(`
      SELECT conname, pg_get_constraintdef(oid) as definition
      FROM pg_constraint 
      WHERE conrelid = 'judging_criteria'::regclass 
      AND conname = 'judging_criteria_weight_check'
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

fixConstraint();


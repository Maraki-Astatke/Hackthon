import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { query } from './config/database.js';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function runMigration() {
  try {
    console.log('🔄 Running migration: fix_notifications_related_entity_type_constraint.sql');
    
    const migrationPath = join(__dirname, 'migrations', 'fix_notifications_related_entity_type_constraint.sql');
    const migrationSQL = readFileSync(migrationPath, 'utf8');
    
    // Execute the migration
    await query(migrationSQL);
    
    console.log('✅ Migration completed successfully!');
    console.log('📋 The notifications.related_entity_type constraint has been updated');
    
    // Verify the constraint
    const constraintCheck = await query(`
      SELECT conname, pg_get_constraintdef(oid) as definition
      FROM pg_constraint 
      WHERE conrelid = 'notifications'::regclass 
      AND conname = 'notifications_related_entity_type_check'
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


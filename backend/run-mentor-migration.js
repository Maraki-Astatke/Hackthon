import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { query } from './config/database.js';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function runMentorMigration() {
  try {
    console.log('🔄 Running migration: create_mentor_tables.sql');
    
    const migrationPath = join(__dirname, 'migrations', 'create_mentor_tables.sql');
    const migrationSQL = readFileSync(migrationPath, 'utf8');
    
    // Execute the migration
    await query(migrationSQL);
    
    console.log('✅ Mentor tables migration completed successfully!');
    console.log('📋 Created tables:');
    console.log('   - mentor_assignments');
    console.log('   - mentoring_sessions');
    console.log('   - mentor_feedback');
    console.log('   - mentor_availability');
    
    // Verify tables exist
    const tablesCheck = await query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_name IN ('mentor_assignments', 'mentoring_sessions', 'mentor_feedback', 'mentor_availability')
      ORDER BY table_name;
    `);
    
    if (tablesCheck.rows.length === 4) {
      console.log('✅ All mentor tables verified:', tablesCheck.rows.map(r => r.table_name).join(', '));
    } else {
      console.warn('⚠️ Warning: Some tables may be missing');
      console.log('Found tables:', tablesCheck.rows.map(r => r.table_name).join(', '));
    }
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    console.error('Error details:', error);
    process.exit(1);
  }
}

runMentorMigration();


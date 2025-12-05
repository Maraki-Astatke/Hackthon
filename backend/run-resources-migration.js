import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { query } from './config/database.js';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function runResourcesMigration() {
  try {
    console.log('🔄 Running migration: create_mentor_resources_table.sql');
    
    const migrationPath = join(__dirname, 'migrations', 'create_mentor_resources_table.sql');
    const migrationSQL = readFileSync(migrationPath, 'utf8');
    
    // Execute the migration
    await query(migrationSQL);
    
    console.log('✅ Mentor resources tables migration completed successfully!');
    console.log('📋 Created tables:');
    console.log('   - mentor_resources');
    console.log('   - mentor_resource_recipients');
    
    // Verify tables exist
    const tablesCheck = await query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_name IN ('mentor_resources', 'mentor_resource_recipients')
      ORDER BY table_name;
    `);
    
    if (tablesCheck.rows.length === 2) {
      console.log('✅ All mentor resource tables verified:', tablesCheck.rows.map(r => r.table_name).join(', '));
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

runResourcesMigration();


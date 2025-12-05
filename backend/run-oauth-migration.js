// Run OAuth migration script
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
    console.log('🔄 Running OAuth migration...');
    
    // Read the migration file
    const migrationSQL = readFileSync(
      join(__dirname, 'migrations', 'add_oauth_fields_to_users.sql'),
      'utf8'
    );

    // Execute the migration
    await query(migrationSQL);
    
    console.log('✅ OAuth migration completed successfully!');
    console.log('📝 Added columns: oauth_provider, oauth_id');
    console.log('📝 Made password_hash nullable');
    console.log('📝 Created unique index for OAuth accounts');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  }
}

runMigration();


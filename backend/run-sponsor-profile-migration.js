import { readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { query } from './config/database.js';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function runMigration() {
  try {
    console.log('🔄 Running migration: create_sponsor_company_profiles_table.sql');
    
    const migrationPath = join(__dirname, 'migrations', 'create_sponsor_company_profiles_table.sql');
    const migrationSQL = readFileSync(migrationPath, 'utf8');
    
    // Execute the migration
    await query(migrationSQL);
    
    console.log('✅ Sponsor company profiles table migration completed successfully!');
    console.log('📋 Created/verified table:');
    console.log('   - sponsor_company_profiles');
    
    // Verify table exists
    const tableCheck = await query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'sponsor_company_profiles'
      );
    `);
    
    if (tableCheck.rows[0].exists) {
      console.log('✅ Table verified: sponsor_company_profiles');
      
      // Check table structure
      const columns = await query(`
        SELECT column_name, data_type, character_maximum_length
        FROM information_schema.columns
        WHERE table_name = 'sponsor_company_profiles'
        ORDER BY ordinal_position;
      `);
      
      console.log('📋 Table structure:');
      columns.rows.forEach(col => {
        const length = col.character_maximum_length ? `(${col.character_maximum_length})` : '';
        console.log(`   - ${col.column_name}: ${col.data_type}${length}`);
      });
    } else {
      console.warn('⚠️ Warning: Table may not have been created');
    }
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    console.error('Error details:', error);
    process.exit(1);
  }
}

runMigration();


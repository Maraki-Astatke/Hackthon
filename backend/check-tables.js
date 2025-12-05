import { query } from './config/database.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function checkTables() {
  try {
    console.log('🔍 Checking if judging_criteria table exists...');
    
    // Check if table exists
    const tableCheck = await query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'judging_criteria'
      );
    `);
    
    const tableExists = tableCheck.rows[0].exists;
    
    if (!tableExists) {
      console.log('❌ Table does not exist. Running migration...');
      
      const migrationPath = join(__dirname, 'migrations', 'create_judging_tables.sql');
      const migrationSQL = readFileSync(migrationPath, 'utf8');
      
      await query(migrationSQL);
      console.log('✅ Migration completed!');
    } else {
      console.log('✅ Table exists');
      
      // Check table structure
      const columns = await query(`
        SELECT column_name, data_type, character_maximum_length, numeric_precision, numeric_scale
        FROM information_schema.columns
        WHERE table_name = 'judging_criteria'
        ORDER BY ordinal_position;
      `);
      
      console.log('📋 Table structure:');
      columns.rows.forEach(col => {
        console.log(`  - ${col.column_name}: ${col.data_type}${col.numeric_precision ? `(${col.numeric_precision},${col.numeric_scale})` : ''}`);
      });
    }
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error('Stack:', error.stack);
    process.exit(1);
  }
}

checkTables();


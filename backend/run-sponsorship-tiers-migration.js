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
    console.log('🔄 Running migration: create_sponsorship_tiers_table.sql');
    
    const migrationPath = join(__dirname, 'migrations', 'create_sponsorship_tiers_table.sql');
    const migrationSQL = readFileSync(migrationPath, 'utf8');
    
    // Execute the migration
    await query(migrationSQL);
    
    console.log('✅ Migration completed successfully!');
    console.log('📋 The sponsorship_tiers table has been created with default tiers');
    
    // Verify the table and show tiers
    const tiersCheck = await query(`
      SELECT id, name, min_amount, description
      FROM sponsorship_tiers
      ORDER BY min_amount ASC
    `);
    
    if (tiersCheck.rows.length > 0) {
      console.log('\n📊 Available sponsorship tiers:');
      tiersCheck.rows.forEach(tier => {
        console.log(`  - ${tier.name}: $${parseFloat(tier.min_amount).toLocaleString()} - ${tier.description}`);
      });
    } else {
      console.warn('⚠️ Warning: No tiers found in the table');
    }
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    console.error('Error details:', error);
    process.exit(1);
  }
}

runMigration();


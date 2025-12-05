import { query } from './config/database.js';
import dotenv from 'dotenv';

dotenv.config();

async function removeOrganizerRegistration() {
  try {
    console.log('🔍 Searching for "Ethiopian Innovate" hackathon...');
    
    // Find the hackathon - search for "ethiopian inovate" or similar
    const hackathonResult = await query(
      `SELECT id, name, organizer_id 
       FROM hackathons 
       WHERE LOWER(name) LIKE '%ethiopian%inovate%' 
       OR LOWER(name) LIKE '%ethiopian innovate%'
       OR LOWER(name) LIKE '%ethiopian%innovate%'`,
      []
    );
    
    if (hackathonResult.rows.length === 0) {
      console.log('❌ Hackathon "Ethiopian Innovate" not found');
      console.log('📋 Available hackathons:');
      const allHackathons = await query('SELECT id, name FROM hackathons ORDER BY name', []);
      allHackathons.rows.forEach(h => {
        console.log(`  - ${h.name} (ID: ${h.id})`);
      });
      process.exit(1);
    }
    
    const hackathon = hackathonResult.rows[0];
    console.log(`✅ Found hackathon: "${hackathon.name}" (ID: ${hackathon.id})`);
    console.log(`   Organizer ID: ${hackathon.organizer_id}`);
    
    // Get organizer details
    const organizerResult = await query(
      'SELECT id, username, email, role FROM users WHERE id = $1',
      [hackathon.organizer_id]
    );
    
    if (organizerResult.rows.length === 0) {
      console.log('❌ Organizer not found');
      process.exit(1);
    }
    
    const organizer = organizerResult.rows[0];
    console.log(`   Organizer: ${organizer.username} (${organizer.email})`);
    
    // Check if organizer is registered as a participant
    const registrationResult = await query(
      'SELECT id, user_id, hackathon_id, status, registration_date FROM registrations WHERE user_id = $1 AND hackathon_id = $2',
      [hackathon.organizer_id, hackathon.id]
    );
    
    if (registrationResult.rows.length === 0) {
      console.log('ℹ️  Organizer is not registered as a participant in this hackathon');
      process.exit(0);
    }
    
    const registration = registrationResult.rows[0];
    console.log(`⚠️  Found registration: ID ${registration.id}, Status: ${registration.status}, Date: ${registration.registration_date}`);
    
    // Delete the registration
    console.log('🗑️  Removing organizer registration...');
    await query(
      'DELETE FROM registrations WHERE id = $1',
      [registration.id]
    );
    
    console.log('✅ Successfully removed organizer registration from the hackathon');
    console.log(`   Registration ID ${registration.id} has been deleted`);
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error('Stack:', error.stack);
    process.exit(1);
  }
}

removeOrganizerRegistration();


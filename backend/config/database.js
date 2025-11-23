import pg from 'pg';
import dotenv from 'dotenv';

const { Pool } = pg;
dotenv.config();

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

// Test connection
pool.on('connect', () => {
  console.log('✅ Connected to PostgreSQL database');
});

pool.on('error', (err) => {
  console.error('❌ Database connection error:', err);
});

// Test function to verify connection
const testConnection = async () => {
  try {
    const result = await pool.query('SELECT NOW()');
    console.log('📊 Database connection test successful:', result.rows[0].now);
  } catch (error) {
    console.error('❌ Database connection test failed:', error.message);
  }
};

// Call test on startup
testConnection();

export const query = (text, params) => pool.query(text, params);
export { pool };
export default pool;
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { query } from './config/database.js';

// Import routes
import authRoutes from './routes/auth.js';
import hackathonRoutes from './routes/hackathons.js';
import userRoutes from './routes/users.js';
import teamRoutes from './routes/teams.js';
import projectRoutes from './routes/projects.js';
import judgingRoutes from './routes/judging.js';  // Add this line

dotenv.config();

const app = express();

// CORS configuration
app.use(cors());

// Middleware
app.use(express.json());

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/hackathons', hackathonRoutes);
app.use('/api/users', userRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/judging', judgingRoutes);  // Add this line

// Test route
app.get('/api/health', (req, res) => {
  res.json({ 
    message: '🚀 Hackathon Platform API is running!',
    timestamp: new Date().toISOString()
  });
});

// Database test route
app.get('/api/test-db', async (req, res) => {
  try {
    const result = await query('SELECT NOW() as current_time');
    const usersCount = await query('SELECT COUNT(*) FROM users');
    
    res.json({
      success: true,
      message: '✅ Database connection successful!',
      database_time: result.rows[0].current_time,
      users_count: parseInt(usersCount.rows[0].count),
      status: 'All systems operational 🚀'
    });
  } catch (error) {
    console.error('❌ Database test failed:', error);
    res.status(500).json({
      success: false,
      message: '❌ Database connection failed',
      error: error.message
    });
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    message: '🔍 Route not found',
    path: req.originalUrl,
    availableRoutes: [
      'GET /api/health',
      'GET /api/test-db',
      'POST /api/auth/register',
      'POST /api/auth/login', 
      'GET /api/auth/me',
      'GET /api/hackathons',
      'GET /api/hackathons/:id',
      'POST /api/hackathons',
      'PUT /api/hackathons/:id',
      'DELETE /api/hackathons/:id',
      'GET /api/hackathons/my/hackathons',
      'GET /api/hackathons/my/registrations',
      'POST /api/hackathons/register',
      'GET /api/users/search',
      'GET /api/users/:id',
      'GET /api/users/profile/me',
      'PUT /api/users/profile',
      'PUT /api/users/password',
      'POST /api/teams',
      'GET /api/teams',
      'GET /api/teams/:id',
      'GET /api/teams/my-teams',
      'POST /api/teams/:id/join',
      'POST /api/teams/:id/request',
      'POST /api/projects',
      'GET /api/projects',
      'GET /api/projects/:id',
      'GET /api/projects/team/project',
      'PUT /api/projects/:id',
      'DELETE /api/projects/:id',
      'POST /api/judging/assignments',
      'GET /api/judging/my-assignments',
      'POST /api/judging/evaluations',
      'GET /api/judging/evaluations/:id',
      'POST /api/judging/conflicts',
      'GET /api/judging/results'
    ]
  });
});

// Error handler
app.use((error, req, res, next) => {
  console.error('❌ Server error:', error);
  res.status(500).json({
    message: 'Internal server error',
    error: process.env.NODE_ENV === 'development' ? error.message : 'Something went wrong'
  });
});

// Start server
const PORT = process.env.PORT || 3002;
app.listen(PORT, () => {
  console.log(`🎯 Server running on port ${PORT}`);
  console.log(`📊 Database: ${process.env.DB_NAME}`);
  console.log(`🔐 Auth routes: http://localhost:${PORT}/api/auth`);
  console.log(`🏆 Hackathon routes: http://localhost:${PORT}/api/hackathons`);
  console.log(`👤 User routes: http://localhost:${PORT}/api/users`);
  console.log(`👥 Team routes: http://localhost:${PORT}/api/teams`);
  console.log(`💻 Project routes: http://localhost:${PORT}/api/projects`);
  console.log(`⚖️ Judging routes: http://localhost:${PORT}/api/judging`);
  console.log(`🌐 Health check: http://localhost:${PORT}/api/health`);
});
import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { query } from './config/database.js';
import passport from './config/passport.js';
import jwt from 'jsonwebtoken';
import { createNotification } from './controllers/notificationController.js';
import { setIO } from './services/socketService.js';

// Import routes
import authRoutes from './routes/auth.js';
import hackathonRoutes from './routes/hackathons.js';
import userRoutes from './routes/users.js';
import teamRoutes from './routes/teams.js';
import projectRoutes from './routes/projects.js';
import judgingRoutes from './routes/judging.js';
import mentorRoutes from './routes/mentors.js';
import organizerMentorRoutes from './routes/organizerMentors.js';
import organizerSponsorshipRoutes from './routes/organizerSponsorships.js';
import organizerAdvertisementRoutes from './routes/organizerAdvertisements.js';
import certificateRoutes from './routes/certificates.js';
import sponsorRoutes from './routes/sponsors.js';
import chatRoutes from './routes/chat.js';
import notificationRoutes from './routes/notifications.js';

dotenv.config();

const app = express();
const server = http.createServer(app);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize Socket.io
const io = new Server(server, {
  cors: {
    origin: function (origin, callback) {
      if (!origin) return callback(null, true);
      if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
        return callback(null, true);
      }
      callback(null, true);
    },
    credentials: true,
    methods: ['GET', 'POST']
  }
});

// Set io instance for use in other modules
setIO(io);

// CORS configuration
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    // Allow localhost on any port (for development)
    if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
      return callback(null, true);
    }
    
    // In production, you can add your frontend domain here
    callback(null, true);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  exposedHeaders: ['Content-Range', 'X-Content-Range']
};

app.use(cors(corsOptions));

// Middleware
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Initialize Passport
app.use(passport.initialize());

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/hackathons', hackathonRoutes);
app.use('/api/users', userRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/judging', judgingRoutes);
app.use('/api/mentors', mentorRoutes);
app.use('/api/organizer/mentors', organizerMentorRoutes);
app.use('/api/organizer/sponsorships', organizerSponsorshipRoutes);
app.use('/api/organizer/advertisements', organizerAdvertisementRoutes);
app.use('/api/certificates', certificateRoutes);
app.use('/api/sponsors', sponsorRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/notifications', notificationRoutes);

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
      'PUT /api/teams/:id',
      'DELETE /api/teams/:id',
      'POST /api/teams/:id/join',
      'POST /api/teams/:id/leave',
      'POST /api/teams/:id/request',
      'POST /api/teams/:id/transfer-leadership',
      'POST /api/teams/:id/requests/:requestId/accept',
      'POST /api/teams/:id/requests/:requestId/reject',
      'DELETE /api/teams/:id/members/:userId',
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
      'GET /api/judging/results',
      'GET /api/mentors/stats',
      'GET /api/mentors/sessions/upcoming',
      'GET /api/mentors/sessions',
      'GET /api/mentors/teams',
      'GET /api/mentors/availability',
      'PUT /api/mentors/availability'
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

// Socket.io authentication middleware
io.use(async (socket, next) => {
  const token = socket.handshake.auth.token;
  
  if (!token) {
    return next(new Error('Authentication error: No token provided'));
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.userId;
    
    if (!userId) {
      return next(new Error('Invalid token: missing userId'));
    }
    
    // Get user info from database
    const userResult = await query(
      'SELECT id, username, email FROM users WHERE id = $1',
      [userId]
    );
    
    if (userResult.rows.length === 0) {
      return next(new Error('User not found'));
    }
    
    socket.username = userResult.rows[0].username;
    socket.userId = userResult.rows[0].id;
    next();
  } catch (error) {
    next(new Error('Authentication error: Invalid token'));
  }
});

// Socket.io connection handling
io.on('connection', (socket) => {
  console.log(`User connected: ${socket.username} (${socket.userId})`);

  // Join user-specific room for notifications
  const userRoom = `user-${socket.userId}`;
  socket.join(userRoom);

  // Join team chat room
  socket.on('join-team-chat', async (teamId) => {
    try {
      // Verify user is a team member
      const memberCheck = await query(
        'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
        [teamId, socket.userId]
      );

      if (memberCheck.rows.length === 0) {
        socket.emit('error', { message: 'You must be a team member to join the chat' });
        return;
      }

      const room = `team-${teamId}`;
      socket.join(room);
      socket.currentTeam = teamId;
      
      console.log(`User ${socket.username} joined team chat: ${room}`);
      socket.emit('joined-team-chat', { teamId });
    } catch (error) {
      console.error('Join team chat error:', error);
      socket.emit('error', { message: 'Failed to join team chat' });
    }
  });

  // Leave team chat room
  socket.on('leave-team-chat', (teamId) => {
    const room = `team-${teamId}`;
    socket.leave(room);
    socket.currentTeam = null;
    console.log(`User ${socket.username} left team chat: ${room}`);
  });

  // Send message
  socket.on('send-message', async (data) => {
    try {
      const { teamId, message } = data;

      if (!message || !message.trim()) {
        socket.emit('error', { message: 'Message cannot be empty' });
        return;
      }

      // Verify user is a team member
      const memberCheck = await query(
        'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
        [teamId, socket.userId]
      );

      if (memberCheck.rows.length === 0) {
        socket.emit('error', { message: 'You must be a team member to send messages' });
        return;
      }

      // Get or create chat
      let chatResult = await query(
        'SELECT id FROM chats WHERE team_id = $1',
        [teamId]
      );

      let chatId;
      if (chatResult.rows.length === 0) {
        // Get team lead for created_by
        const teamLeadResult = await query(
          'SELECT user_id FROM team_members WHERE team_id = $1 AND role = $2',
          [teamId, 'lead']
        );
        const createdBy = teamLeadResult.rows[0]?.user_id || socket.userId;

        // Try different combinations - chat_type and created_by are required, updated_at is optional
        let createResult;
        try {
          // Try with chat_type, created_by, and updated_at
          createResult = await query(
            `INSERT INTO chats (team_id, chat_type, created_by, created_at, updated_at)
             VALUES ($1, 'team', $2, NOW(), NOW())
             RETURNING id`,
            [teamId, createdBy]
          );
        } catch (error) {
          // Fallback: chat_type and created_by required, but updated_at doesn't exist
          createResult = await query(
            `INSERT INTO chats (team_id, chat_type, created_by, created_at)
             VALUES ($1, 'team', $2, NOW())
             RETURNING id`,
            [teamId, createdBy]
          );
        }
        chatId = createResult.rows[0].id;

        // Add all team members as participants
        const membersResult = await query(
          'SELECT user_id, role FROM team_members WHERE team_id = $1',
          [teamId]
        );

        for (const member of membersResult.rows) {
          // Check if participant already exists
          const existingParticipant = await query(
            'SELECT id FROM chat_participants WHERE chat_id = $1 AND user_id = $2',
            [chatId, member.user_id]
          );

          if (existingParticipant.rows.length === 0) {
            await query(
              `INSERT INTO chat_participants (chat_id, user_id, joined_at, is_active, role)
               VALUES ($1, $2, NOW(), true, $3)`,
              [chatId, member.user_id, member.role || 'member']
            );
          } else {
            // Reactivate if they were inactive
            await query(
              `UPDATE chat_participants 
               SET is_active = true, joined_at = NOW(), left_at = NULL 
               WHERE chat_id = $1 AND user_id = $2`,
              [chatId, member.user_id]
            );
          }
        }
      } else {
        chatId = chatResult.rows[0].id;
      }

      // Insert message - use existing columns if new ones don't exist
      // Try with new columns first, fallback to old columns
      let messageResult;
      try {
        messageResult = await query(
          `INSERT INTO messages (chat_id, sender_id, message, created_at)
           VALUES ($1, $2, $3, NOW())
           RETURNING *`,
          [chatId, socket.userId, message.trim()]
        );
      } catch (error) {
        // Fallback to existing column names
        messageResult = await query(
          `INSERT INTO messages (chat_id, user_id, content, sent_at)
           VALUES ($1, $2, $3, NOW())
           RETURNING *`,
          [chatId, socket.userId, message.trim()]
        );
      }

      // Update chat updated_at if column exists
      try {
        await query(
          'UPDATE chats SET updated_at = NOW() WHERE id = $1',
          [chatId]
        );
      } catch (error) {
        // Ignore if updated_at column doesn't exist
        console.log('Note: chats table does not have updated_at column');
      }

      const msg = messageResult.rows[0];
      const newMessage = {
        id: msg.id,
        chat_id: msg.chat_id,
        sender_id: msg.sender_id || msg.user_id,
        message: msg.message || msg.content,
        created_at: msg.created_at || msg.sent_at,
        username: socket.username
      };

      // Broadcast to all team members in the room
      const room = `team-${teamId}`;
      io.to(room).emit('new-message', newMessage);

      // Get all team members to notify those not in the chat
      const allMembersResult = await query(
        'SELECT user_id FROM team_members WHERE team_id = $1',
        [teamId]
      );

      // Get team name for notification
      const teamResult = await query(
        'SELECT name FROM teams WHERE id = $1',
        [teamId]
      );
      const teamName = teamResult.rows[0]?.name || 'Team';

      // Notify team members who are not currently in the chat room
      for (const member of allMembersResult.rows) {
        // Skip the sender
        if (member.user_id === socket.userId) continue;

        // Check if member is in the room (they would have received the message already)
        const socketsInRoom = await io.in(room).fetchSockets();
        const isInRoom = socketsInRoom.some(s => s.userId === member.user_id);

        if (!isInRoom) {
          // Create notification for offline/away team members
          try {
            const notification = await createNotification(member.user_id, {
              title: 'New Team Message',
              message: `${socket.username} sent a message in ${teamName}`,
              type: 'chat_message',
              related_entity_type: 'team',
              related_entity_id: teamId,
              action_url: `/teams/${teamId}`
            });

            // Emit real-time notification to user if they're online
            io.to(`user-${member.user_id}`).emit('new-notification', notification);
          } catch (error) {
            console.error('Error creating chat notification:', error);
          }
        }
      }

      console.log(`Message sent in team ${teamId} by ${socket.username}`);
    } catch (error) {
      console.error('Send message error:', error);
      console.error('Error details:', {
        message: error.message,
        stack: error.stack,
        teamId: data?.teamId,
        userId: socket.userId
      });
      socket.emit('error', { 
        message: 'Failed to send message',
        details: error.message 
      });
    }
  });

  // Typing indicator
  socket.on('typing', (data) => {
    const { teamId } = data;
    const room = `team-${teamId}`;
    socket.to(room).emit('user-typing', {
      userId: socket.userId,
      username: socket.username
    });
  });

  socket.on('stop-typing', (data) => {
    const { teamId } = data;
    const room = `team-${teamId}`;
    socket.to(room).emit('user-stopped-typing', {
      userId: socket.userId
    });
  });

  // ========== SPONSOR-TEAM CHAT HANDLERS ==========

  // Join sponsor-team chat room
  socket.on('join-sponsor-team-chat', async (teamId) => {
    try {
      // Verify user is team member or approved sponsor
      const memberCheck = await query(
        'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
        [teamId, socket.userId]
      );

      const isTeamMember = memberCheck.rows.length > 0;
      let isSponsor = false;

      if (!isTeamMember) {
        const sponsorCheck = await query(
          `SELECT cr.id FROM connection_requests cr
           WHERE cr.target_type = 'team' 
           AND cr.target_id = $1 
           AND cr.sponsor_id = $2 
           AND cr.status = 'approved'`,
          [teamId, socket.userId]
        );
        isSponsor = sponsorCheck.rows.length > 0;
      }

      if (!isTeamMember && !isSponsor) {
        socket.emit('error', { message: 'You must be a team member or approved sponsor to join this chat' });
        return;
      }

      const room = `sponsor-team-${teamId}`;
      socket.join(room);
      socket.currentSponsorTeam = teamId;
      
      console.log(`User ${socket.username} joined sponsor-team chat: ${room}`);
      socket.emit('joined-sponsor-team-chat', { teamId });
    } catch (error) {
      console.error('Join sponsor-team chat error:', error);
      socket.emit('error', { message: 'Failed to join sponsor-team chat' });
    }
  });

  // Leave sponsor-team chat room
  socket.on('leave-sponsor-team-chat', (teamId) => {
    const room = `sponsor-team-${teamId}`;
    socket.leave(room);
    socket.currentSponsorTeam = null;
    console.log(`User ${socket.username} left sponsor-team chat: ${room}`);
  });

  // Send message in sponsor-team chat
  socket.on('send-sponsor-team-message', async (data) => {
    try {
      const { teamId, message } = data;

      if (!message || !message.trim()) {
        socket.emit('error', { message: 'Message cannot be empty' });
        return;
      }

      // Verify user has access
      const memberCheck = await query(
        'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
        [teamId, socket.userId]
      );

      const isTeamMember = memberCheck.rows.length > 0;
      let isSponsor = false;

      if (!isTeamMember) {
        const sponsorCheck = await query(
          `SELECT cr.id FROM connection_requests cr
           WHERE cr.target_type = 'team' 
           AND cr.target_id = $1 
           AND cr.sponsor_id = $2 
           AND cr.status = 'approved'`,
          [teamId, socket.userId]
        );
        isSponsor = sponsorCheck.rows.length > 0;
      }

      if (!isTeamMember && !isSponsor) {
        socket.emit('error', { message: 'You must be a team member or approved sponsor to send messages' });
        return;
      }

      // Get or create sponsor-team chat
      let chatResult = await query(
        `SELECT id FROM chats 
         WHERE team_id = $1 AND chat_type = 'sponsor_team'`,
        [teamId]
      );

      let chatId;
      if (chatResult.rows.length === 0) {
        const teamResult = await query(
          'SELECT hackathon_id FROM teams WHERE id = $1',
          [teamId]
        );
        const hackathonId = teamResult.rows[0]?.hackathon_id;

        let createResult;
        try {
          createResult = await query(
            `INSERT INTO chats (team_id, hackathon_id, chat_type, created_by, created_at, updated_at)
             VALUES ($1, $2, 'sponsor_team', $3, NOW(), NOW())
             RETURNING id`,
            [teamId, hackathonId, socket.userId]
          );
        } catch (error) {
          createResult = await query(
            `INSERT INTO chats (team_id, hackathon_id, chat_type, created_by, created_at)
             VALUES ($1, $2, 'sponsor_team', $3, NOW())
             RETURNING id`,
            [teamId, hackathonId, socket.userId]
          );
        }
        chatId = createResult.rows[0].id;

        // Add participants
        const membersResult = await query(
          'SELECT user_id, role FROM team_members WHERE team_id = $1',
          [teamId]
        );

        for (const member of membersResult.rows) {
          await query(
            `INSERT INTO chat_participants (chat_id, user_id, joined_at, is_active, role)
             VALUES ($1, $2, NOW(), true, $3)
             ON CONFLICT (chat_id, user_id) DO UPDATE 
             SET is_active = true, joined_at = NOW()`,
            [chatId, member.user_id, member.role || 'member']
          );
        }

        const sponsorsResult = await query(
          `SELECT DISTINCT sponsor_id FROM connection_requests
           WHERE target_type = 'team' AND target_id = $1 AND status = 'approved'`,
          [teamId]
        );

        for (const sponsor of sponsorsResult.rows) {
          await query(
            `INSERT INTO chat_participants (chat_id, user_id, joined_at, is_active, role)
             VALUES ($1, $2, NOW(), true, 'sponsor')
             ON CONFLICT (chat_id, user_id) DO UPDATE 
             SET is_active = true, joined_at = NOW()`,
            [chatId, sponsor.sponsor_id]
          );
        }
      } else {
        chatId = chatResult.rows[0].id;
      }

      // Insert message
      let messageResult;
      try {
        messageResult = await query(
          `INSERT INTO messages (chat_id, sender_id, message, created_at)
           VALUES ($1, $2, $3, NOW())
           RETURNING *`,
          [chatId, socket.userId, message.trim()]
        );
      } catch (error) {
        messageResult = await query(
          `INSERT INTO messages (chat_id, user_id, content, sent_at)
           VALUES ($1, $2, $3, NOW())
           RETURNING *`,
          [chatId, socket.userId, message.trim()]
        );
      }

      // Update chat updated_at if exists
      try {
        await query('UPDATE chats SET updated_at = NOW() WHERE id = $1', [chatId]);
      } catch (error) {
        // Ignore
      }

      const msg = messageResult.rows[0];
      const newMessage = {
        id: msg.id,
        chat_id: msg.chat_id,
        sender_id: msg.sender_id || msg.user_id,
        message: msg.message || msg.content,
        created_at: msg.created_at || msg.sent_at,
        username: socket.username
      };

      // Broadcast to sponsor-team chat room
      const room = `sponsor-team-${teamId}`;
      io.to(room).emit('new-sponsor-team-message', newMessage);

      // Get all chat participants (team members + sponsors) to notify those not in the chat
      const participantsResult = await query(
        `SELECT DISTINCT cp.user_id 
         FROM chat_participants cp
         WHERE cp.chat_id = $1 AND cp.is_active = true`,
        [chatId]
      );

      // Get team name for notification
      const teamResult = await query(
        'SELECT name FROM teams WHERE id = $1',
        [teamId]
      );
      const teamName = teamResult.rows[0]?.name || 'Team';

      // Notify participants who are not currently in the chat room
      for (const participant of participantsResult.rows) {
        // Skip the sender
        if (participant.user_id === socket.userId) continue;

        // Check if participant is in the room (they would have received the message already)
        const socketsInRoom = await io.in(room).fetchSockets();
        const isInRoom = socketsInRoom.some(s => s.userId === participant.user_id);

        if (!isInRoom) {
          // Create notification for offline/away participants
          try {
            // Determine notification message based on sender role
            let notificationMessage;
            if (isSponsor) {
              notificationMessage = `${socket.username} (Sponsor) sent a message in ${teamName}`;
            } else {
              notificationMessage = `${socket.username} sent a message in ${teamName}`;
            }

            const notification = await createNotification(participant.user_id, {
              title: 'New Sponsor-Team Message',
              message: notificationMessage,
              type: 'sponsor_team_chat_message',
              related_entity_type: 'team',
              related_entity_id: teamId,
              action_url: `/teams/${teamId}?chat=sponsor`
            });

            // Emit real-time notification to user if they're online
            io.to(`user-${participant.user_id}`).emit('new-notification', notification);
          } catch (error) {
            console.error('Error creating sponsor-team chat notification:', error);
          }
        }
      }

      console.log(`Message sent in sponsor-team chat ${teamId} by ${socket.username}`);
    } catch (error) {
      console.error('Send sponsor-team message error:', error);
      socket.emit('error', { 
        message: 'Failed to send message',
        details: error.message 
      });
    }
  });

  // Typing indicator for sponsor-team chat
  socket.on('sponsor-team-typing', (data) => {
    const { teamId } = data;
    const room = `sponsor-team-${teamId}`;
    socket.to(room).emit('sponsor-team-user-typing', {
      userId: socket.userId,
      username: socket.username
    });
  });

  socket.on('sponsor-team-stop-typing', (data) => {
    const { teamId } = data;
    const room = `sponsor-team-${teamId}`;
    socket.to(room).emit('sponsor-team-user-stopped-typing', {
      userId: socket.userId
    });
  });

  socket.on('disconnect', () => {
    console.log(`User disconnected: ${socket.username}`);
    socket.leave(userRoom);
  });
});

// Start server
const PORT = process.env.PORT || 3002;
server.listen(PORT, () => {
  console.log(`🎯 Server running on port ${PORT}`);
  console.log(`📊 Database: ${process.env.DB_NAME}`);
  console.log(`🔐 Auth routes: http://localhost:${PORT}/api/auth`);
  console.log(`🏆 Hackathon routes: http://localhost:${PORT}/api/hackathons`);
  console.log(`👤 User routes: http://localhost:${PORT}/api/users`);
  console.log(`👥 Team routes: http://localhost:${PORT}/api/teams`);
  console.log(`💻 Project routes: http://localhost:${PORT}/api/projects`);
  console.log(`⚖️ Judging routes: http://localhost:${PORT}/api/judging`);
  console.log(`🎓 Mentor routes: http://localhost:${PORT}/api/mentors`);
  console.log(`💬 Chat routes: http://localhost:${PORT}/api/chat`);
  console.log(`🌐 Health check: http://localhost:${PORT}/api/health`);
  console.log(`🔌 Socket.io ready on port ${PORT}`);
});
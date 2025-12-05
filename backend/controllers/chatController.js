import { query } from '../config/database.js';
import { createNotification } from './notificationController.js';
import { getIO } from '../services/socketService.js';

// Get or create chat for a team
export const getOrCreateTeamChat = async (req, res) => {
  try {
    const { teamId } = req.params;
    const userId = req.user.id;

    // Verify user is a team member
    const memberCheck = await query(
      'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, userId]
    );

    if (memberCheck.rows.length === 0) {
      return res.status(403).json({
        message: 'You must be a team member to access the chat'
      });
    }

    // Check if chat exists for this team
    let chatResult = await query(
      'SELECT * FROM chats WHERE team_id = $1',
      [teamId]
    );

    let chat;
    if (chatResult.rows.length === 0) {
      // Get team lead for created_by
      const teamLeadResult = await query(
        'SELECT user_id FROM team_members WHERE team_id = $1 AND role = $2',
        [teamId, 'lead']
      );
      const createdBy = teamLeadResult.rows[0]?.user_id || userId;

      // Create new chat for team - chat_type and created_by are required, updated_at is optional
      let createResult;
      try {
        // Try with chat_type, created_by, and updated_at
        createResult = await query(
          `INSERT INTO chats (team_id, chat_type, created_by, created_at, updated_at)
           VALUES ($1, 'team', $2, NOW(), NOW())
           RETURNING *`,
          [teamId, createdBy]
        );
      } catch (error) {
        // Fallback: chat_type and created_by required, but updated_at doesn't exist
        createResult = await query(
          `INSERT INTO chats (team_id, chat_type, created_by, created_at)
           VALUES ($1, 'team', $2, NOW())
           RETURNING *`,
          [teamId, createdBy]
        );
      }
      chat = createResult.rows[0];

      // Add all team members as participants
      const membersResult = await query(
        'SELECT user_id, role FROM team_members WHERE team_id = $1',
        [teamId]
      );

      for (const member of membersResult.rows) {
        // Check if participant already exists
        const existingParticipant = await query(
          'SELECT id FROM chat_participants WHERE chat_id = $1 AND user_id = $2',
          [chat.id, member.user_id]
        );

        if (existingParticipant.rows.length === 0) {
          await query(
            `INSERT INTO chat_participants (chat_id, user_id, joined_at, is_active, role)
             VALUES ($1, $2, NOW(), true, $3)`,
            [chat.id, member.user_id, member.role || 'member']
          );
        } else {
          // Reactivate if they were inactive
          await query(
            `UPDATE chat_participants 
             SET is_active = true, joined_at = NOW(), left_at = NULL 
             WHERE chat_id = $1 AND user_id = $2`,
            [chat.id, member.user_id]
          );
        }
      }
    } else {
      chat = chatResult.rows[0];

      // Ensure user is a participant
      const participantCheck = await query(
        'SELECT id, is_active FROM chat_participants WHERE chat_id = $1 AND user_id = $2',
        [chat.id, userId]
      );

      if (participantCheck.rows.length === 0) {
        // Get user's role in team
        const memberRole = await query(
          'SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2',
          [teamId, userId]
        );
        
        await query(
          `INSERT INTO chat_participants (chat_id, user_id, joined_at, is_active, role)
           VALUES ($1, $2, NOW(), true, $3)`,
          [chat.id, userId, memberRole.rows[0]?.role || 'member']
        );
      } else if (!participantCheck.rows[0].is_active) {
        // Reactivate if they were inactive
        await query(
          `UPDATE chat_participants 
           SET is_active = true, joined_at = NOW(), left_at = NULL 
           WHERE chat_id = $1 AND user_id = $2`,
          [chat.id, userId]
        );
      }
    }

    res.json({ chat });
  } catch (error) {
    console.error('Get or create chat error:', error);
    res.status(500).json({
      message: 'Internal server error'
    });
  }
};

// Get chat messages
export const getChatMessages = async (req, res) => {
  try {
    const { teamId } = req.params;
    const userId = req.user.id;
    const { limit = 50, offset = 0 } = req.query;

    // Verify user is a team member
    const memberCheck = await query(
      'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, userId]
    );

    if (memberCheck.rows.length === 0) {
      return res.status(403).json({
        message: 'You must be a team member to access messages'
      });
    }

    // Get chat for team
    const chatResult = await query(
      'SELECT id FROM chats WHERE team_id = $1',
      [teamId]
    );

    if (chatResult.rows.length === 0) {
      return res.json({ messages: [] });
    }

    const chatId = chatResult.rows[0].id;

    // Get messages - handle both old and new column names
    const messagesResult = await query(
      `SELECT m.*, u.username, u.email
       FROM messages m
       JOIN users u ON COALESCE(m.sender_id, m.user_id) = u.id
       WHERE m.chat_id = $1
       ORDER BY COALESCE(m.created_at, m.sent_at) DESC
       LIMIT $2 OFFSET $3`,
      [chatId, limit, offset]
    );

    // Reverse to get chronological order and normalize column names
    const messages = messagesResult.rows.reverse().map(msg => ({
      id: msg.id,
      chat_id: msg.chat_id,
      sender_id: msg.sender_id || msg.user_id,
      message: msg.message || msg.content,
      created_at: msg.created_at || msg.sent_at,
      username: msg.username,
      email: msg.email
    }));

    res.json({ messages });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({
      message: 'Internal server error'
    });
  }
};

// Send a message
export const sendMessage = async (req, res) => {
  try {
    const { teamId } = req.params;
    const userId = req.user.id;
    const { message } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        message: 'Message content is required'
      });
    }

    // Verify user is a team member
    const memberCheck = await query(
      'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, userId]
    );

    if (memberCheck.rows.length === 0) {
      return res.status(403).json({
        message: 'You must be a team member to send messages'
      });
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
      const createdBy = teamLeadResult.rows[0]?.user_id || userId;

      // Create chat - chat_type and created_by are required, updated_at is optional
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

    // Insert message - try new columns first, fallback to old
    let messageResult;
    try {
      messageResult = await query(
        `INSERT INTO messages (chat_id, sender_id, message, created_at)
         VALUES ($1, $2, $3, NOW())
         RETURNING *`,
        [chatId, userId, message.trim()]
      );
    } catch (error) {
      // Fallback to existing column names
      messageResult = await query(
        `INSERT INTO messages (chat_id, user_id, content, sent_at)
         VALUES ($1, $2, $3, NOW())
         RETURNING *`,
        [chatId, userId, message.trim()]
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

    // Get sender info
    const senderResult = await query(
      'SELECT username, email FROM users WHERE id = $1',
      [userId]
    );

    const msg = messageResult.rows[0];
    const newMessage = {
      id: msg.id,
      chat_id: msg.chat_id,
      sender_id: msg.sender_id || msg.user_id,
      message: msg.message || msg.content,
      created_at: msg.created_at || msg.sent_at,
      username: senderResult.rows[0].username,
      email: senderResult.rows[0].email
    };

    res.json({ message: newMessage });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({
      message: 'Internal server error'
    });
  }
};

// Get chat participants
export const getChatParticipants = async (req, res) => {
  try {
    const { teamId } = req.params;
    const userId = req.user.id;

    // Verify user is a team member
    const memberCheck = await query(
      'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, userId]
    );

    if (memberCheck.rows.length === 0) {
      return res.status(403).json({
        message: 'You must be a team member to view participants'
      });
    }

    // Get chat
    const chatResult = await query(
      'SELECT id FROM chats WHERE team_id = $1',
      [teamId]
    );

    if (chatResult.rows.length === 0) {
      return res.json({ participants: [] });
    }

    const chatId = chatResult.rows[0].id;

    // Get participants (only active ones)
    const participantsResult = await query(
      `SELECT cp.user_id, u.username, u.email, cp.joined_at, cp.role
       FROM chat_participants cp
       JOIN users u ON cp.user_id = u.id
       WHERE cp.chat_id = $1 AND cp.is_active = true
       ORDER BY cp.joined_at`,
      [chatId]
    );

    res.json({ participants: participantsResult.rows });
  } catch (error) {
    console.error('Get participants error:', error);
    res.status(500).json({
      message: 'Internal server error'
    });
  }
};

// ========== SPONSOR-TEAM CHAT FUNCTIONS ==========

// Get or create sponsor-team chat
export const getOrCreateSponsorTeamChat = async (req, res) => {
  try {
    const { teamId } = req.params;
    const userId = req.user.id;

    // Verify user is either team member or sponsor with approved connection
    const memberCheck = await query(
      'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, userId]
    );

    const isTeamMember = memberCheck.rows.length > 0;
    let isSponsor = false;

    if (!isTeamMember) {
      // Check if user is sponsor with approved connection
      const sponsorCheck = await query(
        `SELECT cr.id FROM connection_requests cr
         WHERE cr.target_type = 'team' 
         AND cr.target_id = $1 
         AND cr.sponsor_id = $2 
         AND cr.status = 'approved'`,
        [teamId, userId]
      );
      isSponsor = sponsorCheck.rows.length > 0;
    }

    if (!isTeamMember && !isSponsor) {
      return res.status(403).json({
        message: 'You must be a team member or approved sponsor to access this chat'
      });
    }

    // Check if sponsor-team chat exists
    let chatResult = await query(
      `SELECT * FROM chats 
       WHERE team_id = $1 AND chat_type = 'sponsor_team'`,
      [teamId]
    );

    let chat;
    if (chatResult.rows.length === 0) {
      // Get team's hackathon
      const teamResult = await query(
        'SELECT hackathon_id FROM teams WHERE id = $1',
        [teamId]
      );
      const hackathonId = teamResult.rows[0]?.hackathon_id;

      // Create sponsor-team chat
      let createResult;
      try {
        createResult = await query(
          `INSERT INTO chats (team_id, hackathon_id, chat_type, created_by, created_at, updated_at)
           VALUES ($1, $2, 'sponsor_team', $3, NOW(), NOW())
           RETURNING *`,
          [teamId, hackathonId, userId]
        );
      } catch (error) {
        createResult = await query(
          `INSERT INTO chats (team_id, hackathon_id, chat_type, created_by, created_at)
           VALUES ($1, $2, 'sponsor_team', $3, NOW())
           RETURNING *`,
          [teamId, hackathonId, userId]
        );
      }
      chat = createResult.rows[0];

      // Add all team members as participants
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
          [chat.id, member.user_id, member.role || 'member']
        );
      }

      // Add approved sponsors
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
          [chat.id, sponsor.sponsor_id]
        );
      }
    } else {
      chat = chatResult.rows[0];

      // Ensure user is a participant
      const participantCheck = await query(
        'SELECT id, is_active FROM chat_participants WHERE chat_id = $1 AND user_id = $2',
        [chat.id, userId]
      );

      if (participantCheck.rows.length === 0) {
        const role = isSponsor ? 'sponsor' : 'member';
        await query(
          `INSERT INTO chat_participants (chat_id, user_id, joined_at, is_active, role)
           VALUES ($1, $2, NOW(), true, $3)`,
          [chat.id, userId, role]
        );
      } else if (!participantCheck.rows[0].is_active) {
        await query(
          `UPDATE chat_participants 
           SET is_active = true, joined_at = NOW(), left_at = NULL 
           WHERE chat_id = $1 AND user_id = $2`,
          [chat.id, userId]
        );
      }
    }

    res.json({ chat });
  } catch (error) {
    console.error('Get or create sponsor-team chat error:', error);
    res.status(500).json({
      message: 'Internal server error'
    });
  }
};

// Get sponsor-team chat messages
export const getSponsorTeamChatMessages = async (req, res) => {
  try {
    const { teamId } = req.params;
    const userId = req.user.id;
    const { limit = 50, offset = 0 } = req.query;

    // Verify user has access
    const memberCheck = await query(
      'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, userId]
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
        [teamId, userId]
      );
      isSponsor = sponsorCheck.rows.length > 0;
    }

    if (!isTeamMember && !isSponsor) {
      return res.status(403).json({
        message: 'You must be a team member or approved sponsor to access messages'
      });
    }

    // Get sponsor-team chat
    const chatResult = await query(
      `SELECT id FROM chats 
       WHERE team_id = $1 AND chat_type = 'sponsor_team'`,
      [teamId]
    );

    if (chatResult.rows.length === 0) {
      return res.json({ messages: [] });
    }

    const chatId = chatResult.rows[0].id;

    // Get messages
    const messagesResult = await query(
      `SELECT m.*, u.username, u.email, u.role
       FROM messages m
       JOIN users u ON COALESCE(m.sender_id, m.user_id) = u.id
       WHERE m.chat_id = $1
       ORDER BY COALESCE(m.created_at, m.sent_at) DESC
       LIMIT $2 OFFSET $3`,
      [chatId, limit, offset]
    );

    const messages = messagesResult.rows.reverse().map(msg => ({
      id: msg.id,
      chat_id: msg.chat_id,
      sender_id: msg.sender_id || msg.user_id,
      message: msg.message || msg.content,
      created_at: msg.created_at || msg.sent_at,
      username: msg.username,
      email: msg.email,
      role: msg.role
    }));

    res.json({ messages });
  } catch (error) {
    console.error('Get sponsor-team messages error:', error);
    res.status(500).json({
      message: 'Internal server error'
    });
  }
};

// Send message in sponsor-team chat
export const sendSponsorTeamMessage = async (req, res) => {
  try {
    const { teamId } = req.params;
    const userId = req.user.id;
    const { message } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        message: 'Message content is required'
      });
    }

    // Verify user has access
    const memberCheck = await query(
      'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, userId]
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
        [teamId, userId]
      );
      isSponsor = sponsorCheck.rows.length > 0;
    }

    if (!isTeamMember && !isSponsor) {
      return res.status(403).json({
        message: 'You must be a team member or approved sponsor to send messages'
      });
    }

    // Get or create sponsor-team chat
    let chatResult = await query(
      `SELECT id FROM chats 
       WHERE team_id = $1 AND chat_type = 'sponsor_team'`,
      [teamId]
    );

    let chatId;
    if (chatResult.rows.length === 0) {
      // Get team's hackathon
      const teamResult = await query(
        'SELECT hackathon_id FROM teams WHERE id = $1',
        [teamId]
      );
      const hackathonId = teamResult.rows[0]?.hackathon_id;

      // Create chat
      let createResult;
      try {
        createResult = await query(
          `INSERT INTO chats (team_id, hackathon_id, chat_type, created_by, created_at, updated_at)
           VALUES ($1, $2, 'sponsor_team', $3, NOW(), NOW())
           RETURNING id`,
          [teamId, hackathonId, userId]
        );
      } catch (error) {
        createResult = await query(
          `INSERT INTO chats (team_id, hackathon_id, chat_type, created_by, created_at)
           VALUES ($1, $2, 'sponsor_team', $3, NOW())
           RETURNING id`,
          [teamId, hackathonId, userId]
        );
      }
      chatId = createResult.rows[0].id;

      // Add participants (team members + approved sponsors)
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
        [chatId, userId, message.trim()]
      );
    } catch (error) {
      messageResult = await query(
        `INSERT INTO messages (chat_id, user_id, content, sent_at)
         VALUES ($1, $2, $3, NOW())
         RETURNING *`,
        [chatId, userId, message.trim()]
      );
    }

    // Update chat updated_at if exists
    try {
      await query(
        'UPDATE chats SET updated_at = NOW() WHERE id = $1',
        [chatId]
      );
    } catch (error) {
      // Ignore if updated_at doesn't exist
    }

    // Get sender info
    const senderResult = await query(
      'SELECT username, email, role FROM users WHERE id = $1',
      [userId]
    );

    const msg = messageResult.rows[0];
    const newMessage = {
      id: msg.id,
      chat_id: msg.chat_id,
      sender_id: msg.sender_id || msg.user_id,
      message: msg.message || msg.content,
      created_at: msg.created_at || msg.sent_at,
      username: senderResult.rows[0].username,
      email: senderResult.rows[0].email,
      role: senderResult.rows[0].role
    };

    // Get team name for notifications
    const teamResult = await query(
      'SELECT name FROM teams WHERE id = $1',
      [teamId]
    );
    const teamName = teamResult.rows[0]?.name || 'Team';

    // Get all chat participants (team members + sponsors)
    const participantsResult = await query(
      `SELECT DISTINCT cp.user_id 
       FROM chat_participants cp
       WHERE cp.chat_id = $1 AND cp.is_active = true`,
      [chatId]
    );

    // Get sender username
    const senderUsername = senderResult.rows[0].username;
    const senderRole = isSponsor ? 'sponsor' : 'team member';

    // Create notifications for participants not currently viewing the chat
    // Note: Since this is REST API, we can't check Socket.IO rooms, so we'll notify all participants
    // The Socket.IO handler will handle the room-based filtering
    const io = getIO();

    for (const participant of participantsResult.rows) {
      // Skip the sender
      if (participant.user_id === userId) continue;

      try {
        // Determine notification message based on sender role
        let notificationMessage;
        if (isSponsor) {
          notificationMessage = `${senderUsername} (Sponsor) sent a message in ${teamName}`;
        } else {
          notificationMessage = `${senderUsername} sent a message in ${teamName}`;
        }

        const notification = await createNotification(participant.user_id, {
          title: 'New Sponsor-Team Message',
          message: notificationMessage,
          type: 'sponsor_team_chat_message',
          related_entity_type: 'team',
          related_entity_id: teamId,
          action_url: `/teams/${teamId}?chat=sponsor`
        });

        // Emit real-time notification via Socket.IO
        if (io) {
          io.to(`user-${participant.user_id}`).emit('new-notification', notification);
        }
      } catch (error) {
        console.error(`Error creating sponsor-team chat notification for user ${participant.user_id}:`, error);
        // Continue with other participants even if one fails
      }
    }

    res.json({ message: newMessage });
  } catch (error) {
    console.error('Send sponsor-team message error:', error);
    res.status(500).json({
      message: 'Internal server error'
    });
  }
};


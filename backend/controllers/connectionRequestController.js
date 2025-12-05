import { query } from '../config/database.js';
import { createNotification } from './notificationController.js';
import { getIO } from '../services/socketService.js';

// Get connection requests for a team (team members can view, but only leads can approve/decline)
export const getTeamConnectionRequests = async (req, res) => {
  try {
    // Route uses :id, not :teamId
    const teamId = req.params.id || req.params.teamId;
    const userId = req.user.id;

    // Convert to integers to ensure type matching
    const teamIdInt = parseInt(teamId);
    const userIdInt = parseInt(userId);

    if (isNaN(teamIdInt) || isNaN(userIdInt)) {
      return res.status(400).json({
        message: 'Invalid team ID or user ID'
      });
    }

    console.log('Checking team membership:', {
      teamId: teamIdInt,
      userId: userIdInt,
      teamIdType: typeof teamId,
      userIdType: typeof userId
    });

    // Verify user is a team member (lead or member)
    const memberCheck = await query(
      'SELECT user_id, role FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamIdInt, userIdInt]
    );

    console.log('Member check result:', {
      found: memberCheck.rows.length > 0,
      rows: memberCheck.rows
    });

    if (memberCheck.rows.length === 0) {
      // Double-check with string comparison in case of type issues
      const memberCheckString = await query(
        'SELECT user_id, role FROM team_members WHERE team_id = $1::text AND user_id = $2::text',
        [teamId, userId.toString()]
      );

      if (memberCheckString.rows.length === 0) {
        // Check what members actually exist for this team
        const allMembers = await query(
          'SELECT user_id, role FROM team_members WHERE team_id = $1',
          [teamIdInt]
        );
        console.log('All team members for team', teamIdInt, ':', allMembers.rows);

        return res.status(403).json({
          message: 'Only team members can view connection requests'
        });
      } else {
        // Found with string comparison - use that result
        const isTeamLead = memberCheckString.rows[0].role === 'lead';
        
        const result = await query(
          `SELECT 
            cr.*,
            u.username as sponsor_username,
            u.email as sponsor_email,
            sp.company_name,
            sp.logo_url as sponsor_logo,
            p.title as project_name,
            p.title as project_title
           FROM connection_requests cr
           JOIN users u ON cr.sponsor_id = u.id
           LEFT JOIN sponsor_company_profiles sp ON cr.sponsor_id = sp.sponsor_id
           LEFT JOIN projects p ON cr.project_id = p.id
           WHERE cr.target_type = 'team' AND cr.target_id = $1
           ORDER BY cr.created_at DESC`,
          [teamIdInt]
        );

        return res.json({
          requests: result.rows,
          canApprove: isTeamLead
        });
      }
    }

    const isTeamLead = memberCheck.rows[0].role === 'lead';

    const result = await query(
      `SELECT 
        cr.*,
        u.username as sponsor_username,
        u.email as sponsor_email,
        sp.company_name,
        sp.logo_url as sponsor_logo,
        p.title as project_name,
        p.title as project_title
       FROM connection_requests cr
       JOIN users u ON cr.sponsor_id = u.id
       LEFT JOIN sponsor_company_profiles sp ON cr.sponsor_id = sp.sponsor_id
       LEFT JOIN projects p ON cr.project_id = p.id
       WHERE cr.target_type = 'team' AND cr.target_id = $1
       ORDER BY cr.created_at DESC`,
      [teamIdInt]
    );

    res.json({
      requests: result.rows,
      canApprove: isTeamLead // Indicate if user can approve/decline requests
    });
  } catch (error) {
    console.error('Get team connection requests error:', error);
    res.status(500).json({
      message: 'Internal server error fetching connection requests'
    });
  }
};

// Get connection requests for a participant
export const getParticipantConnectionRequests = async (req, res) => {
  try {
    const userId = req.user.id;

    const result = await query(
      `SELECT 
        cr.*,
        u.username as sponsor_username,
        u.email as sponsor_email,
        sp.company_name,
        sp.logo_url as sponsor_logo,
        p.name as project_name,
        p.title as project_title
       FROM connection_requests cr
       JOIN users u ON cr.sponsor_id = u.id
       LEFT JOIN sponsor_company_profiles sp ON cr.sponsor_id = sp.sponsor_id
       LEFT JOIN projects p ON cr.project_id = p.id
       WHERE cr.target_type = 'participant' AND cr.target_id = $1
       ORDER BY cr.created_at DESC`,
      [userId]
    );

    res.json({
      requests: result.rows
    });
  } catch (error) {
    console.error('Get participant connection requests error:', error);
    res.status(500).json({
      message: 'Internal server error fetching connection requests'
    });
  }
};

// Approve connection request
export const approveConnectionRequest = async (req, res) => {
  try {
    const { requestId } = req.params;
    const userId = req.user.id;
    const { response_message } = req.body;

    // Convert to integers to ensure type matching
    const requestIdInt = parseInt(requestId);
    const userIdInt = parseInt(userId);

    if (isNaN(requestIdInt) || isNaN(userIdInt)) {
      return res.status(400).json({
        message: 'Invalid request ID or user ID'
      });
    }

    // Get request
    const requestResult = await query(
      'SELECT * FROM connection_requests WHERE id = $1',
      [requestIdInt]
    );

    if (requestResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Connection request not found'
      });
    }

    const request = requestResult.rows[0];

    if (request.status !== 'pending') {
      return res.status(400).json({
        message: `Cannot approve request with status: ${request.status}`
      });
    }

    // Convert target_id to integer
    const targetIdInt = parseInt(request.target_id);
    const sponsorIdInt = parseInt(request.sponsor_id);

    if (isNaN(targetIdInt) || isNaN(sponsorIdInt)) {
      return res.status(400).json({
        message: 'Invalid target ID or sponsor ID in connection request'
      });
    }

    // Verify user has permission to approve
    if (request.target_type === 'team') {
      const leadCheck = await query(
        'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2 AND role = $3',
        [targetIdInt, userIdInt, 'lead']
      );

      if (leadCheck.rows.length === 0) {
        return res.status(403).json({
          message: 'Only team leads can approve connection requests'
        });
      }
    } else {
      if (targetIdInt !== userIdInt) {
        return res.status(403).json({
          message: 'You can only approve your own connection requests'
        });
      }
    }

    // Update request status
    await query(
      `UPDATE connection_requests 
       SET status = 'approved', 
           responded_at = NOW(),
           response_message = $1
       WHERE id = $2`,
      [response_message || null, requestIdInt]
    );

    // Create sponsor-team chat if approved
    if (request.target_type === 'team') {
      // Check if chat already exists
      let chatResult = await query(
        `SELECT id FROM chats 
         WHERE team_id = $1 AND chat_type = 'sponsor_team'`,
        [targetIdInt]
      );

      let chatId;
      if (chatResult.rows.length === 0) {
        // Get team's hackathon
        const teamResult = await query(
          'SELECT hackathon_id FROM teams WHERE id = $1',
          [targetIdInt]
        );

        if (teamResult.rows.length === 0) {
          console.error('Team not found:', targetIdInt);
          return res.status(404).json({
            message: 'Team not found'
          });
        }

        const hackathonId = teamResult.rows[0]?.hackathon_id;

        // Create sponsor-team chat - handle NULL hackathon_id
        let createChatResult;
        if (hackathonId) {
          createChatResult = await query(
            `INSERT INTO chats (team_id, hackathon_id, chat_type, created_by, created_at)
             VALUES ($1, $2, 'sponsor_team', $3, NOW())
             RETURNING id`,
            [targetIdInt, hackathonId, sponsorIdInt]
          );
        } else {
          // If hackathon_id is NULL, try without it (if column allows NULL)
          try {
            createChatResult = await query(
              `INSERT INTO chats (team_id, chat_type, created_by, created_at)
               VALUES ($1, 'sponsor_team', $2, NOW())
               RETURNING id`,
              [targetIdInt, sponsorIdInt]
            );
          } catch (insertError) {
            console.error('Failed to create chat without hackathon_id:', insertError);
            // If that fails, try with NULL hackathon_id explicitly
            createChatResult = await query(
              `INSERT INTO chats (team_id, hackathon_id, chat_type, created_by, created_at)
               VALUES ($1, NULL, 'sponsor_team', $2, NOW())
               RETURNING id`,
              [targetIdInt, sponsorIdInt]
            );
          }
        }
        chatId = createChatResult.rows[0].id;

        // Add sponsor as participant
        await query(
          `INSERT INTO chat_participants (chat_id, user_id, joined_at, is_active, role)
           VALUES ($1, $2, NOW(), true, 'sponsor')
           ON CONFLICT (chat_id, user_id) DO UPDATE 
           SET is_active = true, joined_at = NOW()`,
          [chatId, sponsorIdInt]
        );

        // Add all team members as participants
        const membersResult = await query(
          'SELECT user_id, role FROM team_members WHERE team_id = $1',
          [targetIdInt]
        );

        for (const member of membersResult.rows) {
          const memberUserId = parseInt(member.user_id);
          await query(
            `INSERT INTO chat_participants (chat_id, user_id, joined_at, is_active, role)
             VALUES ($1, $2, NOW(), true, $3)
             ON CONFLICT (chat_id, user_id) DO UPDATE 
             SET is_active = true, joined_at = NOW()`,
            [chatId, memberUserId, member.role || 'member']
          );
        }
      } else {
        chatId = chatResult.rows[0].id;
        
        // Ensure sponsor is a participant
        await query(
          `INSERT INTO chat_participants (chat_id, user_id, joined_at, is_active, role)
           VALUES ($1, $2, NOW(), true, 'sponsor')
           ON CONFLICT (chat_id, user_id) DO UPDATE 
           SET is_active = true, joined_at = NOW()`,
          [chatId, sponsorIdInt]
        );
      }
    }

    // Notify sponsor
    const targetInfo = request.target_type === 'team'
      ? await query('SELECT name FROM teams WHERE id = $1', [targetIdInt])
      : await query('SELECT username FROM users WHERE id = $1', [targetIdInt]);

    const targetName = request.target_type === 'team'
      ? targetInfo.rows[0]?.name
      : targetInfo.rows[0]?.username;

    try {
      // Verify sponsor user exists before creating notification
      const sponsorCheck = await query(
        'SELECT id FROM users WHERE id = $1',
        [sponsorIdInt]
      );

      if (sponsorCheck.rows.length === 0) {
        console.error('Sponsor user not found for notification:', sponsorIdInt);
      } else {
        const notification = await createNotification(sponsorIdInt, {
          title: 'Connection Request Approved',
          message: `Your connection request to ${targetName} has been approved`,
          type: 'connection_approved',
          related_entity_type: 'connection_request',
          related_entity_id: requestIdInt,
          action_url: request.target_type === 'team' 
            ? `/teams/${targetIdInt}?chat=true`
            : `/profile/${targetIdInt}?chat=true`
        });

        // Emit real-time notification via Socket.io
        const io = getIO();
        if (io) {
          io.to(`user-${sponsorIdInt}`).emit('new-notification', notification);
          console.log('Sent real-time approval notification to sponsor:', sponsorIdInt);
        }
      }
    } catch (notificationError) {
      console.error('Failed to create approval notification for sponsor:', notificationError);
      console.error('Notification error details:', {
        message: notificationError.message,
        code: notificationError.code,
        detail: notificationError.detail,
        stack: notificationError.stack,
        sponsorId: sponsorIdInt,
        sponsorIdType: typeof sponsorIdInt
      });
      // Don't fail the request if notification fails
    }

    res.json({
      message: 'Connection request approved successfully',
      chat_created: request.target_type === 'team'
    });
  } catch (error) {
    console.error('Approve connection request error:', error);
    console.error('Error details:', {
      message: error.message,
      stack: error.stack,
      code: error.code,
      detail: error.detail
    });
    res.status(500).json({
      message: 'Internal server error approving connection request',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

// Decline connection request
export const declineConnectionRequest = async (req, res) => {
  try {
    const { requestId } = req.params;
    const userId = req.user.id;
    const { response_message } = req.body;

    // Convert to integers to ensure type matching
    const requestIdInt = parseInt(requestId);
    const userIdInt = parseInt(userId);

    if (isNaN(requestIdInt) || isNaN(userIdInt)) {
      return res.status(400).json({
        message: 'Invalid request ID or user ID'
      });
    }

    // Get request
    const requestResult = await query(
      'SELECT * FROM connection_requests WHERE id = $1',
      [requestIdInt]
    );

    if (requestResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Connection request not found'
      });
    }

    const request = requestResult.rows[0];

    if (request.status !== 'pending') {
      return res.status(400).json({
        message: `Cannot decline request with status: ${request.status}`
      });
    }

    // Convert target_id to integer
    const targetIdInt = parseInt(request.target_id);
    const sponsorIdInt = parseInt(request.sponsor_id);

    if (isNaN(targetIdInt) || isNaN(sponsorIdInt)) {
      return res.status(400).json({
        message: 'Invalid target ID or sponsor ID in connection request'
      });
    }

    // Verify user has permission to decline
    if (request.target_type === 'team') {
      const leadCheck = await query(
        'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id = $2 AND role = $3',
        [targetIdInt, userIdInt, 'lead']
      );

      if (leadCheck.rows.length === 0) {
        return res.status(403).json({
          message: 'Only team leads can decline connection requests'
        });
      }
    } else {
      if (targetIdInt !== userIdInt) {
        return res.status(403).json({
          message: 'You can only decline your own connection requests'
        });
      }
    }

    // Update request status
    await query(
      `UPDATE connection_requests 
       SET status = 'declined', 
           responded_at = NOW(),
           response_message = $1
       WHERE id = $2`,
      [response_message || null, requestIdInt]
    );

    // Notify sponsor
    const targetInfo = request.target_type === 'team'
      ? await query('SELECT name FROM teams WHERE id = $1', [targetIdInt])
      : await query('SELECT username FROM users WHERE id = $1', [targetIdInt]);

    const targetName = request.target_type === 'team'
      ? targetInfo.rows[0]?.name
      : targetInfo.rows[0]?.username;

    try {
      // Verify sponsor user exists before creating notification
      const sponsorCheck = await query(
        'SELECT id FROM users WHERE id = $1',
        [sponsorIdInt]
      );

      if (sponsorCheck.rows.length === 0) {
        console.error('Sponsor user not found for notification:', sponsorIdInt);
      } else {
        const notification = await createNotification(sponsorIdInt, {
          title: 'Connection Request Declined',
          message: `Your connection request to ${targetName} has been declined`,
          type: 'connection_declined',
          related_entity_type: 'connection_request',
          related_entity_id: requestIdInt
        });

        // Emit real-time notification via Socket.io
        const io = getIO();
        if (io) {
          io.to(`user-${sponsorIdInt}`).emit('new-notification', notification);
          console.log('Sent real-time decline notification to sponsor:', sponsorIdInt);
        }
      }
    } catch (notificationError) {
      console.error('Failed to create decline notification for sponsor:', notificationError);
      console.error('Notification error details:', {
        message: notificationError.message,
        code: notificationError.code,
        detail: notificationError.detail,
        stack: notificationError.stack,
        sponsorId: sponsorIdInt,
        sponsorIdType: typeof sponsorIdInt
      });
      // Don't fail the request if notification fails
    }

    res.json({
      message: 'Connection request declined successfully'
    });
  } catch (error) {
    console.error('Decline connection request error:', error);
    console.error('Error details:', {
      message: error.message,
      stack: error.stack,
      code: error.code,
      detail: error.detail
    });
    res.status(500).json({
      message: 'Internal server error declining connection request',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};


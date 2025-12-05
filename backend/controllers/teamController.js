import { query } from '../config/database.js';
import { createNotification } from './notificationController.js';
import { getIO } from '../services/socketService.js';

// CREATE - Create new team
export const createTeam = async (req, res) => {
  try {
    const { hackathon_id, name, description, max_size = 5, is_open = false } = req.body;

    // Validation
    if (!hackathon_id || !name) {
      return res.status(400).json({
        message: 'Hackathon ID and team name are required'
      });
    }

    // Check if user is registered for the hackathon
    const registrationCheck = await query(
      'SELECT id FROM registrations WHERE user_id = $1 AND hackathon_id = $2',
      [req.user.id, hackathon_id]
    );

    if (registrationCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'You must be registered for the hackathon to create a team'
      });
    }

    // Check if user already has a team for this hackathon
    const existingTeamCheck = await query(
      `SELECT tm.team_id 
       FROM team_members tm
       JOIN teams t ON tm.team_id = t.id
       WHERE tm.user_id = $1 AND t.hackathon_id = $2`,
      [req.user.id, hackathon_id]
    );

    if (existingTeamCheck.rows.length > 0) {
      return res.status(400).json({
        message: 'You already belong to a team for this hackathon'
      });
    }

    // Create team
    const result = await query(
      `INSERT INTO teams (hackathon_id, name, description, max_size, is_open, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [hackathon_id, name, description, max_size, is_open, req.user.id]
    );

    const team = result.rows[0];

    // Add creator as team lead
    await query(
      `INSERT INTO team_members (team_id, user_id, role)
       VALUES ($1, $2, 'lead')`,
      [team.id, req.user.id]
    );

    res.status(201).json({
      message: 'Team created successfully',
      team: {
        ...team,
        members: [{
          user_id: req.user.id,
          username: req.user.username,
          role: 'lead'
        }]
      }
    });

  } catch (error) {
    console.error('Create team error:', error);
    if (error.code === '23505') { // Unique violation
      return res.status(400).json({
        message: 'Team name already exists for this hackathon'
      });
    }
    res.status(500).json({
      message: 'Internal server error creating team'
    });
  }
};

// READ - Get teams for a hackathon
export const getHackathonTeams = async (req, res) => {
  try {
    const { hackathon_id } = req.query;
    const { page = 1, limit = 50 } = req.query;
    const offset = (page - 1) * limit;

    let whereClause = '';
    let queryParams = [req.user?.id];
    
    if (hackathon_id) {
      whereClause = 'WHERE t.hackathon_id = $2';
      queryParams.push(hackathon_id);
    }

    const result = await query(
      `SELECT t.*, 
              u.username as created_by_username,
              h.name as hackathon_name,
              COUNT(tm.user_id) as member_count,
              EXISTS(
                SELECT 1 FROM team_members tm2 
                WHERE tm2.team_id = t.id AND tm2.user_id = $1
              ) as is_member
       FROM teams t
       JOIN users u ON t.created_by = u.id
       JOIN hackathons h ON t.hackathon_id = h.id
       LEFT JOIN team_members tm ON t.id = tm.team_id
       ${whereClause}
       GROUP BY t.id, u.username, h.name
       ORDER BY t.created_at DESC
       LIMIT $${queryParams.length + 1} OFFSET $${queryParams.length + 2}`,
      [...queryParams, limit, offset]
    );

    let countQuery = 'SELECT COUNT(*) FROM teams t JOIN hackathons h ON t.hackathon_id = h.id';
    let countParams = [];
    
    if (hackathon_id) {
      countQuery += ' WHERE t.hackathon_id = $1';
      countParams.push(hackathon_id);
    }

    const countResult = await query(countQuery, countParams);
    const total = parseInt(countResult.rows[0].count);
    const totalPages = Math.ceil(total / limit);

    res.json({
      teams: result.rows,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages
      }
    });

  } catch (error) {
    console.error('Get teams error:', error);
    res.status(500).json({
      message: 'Internal server error fetching teams'
    });
  }
};

// Get teams for organizer's hackathons (Organizer only)
export const getOrganizerTeams = async (req, res) => {
  try {
    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can view this data'
      });
    }

    const { hackathon_id } = req.query;

    let whereClause = 'WHERE h.organizer_id = $1';
    let queryParams = [req.user.id];

    if (hackathon_id) {
      whereClause += ' AND t.hackathon_id = $2';
      queryParams.push(hackathon_id);
    }

    const result = await query(
      `SELECT t.*, 
              u.username as created_by_username,
              h.name as hackathon_name,
              h.id as hackathon_id,
              COUNT(DISTINCT tm.user_id) as member_count,
              COUNT(DISTINCT p.id) as project_count
       FROM teams t
       JOIN hackathons h ON t.hackathon_id = h.id
       JOIN users u ON t.created_by = u.id
       LEFT JOIN team_members tm ON t.id = tm.team_id
       LEFT JOIN projects p ON t.id = p.team_id AND p.withdrawn = false
       ${whereClause}
       GROUP BY t.id, u.username, h.name, h.id
       ORDER BY h.name, t.created_at DESC`,
      queryParams
    );

    res.json({
      teams: result.rows
    });

  } catch (error) {
    console.error('Get organizer teams error:', error);
    res.status(500).json({
      message: 'Internal server error fetching teams'
    });
  }
};

// READ - Get team details
export const getTeamById = async (req, res) => {
  try {
    const { id } = req.params;

    const teamResult = await query(
      `SELECT t.*, u.username as created_by_username, h.name as hackathon_name
       FROM teams t
       JOIN users u ON t.created_by = u.id
       JOIN hackathons h ON t.hackathon_id = h.id
       WHERE t.id = $1`,
      [id]
    );

    if (teamResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Team not found'
      });
    }

    const team = teamResult.rows[0];

    const membersResult = await query(
      `SELECT tm.user_id, u.username, u.email, tm.role, tm.joined_at
       FROM team_members tm
       JOIN users u ON tm.user_id = u.id
       WHERE tm.team_id = $1
       ORDER BY 
         CASE WHEN tm.role = 'lead' THEN 1 ELSE 2 END,
         tm.joined_at`,
      [id]
    );

    // Get pending requests - visible to all team members
    const isTeamMember = membersResult.rows.some(member => 
      member.user_id === req.user.id
    );
    
    let pendingRequests = [];
    if (isTeamMember) {
      const requestsResult = await query(
        `SELECT tr.id, tr.user_id, u.username, tr.message, tr.requested_at
         FROM team_requests tr
         JOIN users u ON tr.user_id = u.id
         WHERE tr.team_id = $1 AND tr.status = 'pending'
         ORDER BY tr.requested_at DESC`,
        [id]
      );
      pendingRequests = requestsResult.rows;
    }

    res.json({
      team: {
        ...team,
        members: membersResult.rows,
        pending_requests: pendingRequests
      }
    });

  } catch (error) {
    console.error('Get team error:', error);
    res.status(500).json({
      message: 'Internal server error fetching team'
    });
  }
};

// JOIN - Join team (for open teams)
export const joinTeam = async (req, res) => {
  try {
    const { id } = req.params;
    const user_id = req.user.id;

    // Get team details
    const teamResult = await query(
      'SELECT * FROM teams WHERE id = $1',
      [id]
    );

    if (teamResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Team not found'
      });
    }

    const team = teamResult.rows[0];

    // Check if team is open
    if (!team.is_open) {
      return res.status(400).json({
        message: 'This team is not open for joining. Please request to join instead.'
      });
    }

    // Check if user is registered for the hackathon
    const registrationCheck = await query(
      'SELECT id FROM registrations WHERE user_id = $1 AND hackathon_id = $2',
      [user_id, team.hackathon_id]
    );

    if (registrationCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'You must be registered for the hackathon to join a team'
      });
    }

    // Check if already a member
    const existingMember = await query(
      'SELECT id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [id, user_id]
    );

    if (existingMember.rows.length > 0) {
      return res.status(400).json({
        message: 'You are already a member of this team'
      });
    }

    // Check team size
    const memberCount = await query(
      'SELECT COUNT(*) FROM team_members WHERE team_id = $1',
      [id]
    );

    const currentCount = parseInt(memberCount.rows[0].count);
    if (currentCount >= team.max_size) {
      return res.status(400).json({
        message: 'Team is full'
      });
    }

    // Check if user already has a team for this hackathon
    const existingTeamCheck = await query(
      `SELECT tm.team_id 
       FROM team_members tm
       JOIN teams t ON tm.team_id = t.id
       WHERE tm.user_id = $1 AND t.hackathon_id = $2`,
      [user_id, team.hackathon_id]
    );

    if (existingTeamCheck.rows.length > 0) {
      return res.status(400).json({
        message: 'You already belong to a team for this hackathon'
      });
    }

    // Add user to team
    await query(
      `INSERT INTO team_members (team_id, user_id, role)
       VALUES ($1, $2, 'member')`,
      [id, user_id]
    );

    // Get new member info and team info for notifications
    const newMemberResult = await query(
      'SELECT username FROM users WHERE id = $1',
      [user_id]
    );
    const teamInfoResult = await query(
      'SELECT name FROM teams WHERE id = $1',
      [id]
    );

    // Get all existing team members (excluding the new member)
    const existingMembersResult = await query(
      'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id != $2',
      [id, user_id]
    );

    // Notify all existing team members
    if (newMemberResult.rows.length > 0 && teamInfoResult.rows.length > 0 && existingMembersResult.rows.length > 0) {
      const newMemberUsername = newMemberResult.rows[0].username;
      const teamName = teamInfoResult.rows[0].name;
      const io = getIO();

      for (const member of existingMembersResult.rows) {
        try {
          const notification = await createNotification(member.user_id, {
            title: 'New Team Member',
            message: `${newMemberUsername} joined your team "${teamName}"`,
            type: 'team_member_joined',
            related_entity_type: 'team',
            related_entity_id: id,
            action_url: `/teams/${id}`
          });

          // Emit real-time notification via Socket.io
          if (io) {
            io.to(`user-${member.user_id}`).emit('new-notification', notification);
          }
        } catch (error) {
          console.error('Error creating team member join notification:', error);
        }
      }
    }

    res.json({
      message: 'Successfully joined the team'
    });

  } catch (error) {
    console.error('Join team error:', error);
    res.status(500).json({
      message: 'Internal server error joining team'
    });
  }
};

// REQUEST - Request to join team (for closed teams)
export const requestToJoin = async (req, res) => {
  try {
    const { id } = req.params;
    const { message } = req.body;
    const user_id = req.user.id;

    // Get team details
    const teamResult = await query(
      'SELECT * FROM teams WHERE id = $1',
      [id]
    );

    if (teamResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Team not found'
      });
    }

    const team = teamResult.rows[0];

    // Check if user is registered for the hackathon
    const registrationCheck = await query(
      'SELECT id FROM registrations WHERE user_id = $1 AND hackathon_id = $2',
      [user_id, team.hackathon_id]
    );

    if (registrationCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'You must be registered for the hackathon to request to join a team'
      });
    }

    // Check if already a member
    const existingMember = await query(
      'SELECT id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [id, user_id]
    );

    if (existingMember.rows.length > 0) {
      return res.status(400).json({
        message: 'You are already a member of this team'
      });
    }

    // Check if already requested
    const existingRequest = await query(
      'SELECT id FROM team_requests WHERE team_id = $1 AND user_id = $2 AND status = $3',
      [id, user_id, 'pending']
    );

    if (existingRequest.rows.length > 0) {
      return res.status(400).json({
        message: 'You already have a pending request to join this team'
      });
    }

    // Check if user already has a team for this hackathon
    const existingTeamCheck = await query(
      `SELECT tm.team_id 
       FROM team_members tm
       JOIN teams t ON tm.team_id = t.id
       WHERE tm.user_id = $1 AND t.hackathon_id = $2`,
      [user_id, team.hackathon_id]
    );

    if (existingTeamCheck.rows.length > 0) {
      return res.status(400).json({
        message: 'You already belong to a team for this hackathon'
      });
    }

    // Create join request
    await query(
      `INSERT INTO team_requests (team_id, user_id, message, status)
       VALUES ($1, $2, $3, 'pending')`,
      [id, user_id, message || '']
    );

    // Get team lead to notify
    const teamLeadResult = await query(
      `SELECT tm.user_id
       FROM team_members tm
       WHERE tm.team_id = $1 AND tm.role = 'lead'`,
      [id]
    );

    // Get requester username
    const requesterResult = await query(
      'SELECT username FROM users WHERE id = $1',
      [user_id]
    );

    if (teamLeadResult.rows.length > 0 && requesterResult.rows.length > 0) {
      const teamLeadId = teamLeadResult.rows[0].user_id;
      const requesterUsername = requesterResult.rows[0].username;

      // Create notification for team lead
      const notification = await createNotification(teamLeadId, {
        title: 'New Team Join Request',
        message: `${requesterUsername} wants to join your team "${team.name}"`,
        type: 'team_request',
        related_entity_type: 'team',
        related_entity_id: id,
        action_url: `/teams/${id}`
      });

      // Emit real-time notification via Socket.io
      const io = getIO();
      if (io) {
        io.to(`user-${teamLeadId}`).emit('new-notification', notification);
      }
    }

    res.json({
      message: 'Join request submitted successfully'
    });

  } catch (error) {
    console.error('Request to join team error:', error);
    res.status(500).json({
      message: 'Internal server error submitting join request'
    });
  }
};

// GET - Get my teams
export const getMyTeams = async (req, res) => {
  try {
    const result = await query(
      `SELECT t.*, h.name as hackathon_name, tm.role,
              COUNT(tm2.user_id) as member_count
       FROM team_members tm
       JOIN teams t ON tm.team_id = t.id
       JOIN hackathons h ON t.hackathon_id = h.id
       LEFT JOIN team_members tm2 ON t.id = tm2.team_id
       WHERE tm.user_id = $1
       GROUP BY t.id, h.name, tm.role
       ORDER BY t.created_at DESC`,
      [req.user.id]
    );

    res.json({
      teams: result.rows
    });

  } catch (error) {
    console.error('Get my teams error:', error);
    res.status(500).json({
      message: 'Internal server error fetching your teams'
    });
  }
};

// UPDATE - Update team (Team lead only)
export const updateTeam = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, max_size, is_open } = req.body;

    // Check if team exists
    const teamResult = await query(
      'SELECT * FROM teams WHERE id = $1',
      [id]
    );

    if (teamResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Team not found'
      });
    }

    const team = teamResult.rows[0];

    // Check if user is team lead
    const memberCheck = await query(
      'SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2',
      [id, req.user.id]
    );

    if (memberCheck.rows.length === 0 || memberCheck.rows[0].role !== 'lead') {
      return res.status(403).json({
        message: 'You are not the team lead'
      });
    }

    const allowedFields = ['name', 'description', 'max_size', 'is_open'];
    const updates = {};
    const setClause = [];
    const values = [];
    let paramCount = 1;

    allowedFields.forEach(field => {
      if (req.body[field] !== undefined) {
        setClause.push(`${field} = $${paramCount}`);
        values.push(req.body[field]);
        paramCount++;
      }
    });

    if (setClause.length === 0) {
      return res.status(400).json({
        message: 'No valid fields to update'
      });
    }

    // Validate max_size if provided
    if (max_size !== undefined) {
      const maxSizeNum = parseInt(max_size);
      if (isNaN(maxSizeNum) || maxSizeNum < 2 || maxSizeNum > 10) {
        return res.status(400).json({
          message: 'Team size must be between 2 and 10'
        });
      }
      values[values.length - (setClause.length - (values.length - paramCount + 1))] = maxSizeNum;
    }

    // Validate is_open if provided
    if (is_open !== undefined) {
      const isOpenBool = typeof is_open === 'boolean' ? is_open : is_open === 'true' || is_open === true;
      const index = allowedFields.indexOf('is_open');
      if (index >= 0 && setClause[index]) {
        const openIndex = setClause.findIndex(clause => clause.includes('is_open'));
        if (openIndex >= 0) {
          values[openIndex] = isOpenBool;
        }
      }
    }

    values.push(id);

    const updateResult = await query(
      `UPDATE teams
       SET ${setClause.join(', ')}
       WHERE id = $${paramCount}
       RETURNING *`,
      values
    );

    res.json({
      message: 'Team updated successfully',
      team: updateResult.rows[0]
    });

  } catch (error) {
    console.error('Update team error:', error);
    if (error.code === '23505') {
      return res.status(400).json({
        message: 'Team name already exists for this hackathon'
      });
    }
    res.status(500).json({
      message: 'Internal server error updating team'
    });
  }
};

// DELETE - Delete team (Team lead only)
export const deleteTeam = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if team exists
    const teamResult = await query(
      'SELECT * FROM teams WHERE id = $1',
      [id]
    );

    if (teamResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Team not found'
      });
    }

    // Check if user is team lead
    const memberCheck = await query(
      'SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2',
      [id, req.user.id]
    );

    if (memberCheck.rows.length === 0 || memberCheck.rows[0].role !== 'lead') {
      return res.status(403).json({
        message: 'You are not the team lead'
      });
    }

    // Delete team (cascade will handle team_members and team_requests)
    await query('DELETE FROM teams WHERE id = $1', [id]);

    res.json({
      message: 'Team deleted successfully'
    });

  } catch (error) {
    console.error('Delete team error:', error);
    res.status(500).json({
      message: 'Internal server error deleting team'
    });
  }
};

// LEAVE - Leave team
export const leaveTeam = async (req, res) => {
  try {
    const { id } = req.params;
    const user_id = req.user.id;

    // Check if user is a member
    const memberCheck = await query(
      'SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2',
      [id, user_id]
    );

    if (memberCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'You are not a member of this team'
      });
    }

    // Check if user is team lead
    if (memberCheck.rows[0].role === 'lead') {
      return res.status(400).json({
        message: 'Team lead cannot leave the team. Please transfer leadership or delete the team.'
      });
    }

    // Remove user from team
    await query(
      'DELETE FROM team_members WHERE team_id = $1 AND user_id = $2',
      [id, user_id]
    );

    res.json({
      message: 'Successfully left the team'
    });

  } catch (error) {
    console.error('Leave team error:', error);
    res.status(500).json({
      message: 'Internal server error leaving team'
    });
  }
};

// ACCEPT - Accept join request (Team lead only)
export const acceptJoinRequest = async (req, res) => {
  try {
    const { teamId, requestId } = req.params;
    const user_id = req.user.id;

    // Check if user is team lead
    const memberCheck = await query(
      'SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, user_id]
    );

    if (memberCheck.rows.length === 0 || memberCheck.rows[0].role !== 'lead') {
      return res.status(403).json({
        message: 'You are not the team lead'
      });
    }

    // Get request details
    const requestResult = await query(
      'SELECT * FROM team_requests WHERE id = $1 AND team_id = $2 AND status = $3',
      [requestId, teamId, 'pending']
    );

    if (requestResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Join request not found or already processed'
      });
    }

    const request = requestResult.rows[0];

    // Check team size
    const teamResult = await query(
      'SELECT max_size FROM teams WHERE id = $1',
      [teamId]
    );

    const memberCount = await query(
      'SELECT COUNT(*) FROM team_members WHERE team_id = $1',
      [teamId]
    );

    const currentCount = parseInt(memberCount.rows[0].count);
    if (currentCount >= teamResult.rows[0].max_size) {
      return res.status(400).json({
        message: 'Team is full'
      });
    }

    // Add user to team
    await query(
      `INSERT INTO team_members (team_id, user_id, role)
       VALUES ($1, $2, 'member')`,
      [teamId, request.user_id]
    );

    // Update request status
    await query(
      'UPDATE team_requests SET status = $1 WHERE id = $2',
      ['accepted', requestId]
    );

    // Get requester and team info for notifications
    const requesterResult = await query(
      'SELECT username FROM users WHERE id = $1',
      [request.user_id]
    );
    const teamInfoResult = await query(
      'SELECT name FROM teams WHERE id = $1',
      [teamId]
    );

    // Get all existing team members (excluding the new member)
    const existingMembersResult = await query(
      'SELECT user_id FROM team_members WHERE team_id = $1 AND user_id != $2',
      [teamId, request.user_id]
    );

    const io = getIO();

    if (requesterResult.rows.length > 0 && teamInfoResult.rows.length > 0) {
      const requesterUsername = requesterResult.rows[0].username;
      const teamName = teamInfoResult.rows[0].name;

      // Notify the requester that their request was accepted
      try {
        const requesterNotification = await createNotification(request.user_id, {
          title: 'Team Join Request Accepted',
          message: `Your request to join "${teamName}" has been accepted!`,
          type: 'team_request_accepted',
          related_entity_type: 'team',
          related_entity_id: teamId,
          action_url: `/teams/${teamId}`
        });

        // Emit real-time notification via Socket.io
        if (io) {
          io.to(`user-${request.user_id}`).emit('new-notification', requesterNotification);
        }
      } catch (error) {
        console.error('Error creating requester notification:', error);
      }

      // Notify all existing team members about the new member
      if (existingMembersResult.rows.length > 0) {
        for (const member of existingMembersResult.rows) {
          try {
            const memberNotification = await createNotification(member.user_id, {
              title: 'New Team Member',
              message: `${requesterUsername} joined your team "${teamName}"`,
              type: 'team_member_joined',
              related_entity_type: 'team',
              related_entity_id: teamId,
              action_url: `/teams/${teamId}`
            });

            // Emit real-time notification via Socket.io
            if (io) {
              io.to(`user-${member.user_id}`).emit('new-notification', memberNotification);
            }
          } catch (error) {
            console.error('Error creating team member join notification:', error);
          }
        }
      }
    }

    res.json({
      message: 'Join request accepted successfully'
    });

  } catch (error) {
    console.error('Accept join request error:', error);
    res.status(500).json({
      message: 'Internal server error accepting join request'
    });
  }
};

// REJECT - Reject join request (Team lead only)
export const rejectJoinRequest = async (req, res) => {
  try {
    const { teamId, requestId } = req.params;
    const user_id = req.user.id;

    // Check if user is team lead
    const memberCheck = await query(
      'SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, user_id]
    );

    if (memberCheck.rows.length === 0 || memberCheck.rows[0].role !== 'lead') {
      return res.status(403).json({
        message: 'You are not the team lead'
      });
    }

    // Update request status
    const result = await query(
      'UPDATE team_requests SET status = $1 WHERE id = $2 AND team_id = $3 RETURNING *',
      ['rejected', requestId, teamId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Join request not found'
      });
    }

    const request = result.rows[0];

    // Get team info for notification
    const teamInfoResult = await query(
      'SELECT name FROM teams WHERE id = $1',
      [teamId]
    );

    if (teamInfoResult.rows.length > 0) {
      // Notify the requester that their request was rejected
      const notification = await createNotification(request.user_id, {
        title: 'Team Join Request Declined',
        message: `Your request to join "${teamInfoResult.rows[0].name}" has been declined.`,
        type: 'team_request_rejected',
        related_entity_type: 'team',
        related_entity_id: teamId,
        action_url: `/teams`
      });

      // Emit real-time notification via Socket.io
      const io = getIO();
      if (io) {
        io.to(`user-${request.user_id}`).emit('new-notification', notification);
      }
    }

    res.json({
      message: 'Join request rejected successfully'
    });

  } catch (error) {
    console.error('Reject join request error:', error);
    res.status(500).json({
      message: 'Internal server error rejecting join request'
    });
  }
};

// REMOVE - Remove team member (Team lead only)
export const removeTeamMember = async (req, res) => {
  try {
    const { teamId, userId } = req.params;
    const user_id = req.user.id;

    // Check if user is team lead
    const memberCheck = await query(
      'SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, user_id]
    );

    if (memberCheck.rows.length === 0 || memberCheck.rows[0].role !== 'lead') {
      return res.status(403).json({
        message: 'You are not the team lead'
      });
    }

    // Check if trying to remove self
    if (parseInt(userId) === user_id) {
      return res.status(400).json({
        message: 'You cannot remove yourself. Please transfer leadership or leave the team.'
      });
    }

    // Check if member exists
    const targetMember = await query(
      'SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, userId]
    );

    if (targetMember.rows.length === 0) {
      return res.status(404).json({
        message: 'Member not found in this team'
      });
    }

    // Remove member
    await query(
      'DELETE FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, userId]
    );

    res.json({
      message: 'Team member removed successfully'
    });

  } catch (error) {
    console.error('Remove team member error:', error);
    res.status(500).json({
      message: 'Internal server error removing team member'
    });
  }
};

// TRANSFER - Transfer leadership (Team lead only)
export const transferLeadership = async (req, res) => {
  try {
    const { teamId } = req.params;
    const { new_lead_id } = req.body;
    const user_id = req.user.id;

    // Check if user is team lead
    const memberCheck = await query(
      'SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, user_id]
    );

    if (memberCheck.rows.length === 0 || memberCheck.rows[0].role !== 'lead') {
      return res.status(403).json({
        message: 'You are not the team lead'
      });
    }

    // Check if new lead is a member
    const newLeadCheck = await query(
      'SELECT id FROM team_members WHERE team_id = $1 AND user_id = $2',
      [teamId, new_lead_id]
    );

    if (newLeadCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'New team lead must be a member of the team'
      });
    }

    // Transfer leadership
    await query(
      'UPDATE team_members SET role = $1 WHERE team_id = $2 AND user_id = $3',
      ['member', teamId, user_id]
    );

    await query(
      'UPDATE team_members SET role = $1 WHERE team_id = $2 AND user_id = $3',
      ['lead', teamId, new_lead_id]
    );

    res.json({
      message: 'Leadership transferred successfully'
    });

  } catch (error) {
    console.error('Transfer leadership error:', error);
    res.status(500).json({
      message: 'Internal server error transferring leadership'
    });
  }
};

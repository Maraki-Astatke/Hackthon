import { query } from '../config/database.js';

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
// In teamController.js - FIX THE BACKEND
export const getHackathonTeams = async (req, res) => {
  try {
    const { hackathon_id } = req.query;
    const { page = 1, limit = 50 } = req.query; // Increased limit
    const offset = (page - 1) * limit;

    let whereClause = '';
    let queryParams = [req.user?.id]; // Always include user ID for is_member check
    
    // Only filter by hackathon_id if provided
    if (hackathon_id) {
      whereClause = 'WHERE t.hackathon_id = $2';
      queryParams.push(hackathon_id);
    }

    // Get teams with member count - UPDATED QUERY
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

    // Get total count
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

// READ - Get team details
export const getTeamById = async (req, res) => {
  try {
    const { id } = req.params;

    // Get team basic info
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

    // Get team members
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

    // Get pending join requests (only for team lead)
    let pendingRequests = [];
    const isTeamLead = membersResult.rows.some(member => 
      member.user_id === req.user.id && member.role === 'lead'
    );

    if (isTeamLead) {
      const requestsResult = await query(
        `SELECT tr.id, tr.user_id, u.username, tr.message, tr.requested_at
         FROM team_requests tr
         JOIN users u ON tr.user_id = u.id
         WHERE tr.team_id = $1 AND tr.status = 'pending'`,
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

    // Get team info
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
        message: 'This team is not open for public joining. Please request an invitation.'
      });
    }

    // Check if user is registered for the hackathon
    const registrationCheck = await query(
      'SELECT id FROM registrations WHERE user_id = $1 AND hackathon_id = $2',
      [req.user.id, team.hackathon_id]
    );

    if (registrationCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'You must be registered for the hackathon to join a team'
      });
    }

    // Check if user already in a team for this hackathon
    const existingTeamCheck = await query(
      `SELECT tm.team_id 
       FROM team_members tm
       JOIN teams t ON tm.team_id = t.id
       WHERE tm.user_id = $1 AND t.hackathon_id = $2`,
      [req.user.id, team.hackathon_id]
    );

    if (existingTeamCheck.rows.length > 0) {
      return res.status(400).json({
        message: 'You already belong to a team for this hackathon'
      });
    }

    // Check team size limit
    const memberCountResult = await query(
      'SELECT COUNT(*) FROM team_members WHERE team_id = $1',
      [id]
    );
    const memberCount = parseInt(memberCountResult.rows[0].count);

    if (memberCount >= team.max_size) {
      return res.status(400).json({
        message: 'Team has reached maximum size'
      });
    }

    // Add user to team
    await query(
      'INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3)',
      [id, req.user.id, 'member']
    );

    res.json({
      message: 'Successfully joined the team'
    });

  } catch (error) {
    console.error('Join team error:', error);
    if (error.code === '23505') { // Unique violation
      return res.status(400).json({
        message: 'You are already a member of this team'
      });
    }
    res.status(500).json({
      message: 'Internal server error joining team'
    });
  }
};

// REQUEST - Request to join closed team
export const requestToJoin = async (req, res) => {
  try {
    const { id } = req.params;
    const { message } = req.body;

    // Get team info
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
      [req.user.id, team.hackathon_id]
    );

    if (registrationCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'You must be registered for the hackathon to request to join a team'
      });
    }

    // Check if user already in a team for this hackathon
    const existingTeamCheck = await query(
      `SELECT tm.team_id 
       FROM team_members tm
       JOIN teams t ON tm.team_id = t.id
       WHERE tm.user_id = $1 AND t.hackathon_id = $2`,
      [req.user.id, team.hackathon_id]
    );

    if (existingTeamCheck.rows.length > 0) {
      return res.status(400).json({
        message: 'You already belong to a team for this hackathon'
      });
    }

    // Check if request already exists
    const existingRequest = await query(
      'SELECT id FROM team_requests WHERE team_id = $1 AND user_id = $2 AND status = $3',
      [id, req.user.id, 'pending']
    );

    if (existingRequest.rows.length > 0) {
      return res.status(400).json({
        message: 'You already have a pending request to join this team'
      });
    }

    // Create join request
    await query(
      'INSERT INTO team_requests (team_id, user_id, message) VALUES ($1, $2, $3)',
      [id, req.user.id, message]
    );

    res.status(201).json({
      message: 'Join request sent successfully'
    });

  } catch (error) {
    console.error('Request to join error:', error);
    res.status(500).json({
      message: 'Internal server error sending join request'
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

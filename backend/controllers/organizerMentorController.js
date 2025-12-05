import { query } from '../config/database.js';

// Get all mentors (for organizer to assign)
export const getAllMentors = async (req, res) => {
  try {
    const result = await query(
      `SELECT id, username, email, bio, skills, profile_picture_url
       FROM users
       WHERE role = 'mentor'
       ORDER BY username ASC`
    );

    res.json({
      mentors: result.rows
    });
  } catch (error) {
    console.error('Get all mentors error:', error);
    res.status(500).json({
      message: 'Internal server error fetching mentors'
    });
  }
};

// Get mentors assigned to a hackathon (from hackathon_mentors table)
export const getHackathonMentors = async (req, res) => {
  try {
    const { hackathon_id } = req.params;

    // Verify hackathon belongs to organizer
    const hackathonCheck = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonCheck.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only view mentors for your own hackathons'
      });
    }

    const result = await query(
      `SELECT 
        u.id, u.username, u.email, u.bio, u.skills, u.profile_picture_url,
        hm.created_at as assigned_at,
        COUNT(DISTINCT ma.team_id) as assigned_teams_count
       FROM hackathon_mentors hm
       JOIN users u ON hm.mentor_id = u.id
       LEFT JOIN mentor_assignments ma ON u.id = ma.mentor_id AND ma.hackathon_id = $1 AND ma.status = 'active'
       WHERE hm.hackathon_id = $1
       GROUP BY u.id, u.username, u.email, u.bio, u.skills, u.profile_picture_url, hm.created_at
       ORDER BY u.username ASC`,
      [hackathon_id]
    );

    res.json({
      mentors: result.rows,
      count: result.rows.length
    });
  } catch (error) {
    console.error('Get hackathon mentors error:', error);
    res.status(500).json({
      message: 'Internal server error fetching hackathon mentors'
    });
  }
};

// Assign mentor to team
export const assignMentorToTeam = async (req, res) => {
  try {
    const { mentor_id, team_id, hackathon_id } = req.body;

    // Validation
    if (!mentor_id || !team_id || !hackathon_id) {
      return res.status(400).json({
        message: 'Mentor ID, team ID, and hackathon ID are required'
      });
    }

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can assign mentors'
      });
    }

    // Verify hackathon belongs to organizer
    const hackathonCheck = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonCheck.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only assign mentors to your own hackathons'
      });
    }

    // Verify user is a mentor
    const mentorCheck = await query(
      'SELECT id FROM users WHERE id = $1 AND role = $2',
      [mentor_id, 'mentor']
    );

    if (mentorCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'User is not a mentor'
      });
    }

    // Verify team exists and belongs to hackathon
    const teamCheck = await query(
      'SELECT id FROM teams WHERE id = $1 AND hackathon_id = $2',
      [team_id, hackathon_id]
    );

    if (teamCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Team not found or does not belong to this hackathon'
      });
    }

    // Check if assignment already exists
    const existingCheck = await query(
      'SELECT id FROM mentor_assignments WHERE mentor_id = $1 AND team_id = $2',
      [mentor_id, team_id]
    );

    if (existingCheck.rows.length > 0) {
      return res.status(400).json({
        message: 'Mentor is already assigned to this team'
      });
    }

    // Create assignment
    const result = await query(
      `INSERT INTO mentor_assignments (mentor_id, team_id, hackathon_id, status)
       VALUES ($1, $2, $3, 'active')
       RETURNING *`,
      [mentor_id, team_id, hackathon_id]
    );

    res.status(201).json({
      message: 'Mentor assigned to team successfully',
      assignment: result.rows[0]
    });
  } catch (error) {
    console.error('Assign mentor to team error:', error);
    if (error.code === '23505') { // Unique violation
      return res.status(400).json({
        message: 'Mentor is already assigned to this team'
      });
    }
    res.status(500).json({
      message: 'Internal server error assigning mentor to team'
    });
  }
};

// Remove mentor from team
export const removeMentorFromTeam = async (req, res) => {
  try {
    const { assignment_id } = req.params;

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can remove mentor assignments'
      });
    }

    // Get assignment details to verify hackathon ownership
    const assignmentCheck = await query(
      `SELECT ma.id, ma.hackathon_id, h.organizer_id
       FROM mentor_assignments ma
       JOIN hackathons h ON ma.hackathon_id = h.id
       WHERE ma.id = $1`,
      [assignment_id]
    );

    if (assignmentCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Assignment not found'
      });
    }

    if (assignmentCheck.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only remove mentors from your own hackathons'
      });
    }

    // Remove assignment
    await query(
      'DELETE FROM mentor_assignments WHERE id = $1',
      [assignment_id]
    );

    res.json({
      message: 'Mentor assignment removed successfully'
    });
  } catch (error) {
    console.error('Remove mentor from team error:', error);
    res.status(500).json({
      message: 'Internal server error removing mentor assignment'
    });
  }
};

// Assign mentor to hackathon (Organizer only)
export const assignMentorToHackathon = async (req, res) => {
  try {
    const { hackathon_id, mentor_id } = req.body;

    // Validation
    if (!hackathon_id || !mentor_id) {
      return res.status(400).json({
        message: 'Hackathon ID and Mentor ID are required'
      });
    }

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can assign mentors'
      });
    }

    // Check if hackathon exists and user is the organizer
    const hackathonResult = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonResult.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only assign mentors to your own hackathons'
      });
    }

    // Check if user is actually a mentor
    const mentorCheck = await query(
      'SELECT id FROM users WHERE id = $1 AND role = $2',
      [mentor_id, 'mentor']
    );

    if (mentorCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'User is not a mentor'
      });
    }

    // Check if already assigned
    const existingAssignment = await query(
      'SELECT id FROM hackathon_mentors WHERE hackathon_id = $1 AND mentor_id = $2',
      [hackathon_id, mentor_id]
    );

    if (existingAssignment.rows.length > 0) {
      return res.status(400).json({
        message: 'Mentor is already assigned to this hackathon'
      });
    }

    // Assign mentor to hackathon
    const result = await query(
      `INSERT INTO hackathon_mentors (hackathon_id, mentor_id) 
       VALUES ($1, $2)
       RETURNING *`,
      [hackathon_id, mentor_id]
    );

    res.status(201).json({
      message: 'Mentor assigned to hackathon successfully',
      assignment: result.rows[0]
    });

  } catch (error) {
    console.error('Assign mentor to hackathon error:', error);
    if (error.code === '23505') { // Unique violation
      return res.status(400).json({
        message: 'Mentor is already assigned to this hackathon'
      });
    }
    res.status(500).json({
      message: 'Internal server error assigning mentor to hackathon'
    });
  }
};

// Remove mentor from hackathon (Organizer only)
export const removeMentorFromHackathon = async (req, res) => {
  try {
    const { hackathon_id, mentor_id } = req.params;

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can remove mentors'
      });
    }

    // Verify hackathon belongs to organizer
    const hackathonCheck = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonCheck.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only remove mentors from your own hackathons'
      });
    }

    // Check if assignment exists
    const assignmentCheck = await query(
      'SELECT id FROM hackathon_mentors WHERE hackathon_id = $1 AND mentor_id = $2',
      [hackathon_id, mentor_id]
    );

    if (assignmentCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Mentor is not assigned to this hackathon'
      });
    }

    // Remove assignment
    await query(
      'DELETE FROM hackathon_mentors WHERE hackathon_id = $1 AND mentor_id = $2',
      [hackathon_id, mentor_id]
    );

    res.json({
      message: 'Mentor removed from hackathon successfully'
    });
  } catch (error) {
    console.error('Remove mentor from hackathon error:', error);
    res.status(500).json({
      message: 'Internal server error removing mentor from hackathon'
    });
  }
};

// Get teams for a hackathon (for organizer to assign mentors)
export const getHackathonTeams = async (req, res) => {
  try {
    const { hackathon_id } = req.params;

    // Verify hackathon belongs to organizer
    const hackathonCheck = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonCheck.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only view teams for your own hackathons'
      });
    }

    const result = await query(
      `SELECT 
        t.id,
        t.name,
        t.description,
        t.max_size,
        COUNT(DISTINCT tm.user_id) as member_count,
        COUNT(DISTINCT ma.mentor_id) as mentor_count,
        p.id as project_id,
        p.title as project_title
       FROM teams t
       LEFT JOIN team_members tm ON t.id = tm.team_id
       LEFT JOIN mentor_assignments ma ON t.id = ma.team_id AND ma.status = 'active'
       LEFT JOIN projects p ON t.id = p.team_id
       WHERE t.hackathon_id = $1
       GROUP BY t.id, p.id
       ORDER BY t.name ASC`,
      [hackathon_id]
    );

    res.json({
      teams: result.rows
    });
  } catch (error) {
    console.error('Get hackathon teams error:', error);
    res.status(500).json({
      message: 'Internal server error fetching teams'
    });
  }
};


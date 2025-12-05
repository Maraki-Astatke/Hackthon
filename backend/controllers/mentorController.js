import { query } from '../config/database.js';

// Get mentor dashboard stats
export const getMentorStats = async (req, res) => {
  try {
    const mentorId = req.user.id;

    // Check if tables exist, if not return default values
    let mentoredTeams = 0;
    let sessionsConducted = 0;
    let feedbackProvided = 0;
    let availability = 'Available';

    try {
      // Get count of mentored teams
      const mentoredTeamsResult = await query(
        `SELECT COUNT(DISTINCT team_id) as count
         FROM mentor_assignments
         WHERE mentor_id = $1 AND status = 'active'`,
        [mentorId]
      );
      mentoredTeams = parseInt(mentoredTeamsResult.rows[0]?.count || 0);
    } catch (error) {
      if (error.code === '42P01') { // Table does not exist
        console.warn('⚠️ mentor_assignments table does not exist. Run migration: node run-mentor-migration.js');
      } else {
        throw error;
      }
    }

    try {
      // Get count of sessions conducted
      const sessionsResult = await query(
        `SELECT COUNT(*) as count
         FROM mentoring_sessions
         WHERE mentor_id = $1 AND status = 'completed'`,
        [mentorId]
      );
      sessionsConducted = parseInt(sessionsResult.rows[0]?.count || 0);
    } catch (error) {
      if (error.code === '42P01') { // Table does not exist
        console.warn('⚠️ mentoring_sessions table does not exist. Run migration: node run-mentor-migration.js');
      } else {
        throw error;
      }
    }

    try {
      // Get count of feedback provided
      const feedbackResult = await query(
        `SELECT COUNT(*) as count
         FROM mentor_feedback
         WHERE mentor_id = $1`,
        [mentorId]
      );
      feedbackProvided = parseInt(feedbackResult.rows[0]?.count || 0);
    } catch (error) {
      if (error.code === '42P01') { // Table does not exist
        console.warn('⚠️ mentor_feedback table does not exist. Run migration: node run-mentor-migration.js');
      } else {
        throw error;
      }
    }

    try {
      // Get availability status
      const availabilityResult = await query(
        `SELECT is_available
         FROM mentor_availability
         WHERE mentor_id = $1
         ORDER BY updated_at DESC
         LIMIT 1`,
        [mentorId]
      );
      availability = availabilityResult.rows[0]?.is_available !== false ? 'Available' : 'Unavailable';
    } catch (error) {
      if (error.code === '42P01') { // Table does not exist
        console.warn('⚠️ mentor_availability table does not exist. Run migration: node run-mentor-migration.js');
        // Default to Available if table doesn't exist
        availability = 'Available';
      } else {
        throw error;
      }
    }

    res.json({
      stats: {
        mentoredTeams,
        sessionsConducted,
        feedbackProvided,
        availability
      }
    });
  } catch (error) {
    console.error('❌ Get mentor stats error:', error);
    console.error('❌ Error code:', error.code);
    console.error('❌ Error message:', error.message);
    console.error('❌ Error detail:', error.detail);
    res.status(500).json({
      message: 'Internal server error fetching mentor stats',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
      errorCode: process.env.NODE_ENV === 'development' ? error.code : undefined
    });
  }
};

// Get upcoming mentoring sessions
export const getUpcomingSessions = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { limit = 10 } = req.query;

    let result;
    try {
      result = await query(
        `SELECT 
          ms.id,
          ms.title,
          ms.description,
          ms.scheduled_at,
          ms.duration_minutes,
          ms.status,
          ms.meeting_link,
          t.id as team_id,
          t.name as team_name,
          p.id as project_id,
          p.title as project_name,
          h.id as hackathon_id,
          h.name as hackathon_name
         FROM mentoring_sessions ms
         JOIN teams t ON ms.team_id = t.id
         JOIN hackathons h ON ms.hackathon_id = h.id
         LEFT JOIN projects p ON t.id = p.team_id
         WHERE ms.mentor_id = $1 
           AND ms.status IN ('scheduled', 'in_progress')
           AND ms.scheduled_at >= NOW()
         ORDER BY ms.scheduled_at ASC
         LIMIT $2`,
        [mentorId, limit]
      );
    } catch (error) {
      if (error.code === '42P01') { // Table does not exist
        console.warn('⚠️ mentoring_sessions table does not exist. Run migration: node run-mentor-migration.js');
        return res.json({ sessions: [] });
      }
      throw error;
    }

    const sessions = result.rows.map(session => ({
      id: session.id,
      title: session.title,
      description: session.description,
      scheduledAt: session.scheduled_at,
      durationMinutes: session.duration_minutes,
      status: session.status,
      meetingLink: session.meeting_link,
      team: {
        id: session.team_id,
        name: session.team_name
      },
      project: session.project_id ? {
        id: session.project_id,
        name: session.project_name
      } : null,
      hackathon: {
        id: session.hackathon_id,
        name: session.hackathon_name
      }
    }));

    res.json({ sessions });
  } catch (error) {
    console.error('❌ Get upcoming sessions error:', error);
    console.error('❌ Error code:', error.code);
    console.error('❌ Error message:', error.message);
    console.error('❌ Error detail:', error.detail);
    res.status(500).json({
      message: 'Internal server error fetching upcoming sessions',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
      errorCode: process.env.NODE_ENV === 'development' ? error.code : undefined
    });
  }
};

// Get assigned teams
// If hackathon_id is provided and mentor is assigned to that hackathon, 
// return ALL teams in that hackathon (not just mentor_assignments)
export const getAssignedTeams = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { hackathon_id, status = 'active' } = req.query;

    // If hackathon_id is provided, check if mentor is assigned to that hackathon
    if (hackathon_id) {
      // Check if mentor is assigned to this hackathon
      const mentorAssignmentCheck = await query(
        'SELECT id FROM hackathon_mentors WHERE hackathon_id = $1 AND mentor_id = $2',
        [hackathon_id, mentorId]
      );

      // If mentor is assigned to hackathon, return ALL teams in that hackathon
      if (mentorAssignmentCheck.rows.length > 0) {
        const result = await query(
          `SELECT 
            NULL as assignment_id,
            NULL as assigned_at,
            'active' as assignment_status,
            t.id as team_id,
            t.name as team_name,
            t.description as team_description,
            h.id as hackathon_id,
            h.name as hackathon_name,
            p.id as project_id,
            p.title as project_name,
            COUNT(DISTINCT tm.user_id) as member_count
           FROM teams t
           JOIN hackathons h ON t.hackathon_id = h.id
           LEFT JOIN team_members tm ON t.id = tm.team_id
           LEFT JOIN projects p ON t.id = p.team_id
           WHERE t.hackathon_id = $1
           GROUP BY t.id, h.id, p.id
           ORDER BY t.name ASC`,
          [hackathon_id]
        );

        const teams = result.rows.map(row => ({
          assignmentId: row.assignment_id,
          assignedAt: row.assigned_at,
          status: row.assignment_status,
          team: {
            id: row.team_id,
            name: row.team_name,
            description: row.team_description,
            memberCount: parseInt(row.member_count || 0)
          },
          hackathon: {
            id: row.hackathon_id,
            name: row.hackathon_name
          },
          project: row.project_id ? {
            id: row.project_id,
            name: row.project_name
          } : null
        }));

        return res.json({ teams });
      }
    }

    // Fallback: Return teams from mentor_assignments (for backward compatibility or when no hackathon_id)
    let whereClause = 'WHERE ma.mentor_id = $1';
    const queryParams = [mentorId];

    if (hackathon_id) {
      whereClause += ' AND ma.hackathon_id = $2';
      queryParams.push(hackathon_id);
    }

    if (status) {
      whereClause += ` AND ma.status = $${queryParams.length + 1}`;
      queryParams.push(status);
    }

    const result = await query(
      `SELECT 
        ma.id as assignment_id,
        ma.assigned_at,
        ma.status as assignment_status,
        t.id as team_id,
        t.name as team_name,
        t.description as team_description,
        h.id as hackathon_id,
        h.name as hackathon_name,
        p.id as project_id,
        p.title as project_name,
        COUNT(DISTINCT tm.user_id) as member_count
       FROM mentor_assignments ma
       JOIN teams t ON ma.team_id = t.id
       JOIN hackathons h ON ma.hackathon_id = h.id
       LEFT JOIN team_members tm ON t.id = tm.team_id
       LEFT JOIN projects p ON t.id = p.team_id
       ${whereClause}
       GROUP BY ma.id, t.id, h.id, p.id
       ORDER BY ma.assigned_at DESC`,
      queryParams
    );

    const teams = result.rows.map(row => ({
      assignmentId: row.assignment_id,
      assignedAt: row.assigned_at,
      status: row.assignment_status,
      team: {
        id: row.team_id,
        name: row.team_name,
        description: row.team_description,
        memberCount: parseInt(row.member_count || 0)
      },
      hackathon: {
        id: row.hackathon_id,
        name: row.hackathon_name
      },
      project: row.project_id ? {
        id: row.project_id,
        name: row.project_name
      } : null
    }));

    res.json({ teams });
  } catch (error) {
    console.error('Get assigned teams error:', error);
    res.status(500).json({
      message: 'Internal server error fetching assigned teams'
    });
  }
};

// Get or update mentor availability
export const getMentorAvailability = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { hackathon_id } = req.query;

    let whereClause = 'WHERE mentor_id = $1';
    const queryParams = [mentorId];

    if (hackathon_id) {
      whereClause += ' AND hackathon_id = $2';
      queryParams.push(hackathon_id);
    }

    const result = await query(
      `SELECT 
        id,
        hackathon_id,
        is_available,
        available_hours_start,
        available_hours_end,
        timezone,
        notes,
        updated_at
       FROM mentor_availability
       ${whereClause}
       ORDER BY updated_at DESC
       LIMIT 1`,
      queryParams
    );

    if (result.rows.length === 0) {
      // Return default availability
      return res.json({
        availability: {
          isAvailable: true,
          availableHoursStart: null,
          availableHoursEnd: null,
          timezone: 'UTC',
          notes: null
        }
      });
    }

    const availability = result.rows[0];
    res.json({
      availability: {
        id: availability.id,
        hackathonId: availability.hackathon_id,
        isAvailable: availability.is_available,
        availableHoursStart: availability.available_hours_start,
        availableHoursEnd: availability.available_hours_end,
        timezone: availability.timezone,
        notes: availability.notes,
        updatedAt: availability.updated_at
      }
    });
  } catch (error) {
    console.error('Get mentor availability error:', error);
    res.status(500).json({
      message: 'Internal server error fetching mentor availability'
    });
  }
};

// Update mentor availability
export const updateMentorAvailability = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { 
      hackathon_id, 
      is_available = true, 
      available_hours_start, 
      available_hours_end, 
      timezone = 'UTC',
      notes 
    } = req.body;

    // Check if availability record exists
    const existingResult = await query(
      `SELECT id FROM mentor_availability 
       WHERE mentor_id = $1 AND hackathon_id = $2`,
      [mentorId, hackathon_id || null]
    );

    let result;
    if (existingResult.rows.length > 0) {
      // Update existing
      result = await query(
        `UPDATE mentor_availability
         SET is_available = $1,
             available_hours_start = $2,
             available_hours_end = $3,
             timezone = $4,
             notes = $5,
             updated_at = NOW()
         WHERE mentor_id = $6 AND hackathon_id = $7
         RETURNING *`,
        [is_available, available_hours_start, available_hours_end, timezone, notes, mentorId, hackathon_id || null]
      );
    } else {
      // Create new
      result = await query(
        `INSERT INTO mentor_availability 
         (mentor_id, hackathon_id, is_available, available_hours_start, available_hours_end, timezone, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [mentorId, hackathon_id || null, is_available, available_hours_start, available_hours_end, timezone, notes]
      );
    }

    const availability = result.rows[0];
    res.json({
      message: 'Availability updated successfully',
      availability: {
        id: availability.id,
        hackathonId: availability.hackathon_id,
        isAvailable: availability.is_available,
        availableHoursStart: availability.available_hours_start,
        availableHoursEnd: availability.available_hours_end,
        timezone: availability.timezone,
        notes: availability.notes,
        updatedAt: availability.updated_at
      }
    });
  } catch (error) {
    console.error('Update mentor availability error:', error);
    res.status(500).json({
      message: 'Internal server error updating mentor availability'
    });
  }
};

// Get hackathons assigned to mentor (from hackathon_mentors table)
export const getMyHackathons = async (req, res) => {
  try {
    // Check if user is a mentor
    if (req.user.role !== 'mentor') {
      return res.status(403).json({
        message: 'Only mentors can view their assigned hackathons'
      });
    }

    const mentorId = req.user.id;

    const result = await query(
      `SELECT 
        h.id as hackathon_id,
        h.name as hackathon_name,
        h.description,
        h.start_date,
        h.end_date,
        h.status,
        h.location_type,
        h.location,
        hm.created_at as assigned_at,
        (SELECT COUNT(*) FROM mentor_assignments ma 
         WHERE ma.mentor_id = $1 AND ma.hackathon_id = h.id AND ma.status = 'active') as assigned_teams_count
       FROM hackathon_mentors hm
       JOIN hackathons h ON hm.hackathon_id = h.id
       WHERE hm.mentor_id = $1
       ORDER BY hm.created_at DESC`,
      [mentorId]
    );

    res.json({
      hackathons: result.rows
    });

  } catch (error) {
    console.error('Get my hackathons error:', error);
    res.status(500).json({
      message: 'Internal server error fetching assigned hackathons'
    });
  }
};

// Get all mentoring sessions (with filters)
export const getAllSessions = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { status, hackathon_id, limit = 50, offset = 0 } = req.query;

    let whereClause = 'WHERE ms.mentor_id = $1';
    const queryParams = [mentorId];

    if (status) {
      whereClause += ` AND ms.status = $${queryParams.length + 1}`;
      queryParams.push(status);
    }

    if (hackathon_id) {
      whereClause += ` AND ms.hackathon_id = $${queryParams.length + 1}`;
      queryParams.push(hackathon_id);
    }

    queryParams.push(limit, offset);

    const result = await query(
      `SELECT 
        ms.id,
        ms.title,
        ms.description,
        ms.scheduled_at,
        ms.duration_minutes,
        ms.status,
        ms.meeting_link,
        ms.notes,
        ms.created_at,
        t.id as team_id,
        t.name as team_name,
        p.id as project_id,
        p.title as project_name,
        h.id as hackathon_id,
        h.name as hackathon_name
       FROM mentoring_sessions ms
       JOIN teams t ON ms.team_id = t.id
       JOIN hackathons h ON ms.hackathon_id = h.id
       LEFT JOIN projects p ON t.id = p.team_id
       ${whereClause}
       ORDER BY ms.scheduled_at DESC
       LIMIT $${queryParams.length - 1} OFFSET $${queryParams.length}`,
      queryParams
    );

    const sessions = result.rows.map(session => ({
      id: session.id,
      title: session.title,
      description: session.description,
      scheduledAt: session.scheduled_at,
      durationMinutes: session.duration_minutes,
      status: session.status,
      meetingLink: session.meeting_link,
      notes: session.notes,
      createdAt: session.created_at,
      team: {
        id: session.team_id,
        name: session.team_name
      },
      project: session.project_id ? {
        id: session.project_id,
        name: session.project_name
      } : null,
      hackathon: {
        id: session.hackathon_id,
        name: session.hackathon_name
      }
    }));

    res.json({ sessions });
  } catch (error) {
    console.error('Get all sessions error:', error);
    res.status(500).json({
      message: 'Internal server error fetching sessions'
    });
  }
};

// Create new mentoring session
export const createSession = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const {
      team_id,
      hackathon_id,
      title,
      description,
      scheduled_at,
      duration_minutes = 60,
      meeting_link
    } = req.body;

    // Validation
    if (!team_id || !hackathon_id || !title || !scheduled_at) {
      return res.status(400).json({
        message: 'Team ID, hackathon ID, title, and scheduled time are required'
      });
    }

    // Verify mentor is assigned to this hackathon
    const hackathonAssignmentCheck = await query(
      'SELECT id FROM hackathon_mentors WHERE hackathon_id = $1 AND mentor_id = $2',
      [hackathon_id, mentorId]
    );

    if (hackathonAssignmentCheck.rows.length === 0) {
      return res.status(403).json({
        message: 'You are not assigned to mentor this hackathon'
      });
    }

    // Verify team exists and belongs to this hackathon
    const teamCheck = await query(
      'SELECT id FROM teams WHERE id = $1 AND hackathon_id = $2',
      [team_id, hackathon_id]
    );

    if (teamCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Team not found or does not belong to this hackathon'
      });
    }

    // Create session
    const result = await query(
      `INSERT INTO mentoring_sessions 
       (mentor_id, team_id, hackathon_id, title, description, scheduled_at, duration_minutes, meeting_link, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'scheduled')
       RETURNING *`,
      [mentorId, team_id, hackathon_id, title, description || null, scheduled_at, duration_minutes, meeting_link || null]
    );

    res.status(201).json({
      message: 'Mentoring session created successfully',
      session: result.rows[0]
    });
  } catch (error) {
    console.error('Create session error:', error);
    res.status(500).json({
      message: 'Internal server error creating session'
    });
  }
};

// Update session status
export const updateSessionStatus = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { id } = req.params;
    const { status } = req.body;

    // Validation
    if (!status || !['scheduled', 'in_progress', 'completed', 'cancelled'].includes(status)) {
      return res.status(400).json({
        message: 'Valid status is required (scheduled, in_progress, completed, cancelled)'
      });
    }

    // Verify session belongs to mentor
    const sessionCheck = await query(
      'SELECT id FROM mentoring_sessions WHERE id = $1 AND mentor_id = $2',
      [id, mentorId]
    );

    if (sessionCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Session not found or you do not have permission to update it'
      });
    }

    // Update status
    const result = await query(
      `UPDATE mentoring_sessions 
       SET status = $1, updated_at = NOW()
       WHERE id = $2 AND mentor_id = $3
       RETURNING *`,
      [status, id, mentorId]
    );

    res.json({
      message: 'Session status updated successfully',
      session: result.rows[0]
    });
  } catch (error) {
    console.error('Update session status error:', error);
    res.status(500).json({
      message: 'Internal server error updating session status'
    });
  }
};

// Update session details (notes, meeting link)
export const updateSession = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { id } = req.params;
    const { notes, meeting_link, title, description, scheduled_at, duration_minutes } = req.body;

    // Verify session belongs to mentor
    const sessionCheck = await query(
      'SELECT id FROM mentoring_sessions WHERE id = $1 AND mentor_id = $2',
      [id, mentorId]
    );

    if (sessionCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Session not found or you do not have permission to update it'
      });
    }

    // Build update query dynamically
    const updates = [];
    const values = [];
    let paramCount = 1;

    if (notes !== undefined) {
      updates.push(`notes = $${paramCount++}`);
      values.push(notes);
    }
    if (meeting_link !== undefined) {
      updates.push(`meeting_link = $${paramCount++}`);
      values.push(meeting_link);
    }
    if (title !== undefined) {
      updates.push(`title = $${paramCount++}`);
      values.push(title);
    }
    if (description !== undefined) {
      updates.push(`description = $${paramCount++}`);
      values.push(description);
    }
    if (scheduled_at !== undefined) {
      updates.push(`scheduled_at = $${paramCount++}`);
      values.push(scheduled_at);
    }
    if (duration_minutes !== undefined) {
      updates.push(`duration_minutes = $${paramCount++}`);
      values.push(duration_minutes);
    }

    if (updates.length === 0) {
      return res.status(400).json({
        message: 'No fields to update'
      });
    }

    updates.push(`updated_at = NOW()`);
    values.push(id, mentorId);

    const result = await query(
      `UPDATE mentoring_sessions 
       SET ${updates.join(', ')}
       WHERE id = $${paramCount} AND mentor_id = $${paramCount + 1}
       RETURNING *`,
      values
    );

    res.json({
      message: 'Session updated successfully',
      session: result.rows[0]
    });
  } catch (error) {
    console.error('Update session error:', error);
    res.status(500).json({
      message: 'Internal server error updating session'
    });
  }
};

// Submit feedback for a team
export const submitFeedback = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const {
      team_id,
      session_id,
      project_id,
      feedback_type = 'general',
      feedback_text,
      rating
    } = req.body;

    // Validation
    if (!team_id || !feedback_text) {
      return res.status(400).json({
        message: 'Team ID and feedback text are required'
      });
    }

    // Verify mentor is assigned to this team
    const assignmentCheck = await query(
      `SELECT hackathon_id FROM mentor_assignments 
       WHERE mentor_id = $1 AND team_id = $2 AND status = 'active'`,
      [mentorId, team_id]
    );

    if (assignmentCheck.rows.length === 0) {
      return res.status(403).json({
        message: 'You are not assigned to mentor this team'
      });
    }

    // If session_id provided, verify it belongs to mentor and team
    if (session_id) {
      const sessionCheck = await query(
        'SELECT id FROM mentoring_sessions WHERE id = $1 AND mentor_id = $2 AND team_id = $3',
        [session_id, mentorId, team_id]
      );

      if (sessionCheck.rows.length === 0) {
        return res.status(404).json({
          message: 'Session not found or does not belong to this team'
        });
      }
    }

    // Create feedback
    const result = await query(
      `INSERT INTO mentor_feedback 
       (mentor_id, team_id, session_id, project_id, feedback_type, feedback_text, rating)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [mentorId, team_id, session_id || null, project_id || null, feedback_type, feedback_text, rating || null]
    );

    res.status(201).json({
      message: 'Feedback submitted successfully',
      feedback: result.rows[0]
    });
  } catch (error) {
    console.error('Submit feedback error:', error);
    res.status(500).json({
      message: 'Internal server error submitting feedback'
    });
  }
};

// Get session by ID with details
export const getSessionById = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { id } = req.params;

    const result = await query(
      `SELECT 
        ms.*,
        t.id as team_id,
        t.name as team_name,
        t.description as team_description,
        p.id as project_id,
        p.title as project_name,
        h.id as hackathon_id,
        h.name as hackathon_name
       FROM mentoring_sessions ms
       JOIN teams t ON ms.team_id = t.id
       JOIN hackathons h ON ms.hackathon_id = h.id
       LEFT JOIN projects p ON t.id = p.team_id
       WHERE ms.id = $1 AND ms.mentor_id = $2`,
      [id, mentorId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Session not found'
      });
    }

    const session = result.rows[0];
    res.json({
      session: {
        id: session.id,
        title: session.title,
        description: session.description,
        scheduledAt: session.scheduled_at,
        durationMinutes: session.duration_minutes,
        status: session.status,
        meetingLink: session.meeting_link,
        notes: session.notes,
        createdAt: session.created_at,
        updatedAt: session.updated_at,
        team: {
          id: session.team_id,
          name: session.team_name,
          description: session.team_description
        },
        project: session.project_id ? {
          id: session.project_id,
          name: session.project_name
        } : null,
        hackathon: {
          id: session.hackathon_id,
          name: session.hackathon_name
        }
      }
    });
  } catch (error) {
    console.error('Get session by ID error:', error);
    res.status(500).json({
      message: 'Internal server error fetching session'
    });
  }
};


import { query } from '../config/database.js';

// SUBMIT - Create new project submission
export const createProject = async (req, res) => {
  try {
    const {
      team_id,
      title,
      description,
      repo_link,
      demo_video_link,
      tech_stack
    } = req.body;

    // Validation
    if (!team_id || !title || !description || !repo_link) {
      return res.status(400).json({
        message: 'Team ID, title, description, and repository link are required'
      });
    }

    // Check if user is team lead or member
    const teamMemberCheck = await query(
      `SELECT tm.role, t.hackathon_id, t.created_by
       FROM team_members tm
       JOIN teams t ON tm.team_id = t.id
       WHERE tm.team_id = $1 AND tm.user_id = $2`,
      [team_id, req.user.id]
    );

    if (teamMemberCheck.rows.length === 0) {
      return res.status(403).json({
        message: 'You are not a member of this team'
      });
    }

    const teamInfo = teamMemberCheck.rows[0];

    // Check if project already exists for this team
    const existingProject = await query(
      'SELECT id FROM projects WHERE team_id = $1',
      [team_id]
    );

    if (existingProject.rows.length > 0) {
      return res.status(400).json({
        message: 'This team already has a project submission'
      });
    }

    // Check if hackathon submission period is open
    const hackathonCheck = await query(
      `SELECT h.end_date, h.status 
       FROM hackathons h
       WHERE h.id = $1`,
      [teamInfo.hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'Hackathon not found'
      });
    }

    const hackathon = hackathonCheck.rows[0];

    // Check if hackathon has ended
    const now = new Date();
    const hackathonEnd = new Date(hackathon.end_date);

    if (now > hackathonEnd) {
      return res.status(400).json({
        message: 'Hackathon has ended - cannot submit projects'
      });
    }

    // Create project
    const projectResult = await query(
      `INSERT INTO projects (
        team_id, hackathon_id, title, description, 
        repo_link, demo_video_link, status
      ) VALUES ($1, $2, $3, $4, $5, $6, 'submitted')
      RETURNING *`,
      [
        team_id, teamInfo.hackathon_id, title, description,
        repo_link, demo_video_link
      ]
    );

    const project = projectResult.rows[0];

    // Add technology stack if provided
    if (tech_stack && tech_stack.length > 0) {
      for (const tech of tech_stack) {
        await query(
          `INSERT INTO project_tech_stack (project_id, technology, category)
           VALUES ($1, $2, $3)`,
          [project.id, tech.name, tech.category]
        );
      }
    }

    // Get project with tech stack
    const techStackResult = await query(
      'SELECT technology, category FROM project_tech_stack WHERE project_id = $1',
      [project.id]
    );

    res.status(201).json({
      message: 'Project submitted successfully',
      project: {
        ...project,
        tech_stack: techStackResult.rows
      }
    });

  } catch (error) {
    console.error('Create project error:', error);
    if (error.code === '23505') { // Unique violation
      return res.status(400).json({
        message: 'This team already has a project submission'
      });
    }
    res.status(500).json({
      message: 'Internal server error submitting project'
    });
  }
};

// READ - Get my team's project (FIXED VERSION)
export const getMyTeamProject = async (req, res) => {
  try {
    const user_id = req.user.id;

    console.log('🔍 Getting project for user:', user_id);

    // First, find which teams the user belongs to
    const teamsResult = await query(
      `SELECT tm.team_id, t.name as team_name
       FROM team_members tm
       JOIN teams t ON tm.team_id = t.id
       WHERE tm.user_id = $1`,
      [user_id]
    );

    console.log('📋 User teams found:', teamsResult.rows);

    if (teamsResult.rows.length === 0) {
      console.log('❌ User not in any team');
      return res.json({
        project: null,
        message: 'You are not in any team'
      });
    }

    // Get the first team (you can enhance this later to handle multiple teams)
    const team_id = teamsResult.rows[0].team_id;
    console.log('🎯 Using team ID:', team_id);

    // Get project for this team
    const projectResult = await query(
      `SELECT p.*, 
              t.name as team_name,
              h.name as hackathon_name,
              json_agg(
                DISTINCT jsonb_build_object(
                  'technology', pts.technology,
                  'category', pts.category
                )
              ) as tech_stack
       FROM projects p
       LEFT JOIN teams t ON p.team_id = t.id
       LEFT JOIN hackathons h ON p.hackathon_id = h.id
       LEFT JOIN project_tech_stack pts ON p.id = pts.project_id
       WHERE p.team_id = $1 AND p.withdrawn = false
       GROUP BY p.id, t.name, h.name
       LIMIT 1`,
      [team_id]
    );

    console.log('💻 Projects found:', projectResult.rows);

    if (projectResult.rows.length === 0) {
      console.log('❌ No project found for team');
      return res.json({
        project: null,
        message: 'Your team has not submitted a project yet'
      });
    }

    const project = projectResult.rows[0];
    console.log('✅ Returning project data');

    res.json({
      project: project
    });

  } catch (error) {
    console.error('❌ Get my team project error:', error);
    res.status(500).json({
      message: 'Internal server error fetching team project'
    });
  }
};

// READ - Get projects for a hackathon
export const getHackathonProjects = async (req, res) => {
  try {
    const { hackathon_id } = req.query;
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    if (!hackathon_id) {
      return res.status(400).json({
        message: 'Hackathon ID is required'
      });
    }

    // Get projects with team and tech stack info
    const result = await query(
      `SELECT p.*, 
              t.name as team_name,
              json_agg(
                DISTINCT jsonb_build_object(
                  'technology', pts.technology,
                  'category', pts.category
                )
              ) as tech_stack,
              (SELECT COUNT(*) FROM project_evaluations pe WHERE pe.project_id = p.id) as evaluation_count
       FROM projects p
       JOIN teams t ON p.team_id = t.id
       LEFT JOIN project_tech_stack pts ON p.id = pts.project_id
       WHERE p.hackathon_id = $1 AND p.withdrawn = false
       GROUP BY p.id, t.name
       ORDER BY p.submitted_at DESC
       LIMIT $2 OFFSET $3`,
      [hackathon_id, limit, offset]
    );

    // Get total count
    const countResult = await query(
      'SELECT COUNT(*) FROM projects WHERE hackathon_id = $1 AND withdrawn = false',
      [hackathon_id]
    );

    const total = parseInt(countResult.rows[0].count);
    const totalPages = Math.ceil(total / limit);

    res.json({
      projects: result.rows,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages
      }
    });

  } catch (error) {
    console.error('Get projects error:', error);
    res.status(500).json({
      message: 'Internal server error fetching projects'
    });
  }
};

// READ - Get project details
export const getProjectById = async (req, res) => {
  try {
    const { id } = req.params;

    // Get project basic info
    const projectResult = await query(
      `SELECT p.*, 
              t.name as team_name,
              t.hackathon_id,
              h.name as hackathon_name
       FROM projects p
       JOIN teams t ON p.team_id = t.id
       JOIN hackathons h ON p.hackathon_id = h.id
       WHERE p.id = $1`,
      [id]
    );

    if (projectResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Project not found'
      });
    }

    const project = projectResult.rows[0];

    // Get technology stack
    const techStackResult = await query(
      'SELECT technology, category FROM project_tech_stack WHERE project_id = $1',
      [id]
    );

    // Get team members
    const teamMembersResult = await query(
      `SELECT u.id, u.username, u.email, tm.role
       FROM team_members tm
       JOIN users u ON tm.user_id = u.id
       WHERE tm.team_id = $1`,
      [project.team_id]
    );

    res.json({
      project: {
        ...project,
        tech_stack: techStackResult.rows,
        team_members: teamMembersResult.rows
      }
    });

  } catch (error) {
    console.error('Get project error:', error);
    res.status(500).json({
      message: 'Internal server error fetching project'
    });
  }
};

// UPDATE - Update project (Team members only)
export const updateProject = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    // Check if project exists and user is team member
    const projectResult = await query(
      `SELECT p.*, tm.role
       FROM projects p
       JOIN team_members tm ON p.team_id = tm.team_id
       WHERE p.id = $1 AND tm.user_id = $2`,
      [id, req.user.id]
    );

    if (projectResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Project not found or you are not a team member'
      });
    }

    const project = projectResult.rows[0];

    // Check if hackathon has ended
    const hackathonCheck = await query(
      'SELECT end_date FROM hackathons WHERE id = $1',
      [project.hackathon_id]
    );

    const hackathonEnd = new Date(hackathonCheck.rows[0].end_date);
    const now = new Date();

    if (now > hackathonEnd) {
      return res.status(400).json({
        message: 'Cannot update project after hackathon has ended'
      });
    }

    // Build dynamic update query
    const allowedFields = [
      'title', 'description', 'repo_link', 'demo_video_link', 'status'
    ];
    
    const setClause = [];
    const values = [];
    let paramCount = 1;

    allowedFields.forEach(field => {
      if (updates[field] !== undefined) {
        setClause.push(`${field} = $${paramCount}`);
        values.push(updates[field]);
        paramCount++;
      }
    });

    if (setClause.length === 0) {
      return res.status(400).json({
        message: 'No valid fields to update'
      });
    }

    values.push(id); // For WHERE clause

    const updateResult = await query(
      `UPDATE projects 
       SET ${setClause.join(', ')}, updated_at = NOW()
       WHERE id = $${paramCount}
       RETURNING *`,
      values
    );

    res.json({
      message: 'Project updated successfully',
      project: updateResult.rows[0]
    });

  } catch (error) {
    console.error('Update project error:', error);
    res.status(500).json({
      message: 'Internal server error updating project'
    });
  }
};

// DELETE - Withdraw project (Team lead only)
export const withdrawProject = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if project exists and user is team lead
    const projectResult = await query(
      `SELECT p.*, tm.role
       FROM projects p
       JOIN team_members tm ON p.team_id = tm.team_id
       WHERE p.id = $1 AND tm.user_id = $2 AND tm.role = 'lead'`,
      [id, req.user.id]
    );

    if (projectResult.rows.length === 0) {
      return res.status(403).json({
        message: 'Project not found or you are not the team lead'
      });
    }

    const project = projectResult.rows[0];

    // Check if hackathon has ended
    const hackathonCheck = await query(
      'SELECT end_date FROM hackathons WHERE id = $1',
      [project.hackathon_id]
    );

    const hackathonEnd = new Date(hackathonCheck.rows[0].end_date);
    const now = new Date();

    if (now > hackathonEnd) {
      return res.status(400).json({
        message: 'Cannot withdraw project after hackathon has ended'
      });
    }

    // Withdraw project (soft delete)
    await query(
      'UPDATE projects SET withdrawn = true, updated_at = NOW() WHERE id = $1',
      [id]
    );

    res.json({
      message: 'Project withdrawn successfully'
    });

  } catch (error) {
    console.error('Withdraw project error:', error);
    res.status(500).json({
      message: 'Internal server error withdrawing project'
    });
  }
};
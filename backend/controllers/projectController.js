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

    // Validate and normalize repo_link - must start with http:// or https://
    const normalizedRepoLink = repo_link.trim();
    if (!normalizedRepoLink.match(/^https?:\/\//i)) {
      return res.status(400).json({
        message: 'Repository link must start with http:// or https://'
      });
    }

    // Normalize empty strings to null for optional fields
    const normalizedDemoLink = demo_video_link && demo_video_link.trim() !== '' 
      ? demo_video_link.trim() 
      : null;
    
    // Validate demo_video_link format if provided
    if (normalizedDemoLink && !normalizedDemoLink.match(/^https?:\/\//i)) {
      return res.status(400).json({
        message: 'Demo video link must start with http:// or https://'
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
        team_id, teamInfo.hackathon_id, title.trim(), description.trim(),
        normalizedRepoLink, normalizedDemoLink
      ]
    );

    const project = projectResult.rows[0];

    // Add technology stack if provided
    if (tech_stack && tech_stack.length > 0) {
      for (const tech of tech_stack) {
        // Validate tech object has required fields
        const techName = tech.name || tech.technology || tech;
        const techCategory = tech.category || 'other';
        
        // Skip if tech name is empty or invalid
        if (!techName || typeof techName !== 'string' || techName.trim() === '') {
          console.warn('⚠️ Skipping invalid tech stack item:', tech);
          continue;
        }
        
        try {
          await query(
            `INSERT INTO project_tech_stack (project_id, technology, category)
             VALUES ($1, $2, $3)`,
            [project.id, techName.trim(), techCategory.trim()]
          );
        } catch (techError) {
          // Log but don't fail the entire submission if tech stack insertion fails
          console.error('⚠️ Failed to insert tech stack item:', techError);
          console.error('⚠️ Tech item:', tech);
        }
      }
    }

    // Get project with tech stack
    const techStackResult = await query(
      'SELECT technology, category FROM project_tech_stack WHERE project_id = $1',
      [project.id]
    );

    // Automatically assign project to judges using round-robin distribution
    try {
      const JUDGES_PER_PROJECT = 2; // Number of judges to assign per project (round-robin)
      
      // Get all judges assigned to this hackathon
      const hackathonJudgesResult = await query(
        'SELECT judge_id FROM hackathon_judges WHERE hackathon_id = $1 ORDER BY judge_id',
        [teamInfo.hackathon_id]
      );

      const judges = hackathonJudgesResult.rows.map(row => row.judge_id);

      // If no judges assigned, skip assignment
      if (judges.length === 0) {
        console.warn(`⚠️ No judges assigned to hackathon ${teamInfo.hackathon_id}. Project will need manual assignment.`);
      } else if (judges.length < JUDGES_PER_PROJECT) {
        // If fewer judges than needed, assign to all available judges
        console.warn(
          `⚠️ Only ${judges.length} judge(s) available, but ${JUDGES_PER_PROJECT} needed per project. ` +
          `Assigning to all available judges.`
        );
        
        for (const judgeId of judges) {
          try {
            await query(
              `INSERT INTO project_evaluations (project_id, judge_id, status) 
               VALUES ($1, $2, 'assigned')`,
              [project.id, judgeId]
            );
          } catch (assignError) {
            console.error(`Failed to assign project to judge ${judgeId}:`, assignError);
          }
        }
      } else {
        // Round-robin distribution: Count existing projects to determine rotation position
        const existingProjectsCount = await query(
          'SELECT COUNT(*) as count FROM projects WHERE hackathon_id = $1 AND id != $2',
          [teamInfo.hackathon_id, project.id]
        );
        
        const projectIndex = parseInt(existingProjectsCount.rows[0].count);
        
        // Calculate which judges to assign using round-robin
        // Start from projectIndex * JUDGES_PER_PROJECT and wrap around
        const startIndex = (projectIndex * JUDGES_PER_PROJECT) % judges.length;
        const assignedJudges = [];
        
        for (let i = 0; i < JUDGES_PER_PROJECT; i++) {
          const judgeIndex = (startIndex + i) % judges.length;
          const judgeId = judges[judgeIndex];
          
          try {
            // Check if judge has ever declared a conflict for this project (prevent reassignment)
            const conflictCheck = await query(
              `SELECT id FROM project_evaluations 
               WHERE project_id = $1 AND judge_id = $2
               AND status = 'conflict'`,
              [project.id, judgeId]
            );

            if (conflictCheck.rows.length > 0) {
              console.log(`⚠️ Skipping judge ${judgeId}: Has conflict history for project ${project.id}`);
              continue; // Skip this judge and try next one
            }

            // Check if already assigned (safety check)
            const existingAssignment = await query(
              `SELECT id FROM project_evaluations 
               WHERE project_id = $1 AND judge_id = $2
               AND (resolved_at IS NULL OR status != 'conflict')`,
              [project.id, judgeId]
            );

            if (existingAssignment.rows.length === 0) {
              // Create evaluation record
              await query(
                `INSERT INTO project_evaluations (project_id, judge_id, status) 
                 VALUES ($1, $2, 'assigned')`,
                [project.id, judgeId]
              );
              assignedJudges.push(judgeId);
            }
          } catch (assignError) {
            console.error(`Failed to assign project to judge ${judgeId}:`, assignError);
          }
        }

        if (assignedJudges.length > 0) {
          console.log(
            `✅ Round-robin assignment: Project ${project.id} assigned to ${assignedJudges.length} judge(s) ` +
            `(judges: ${assignedJudges.join(', ')})`
          );
        }
      }

    } catch (autoAssignError) {
      // Don't fail the project submission if auto-assignment fails
      // Just log the error - project is still created successfully
      console.error('⚠️ Failed to auto-assign project to judges:', autoAssignError);
      console.error('⚠️ Project was still created successfully, but manual assignment may be needed.');
    }

    res.status(201).json({
      message: 'Project submitted successfully',
      project: {
        ...project,
        tech_stack: techStackResult.rows
      }
    });

  } catch (error) {
    console.error('❌ Create project error:', error);
    console.error('❌ Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      constraint: error.constraint,
      stack: error.stack
    });
    
    if (error.code === '23505') { // Unique violation
      return res.status(400).json({
        message: 'This team already has a project submission'
      });
    }
    
    if (error.code === '23503') { // Foreign key violation
      return res.status(400).json({
        message: 'Invalid team or hackathon reference'
      });
    }
    
    if (error.code === '23502') { // Not null violation
      return res.status(400).json({
        message: 'Required field is missing: ' + (error.column || 'unknown')
      });
    }
    
    res.status(500).json({
      message: 'Internal server error submitting project',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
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

    // Validate repo_link if being updated
    if (updates.repo_link !== undefined) {
      const normalizedRepoLink = updates.repo_link.trim();
      if (!normalizedRepoLink.match(/^https?:\/\//i)) {
        return res.status(400).json({
          message: 'Repository link must start with http:// or https://'
        });
      }
      updates.repo_link = normalizedRepoLink;
    }

    // Validate and normalize demo_video_link if being updated
    if (updates.demo_video_link !== undefined) {
      if (updates.demo_video_link && updates.demo_video_link.trim() !== '') {
        const normalizedDemoLink = updates.demo_video_link.trim();
        if (!normalizedDemoLink.match(/^https?:\/\//i)) {
          return res.status(400).json({
            message: 'Demo video link must start with http:// or https://'
          });
        }
        updates.demo_video_link = normalizedDemoLink;
      } else {
        updates.demo_video_link = null;
      }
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
        // Trim string fields
        if (typeof updates[field] === 'string' && field !== 'status') {
          values.push(updates[field].trim());
        } else {
          values.push(updates[field]);
        }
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
import { query } from '../config/database.js';

// Judge assignment limits
const HACKATHON_MIN_JUDGES = 2;
const HACKATHON_MAX_JUDGES = 15;
const PROJECT_MIN_JUDGES = 2;
const PROJECT_MAX_JUDGES = 7;

// Assign judge to projects
export const assignJudgeToProjects = async (req, res) => {
  try {
    const { judge_id, project_ids, hackathon_id } = req.body;

    console.log('📋 Assignment request received:', {
      judge_id,
      project_ids,
      hackathon_id,
      organizer_id: req.user.id,
      organizer_email: req.user.email
    });

    // Validation
    if (!judge_id || !project_ids || !hackathon_id) {
      return res.status(400).json({
        message: 'Judge ID, project IDs, and hackathon ID are required'
      });
    }

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can assign judges'
      });
    }

    // Get judge details for verification
    const judgeCheck = await query(
      'SELECT id, email, username, role FROM users WHERE id = $1',
      [judge_id]
    );

    if (judgeCheck.rows.length === 0) {
      console.error('❌ Judge not found with ID:', judge_id);
      return res.status(400).json({
        message: 'Judge not found'
      });
    }

    const judgeInfo = judgeCheck.rows[0];
    
    if (judgeInfo.role !== 'judge') {
      console.error('❌ User is not a judge:', judgeInfo);
      return res.status(400).json({
        message: `User ${judgeInfo.email} is not a judge (role: ${judgeInfo.role})`
      });
    }

    console.log('✅ Judge verified:', {
      id: judgeInfo.id,
      email: judgeInfo.email,
      username: judgeInfo.username
    });

    // Check if hackathon has judging criteria set up
    const criteriaCheck = await query(
      'SELECT COUNT(*) as count FROM judging_criteria WHERE hackathon_id = $1',
      [hackathon_id]
    );
    
    const criteriaCount = parseInt(criteriaCheck.rows[0].count);
    if (criteriaCount === 0) {
      return res.status(400).json({
        message: 'Cannot assign projects: This hackathon does not have judging criteria set up. Please set up judging criteria first before assigning projects to judges.'
      });
    }

    console.log(`✅ Hackathon has ${criteriaCount} judging criteria defined`);

    const assignments = [];
    const errors = [];
    const judgeIdInt = parseInt(judge_id);
    const hackathonIdInt = parseInt(hackathon_id);

    // Assign judge to each project
    for (const project_id of project_ids) {
      const projectIdInt = parseInt(project_id);
      
      try {
        console.log(`🔄 Processing project ${projectIdInt} for judge ${judgeIdInt}`);
        
        // Check if project exists and belongs to hackathon
        const projectCheck = await query(
          'SELECT id, title FROM projects WHERE id = $1 AND hackathon_id = $2',
          [projectIdInt, hackathonIdInt]
        );

        if (projectCheck.rows.length === 0) {
          const errorMsg = `Project ${projectIdInt} not found in hackathon ${hackathonIdInt}`;
          console.error('❌', errorMsg);
          errors.push(errorMsg);
          continue;
        }

        console.log(`✅ Project found: ${projectCheck.rows[0].title} (ID: ${projectIdInt})`);

        // Check if assignment already exists
        const existingAssignment = await query(
          'SELECT id FROM hackathon_judges WHERE hackathon_id = $1 AND judge_id = $2',
          [hackathonIdInt, judgeIdInt]
        );

        if (existingAssignment.rows.length === 0) {
          // Check hackathon judge limit before adding
          const hackathonJudgesCount = await query(
            'SELECT COUNT(*) as count FROM hackathon_judges WHERE hackathon_id = $1',
            [hackathonIdInt]
          );
          const hackathonCount = parseInt(hackathonJudgesCount.rows[0].count);
          
          if (hackathonCount >= HACKATHON_MAX_JUDGES) {
            errors.push(`Project ${projectIdInt}: Cannot assign judge. Hackathon already has maximum ${HACKATHON_MAX_JUDGES} judges.`);
            continue;
          }

          // Add judge to hackathon judges if not already assigned
          await query(
            'INSERT INTO hackathon_judges (hackathon_id, judge_id) VALUES ($1, $2)',
            [hackathonIdInt, judgeIdInt]
          );
        }

        // Check if judge has ever declared a conflict for this project (prevent reassignment)
        const conflictHistory = await query(
          `SELECT pe.id, pe.status, pe.resolved_at, pe.overall_feedback 
           FROM project_evaluations pe 
           WHERE pe.project_id = $1 AND pe.judge_id = $2
           AND pe.status = 'conflict'`,
          [projectIdInt, judgeIdInt]
        );

        if (conflictHistory.rows.length > 0) {
          // Judge has declared a conflict for this project - prevent reassignment
          const conflict = conflictHistory.rows[0];
          const conflictDate = conflict.resolved_at 
            ? new Date(conflict.resolved_at).toLocaleDateString()
            : 'previously';
          
          errors.push(
            `Project ${projectIdInt}: Cannot assign judge ${judgeInfo.email}. ` +
            `This judge declared a conflict of interest for this project ${conflictDate}. ` +
            `Once a judge declares a conflict, they cannot be reassigned to the same project.`
          );
          console.warn(`⚠️ Skipping assignment: Judge ${judgeIdInt} has conflict history for project ${projectIdInt}`);
          continue;
        }

        // Check if project is already assigned to this judge (excluding resolved conflicts)
        const existingProjectAssignment = await query(
          `SELECT pe.id, pe.status, pe.resolved_at FROM project_evaluations pe 
           WHERE pe.project_id = $1 AND pe.judge_id = $2
           AND (pe.resolved_at IS NULL OR pe.status != 'conflict')`,
          [projectIdInt, judgeIdInt]
        );

        if (existingProjectAssignment.rows.length === 0) {
          // Check maximum limit for project judges (excluding resolved conflicts)
          const projectJudgesCount = await query(
            `SELECT COUNT(DISTINCT pe.judge_id) as count 
             FROM project_evaluations pe 
             WHERE pe.project_id = $1
             AND (pe.resolved_at IS NULL OR pe.status != 'conflict')`,
            [projectIdInt]
          );
          const projectCount = parseInt(projectJudgesCount.rows[0].count);
          
          if (projectCount >= PROJECT_MAX_JUDGES) {
            errors.push(`Project ${projectIdInt}: Maximum ${PROJECT_MAX_JUDGES} judges allowed per project. Currently has ${projectCount} judges.`);
            continue;
          }

          // Create new assignment (no conflict history exists)
          console.log(`📝 Creating evaluation record for project ${projectIdInt} and judge ${judgeIdInt} (${judgeInfo.email})`);

          // Create evaluation record
          const result = await query(
            `INSERT INTO project_evaluations (project_id, judge_id, status) 
             VALUES ($1, $2, 'assigned')
             RETURNING id`,
            [projectIdInt, judgeIdInt]
          );

          const evaluationId = result.rows[0].id;
          console.log(`✅ Successfully created evaluation record ${evaluationId} for project ${projectIdInt} and judge ${judgeIdInt} (${judgeInfo.email})`);

          // Verify the assignment was created
          const verifyAssignment = await query(
            'SELECT id, project_id, judge_id, status FROM project_evaluations WHERE id = $1',
            [evaluationId]
          );
          
          if (verifyAssignment.rows.length > 0) {
            console.log(`✅ Verification: Assignment exists in database:`, verifyAssignment.rows[0]);
          } else {
            console.error(`❌ Verification failed: Assignment ${evaluationId} not found after creation!`);
          }

          assignments.push({
            project_id: projectIdInt,
            evaluation_id: evaluationId,
            status: 'assigned',
            judge_email: judgeInfo.email
          });
        } else {
          assignments.push({
            project_id: projectIdInt,
            evaluation_id: existingProjectAssignment.rows[0].id,
            status: 'already_assigned'
          });
        }
      } catch (error) {
        console.error(`❌ Error assigning project ${projectIdInt}:`, error);
        errors.push(`Failed to assign project ${projectIdInt}: ${error.message}`);
      }
    }

    console.log('📊 Assignment summary:', {
      total_requested: project_ids.length,
      successful: assignments.length,
      errors: errors.length,
      judge_id: judgeIdInt,
      judge_email: judgeInfo.email
    });

    res.json({
      message: 'Judge assignments completed',
      assignments,
      errors: errors.length > 0 ? errors : undefined,
      summary: {
        total_requested: project_ids.length,
        successful: assignments.length,
        failed: errors.length,
        judge_id: judgeIdInt,
        judge_email: judgeInfo.email
      }
    });

  } catch (error) {
    console.error('Assign judge error:', error);
    res.status(500).json({
      message: 'Internal server error assigning judge'
    });
  }
};

// Get all judges (Organizer only)
export const getAllJudges = async (req, res) => {
  try {
    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can view all judges'
      });
    }

    const result = await query(
      `SELECT id, username, email, bio, skills, profile_picture_url, created_at
       FROM users 
       WHERE role = 'judge'
       ORDER BY username ASC`
    );

    res.json({
      judges: result.rows
    });

  } catch (error) {
    console.error('Get all judges error:', error);
    res.status(500).json({
      message: 'Internal server error fetching judges'
    });
  }
};

// Get judges assigned to a hackathon (Organizer only)
export const getHackathonJudges = async (req, res) => {
  try {
    const { hackathon_id } = req.params;
    console.log('🔍 getHackathonJudges called for hackathon_id:', hackathon_id);
    console.log('🔍 User ID:', req.user.id, 'Role:', req.user.role);

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      console.log('❌ User is not an organizer');
      return res.status(403).json({
        message: 'Only organizers can view hackathon judges'
      });
    }

    // Check if hackathon exists and user is the organizer
    console.log('🔍 Checking hackathon existence...');
    const hackathonResult = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonResult.rows.length === 0) {
      console.log('❌ Hackathon not found');
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    const organizerId = hackathonResult.rows[0].organizer_id;
    console.log('🔍 Hackathon organizer_id:', organizerId, 'User ID:', req.user.id);

    if (organizerId !== req.user.id) {
      console.log('❌ User is not the organizer of this hackathon');
      return res.status(403).json({
        message: 'You can only view judges for your own hackathons'
      });
    }

    // Note: We'll try to query directly. If table doesn't exist, the query will fail
    // and we'll catch it below

    // Query hackathon_judges table
    console.log('🔍 Querying hackathon_judges for hackathon_id:', hackathon_id);
    let result;
    try {
      // Query using assigned_at column (which exists in the table)
      result = await query(
        `SELECT u.id, u.username, u.email, u.bio, u.skills, u.profile_picture_url,
                hj.assigned_at,
                0 as assigned_projects_count
         FROM hackathon_judges hj
         JOIN users u ON hj.judge_id = u.id
         WHERE hj.hackathon_id = $1
         ORDER BY hj.assigned_at DESC`,
        [hackathon_id]
      );
      
      console.log(`✅ Query successful. Found ${result.rows.length} assigned judges`);
      if (result.rows.length > 0) {
        console.log('✅ Judge IDs:', result.rows.map(r => r.id));
      }
    } catch (queryError) {
      console.error('❌ Database query error:', queryError);
      console.error('❌ Error code:', queryError.code);
      console.error('❌ Error message:', queryError.message);
      console.error('❌ Error detail:', queryError.detail);
      console.error('❌ Error hint:', queryError.hint);
      
      // If table doesn't exist (PostgreSQL error code 42P01), return empty array
      if (queryError.code === '42P01') {
        console.warn('⚠️ Table does not exist. Returning empty array.');
        return res.json({
          judges: []
        });
      }
      // Re-throw to be caught by outer catch
      throw queryError;
    }

    console.log('✅ Sending response with', result.rows.length, 'judges');
    
    // Get judge count for limit checking
    const judgeCount = result.rows.length;
    
    res.json({
      judges: result.rows,
      count: judgeCount,
      limits: {
        min: HACKATHON_MIN_JUDGES,
        max: HACKATHON_MAX_JUDGES
      },
      meetsMinimum: judgeCount >= HACKATHON_MIN_JUDGES,
      meetsMaximum: judgeCount < HACKATHON_MAX_JUDGES
    });

  } catch (error) {
    console.error('❌ Get hackathon judges error:', error);
    console.error('❌ Error code:', error.code);
    console.error('❌ Error message:', error.message);
    console.error('❌ Error stack:', error.stack);
    res.status(500).json({
      message: 'Internal server error fetching hackathon judges',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
      errorCode: process.env.NODE_ENV === 'development' ? error.code : undefined
    });
  }
};

// Assign judge to hackathon (Organizer only)
export const assignJudgeToHackathon = async (req, res) => {
  try {
    const { hackathon_id, judge_id } = req.body;

    // Validation
    if (!hackathon_id || !judge_id) {
      return res.status(400).json({
        message: 'Hackathon ID and Judge ID are required'
      });
    }

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can assign judges'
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
        message: 'You can only assign judges to your own hackathons'
      });
    }

    // Check if user is actually a judge
    const judgeCheck = await query(
      'SELECT id FROM users WHERE id = $1 AND role = $2',
      [judge_id, 'judge']
    );

    if (judgeCheck.rows.length === 0) {
      return res.status(400).json({
        message: 'User is not a judge'
      });
    }

    // Check if already assigned
    const existingAssignment = await query(
      'SELECT id FROM hackathon_judges WHERE hackathon_id = $1 AND judge_id = $2',
      [hackathon_id, judge_id]
    );

    if (existingAssignment.rows.length > 0) {
      return res.status(400).json({
        message: 'Judge is already assigned to this hackathon'
      });
    }

    // Check maximum limit for hackathon judges
    const currentJudgesCount = await query(
      'SELECT COUNT(*) as count FROM hackathon_judges WHERE hackathon_id = $1',
      [hackathon_id]
    );

    const count = parseInt(currentJudgesCount.rows[0].count);
    if (count >= HACKATHON_MAX_JUDGES) {
      return res.status(400).json({
        message: `Maximum ${HACKATHON_MAX_JUDGES} judges allowed per hackathon. Currently have ${count} judges.`
      });
    }

    // Assign judge to hackathon
    const result = await query(
      `INSERT INTO hackathon_judges (hackathon_id, judge_id) 
       VALUES ($1, $2)
       RETURNING *`,
      [hackathon_id, judge_id]
    );

    res.status(201).json({
      message: 'Judge assigned to hackathon successfully',
      assignment: result.rows[0]
    });

  } catch (error) {
    console.error('Assign judge to hackathon error:', error);
    if (error.code === '23505') { // Unique violation
      return res.status(400).json({
        message: 'Judge is already assigned to this hackathon'
      });
    }
    res.status(500).json({
      message: 'Internal server error assigning judge to hackathon'
    });
  }
};

// Remove judge from hackathon (Organizer only)
export const removeJudgeFromHackathon = async (req, res) => {
  try {
    const { hackathon_id, judge_id } = req.params;

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can remove judges'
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
        message: 'You can only remove judges from your own hackathons'
      });
    }

    // Check minimum limit before removing
    const currentJudgesCount = await query(
      'SELECT COUNT(*) as count FROM hackathon_judges WHERE hackathon_id = $1',
      [hackathon_id]
    );
    const count = parseInt(currentJudgesCount.rows[0].count);

    if (count <= HACKATHON_MIN_JUDGES) {
      return res.status(400).json({
        message: `Cannot remove judge. Hackathon must have at least ${HACKATHON_MIN_JUDGES} judges. Currently has ${count} judge(s).`
      });
    }

    // Remove judge from hackathon
    await query(
      'DELETE FROM hackathon_judges WHERE hackathon_id = $1 AND judge_id = $2',
      [hackathon_id, judge_id]
    );

    res.json({
      message: 'Judge removed from hackathon successfully'
    });

  } catch (error) {
    console.error('Remove judge from hackathon error:', error);
    res.status(500).json({
      message: 'Internal server error removing judge from hackathon'
    });
  }
};

// Get hackathons assigned to judge
export const getMyHackathons = async (req, res) => {
  try {
    // Check if user is a judge
    if (req.user.role !== 'judge') {
      return res.status(403).json({
        message: 'Only judges can view their assigned hackathons'
      });
    }

    let result;
    try {
      // Try with assigned_at first (if column exists)
      result = await query(
        `SELECT 
          h.id as hackathon_id,
          h.name as hackathon_name,
          h.description,
          h.start_date,
          h.end_date,
          h.status,
          h.location_type,
          h.location,
          hj.assigned_at,
          (SELECT COUNT(*) FROM project_evaluations pe 
           JOIN projects p ON pe.project_id = p.id 
           WHERE pe.judge_id = $1 AND p.hackathon_id = h.id) as assigned_projects_count
         FROM hackathon_judges hj
         JOIN hackathons h ON hj.hackathon_id = h.id
         WHERE hj.judge_id = $1
         ORDER BY hj.assigned_at DESC`,
        [req.user.id]
      );
    } catch (error) {
      // Fallback to created_at if assigned_at doesn't exist
      if (error.code === '42703') { // undefined_column error
        result = await query(
          `SELECT 
            h.id as hackathon_id,
            h.name as hackathon_name,
            h.description,
            h.start_date,
            h.end_date,
            h.status,
            h.location_type,
            h.location,
            hj.created_at as assigned_at,
            (SELECT COUNT(*) FROM project_evaluations pe 
             JOIN projects p ON pe.project_id = p.id 
             WHERE pe.judge_id = $1 AND p.hackathon_id = h.id) as assigned_projects_count
           FROM hackathon_judges hj
           JOIN hackathons h ON hj.hackathon_id = h.id
           WHERE hj.judge_id = $1
           ORDER BY hj.created_at DESC`,
          [req.user.id]
        );
      } else {
        throw error;
      }
    }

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

// Get judge's assigned projects
export const getMyAssignments = async (req, res) => {
  try {
    // Check if user is a judge
    if (req.user.role !== 'judge') {
      return res.status(403).json({
        message: 'Only judges can view assignments'
      });
    }

    const judgeId = parseInt(req.user.id);
    console.log('🔍 Fetching assignments for judge_id:', judgeId, 'User:', req.user.username, 'Email:', req.user.email);

    // Verify judge user details
    const userCheck = await query(
      'SELECT id, email, username, role FROM users WHERE id = $1',
      [judgeId]
    );
    
    if (userCheck.rows.length > 0) {
      console.log('✅ Judge user details:', userCheck.rows[0]);
    } else {
      console.error('❌ Judge user not found in database!');
    }

    // First, check if there are any assignments at all for this judge
    const assignmentCheck = await query(
      'SELECT COUNT(*) as count FROM project_evaluations WHERE judge_id = $1',
      [judgeId]
    );
    const totalAssignments = parseInt(assignmentCheck.rows[0].count);
    console.log('📊 Total assignments in database for this judge:', totalAssignments);

    // If there are assignments but query returns none, show details
    if (totalAssignments > 0) {
      const assignmentDetails = await query(
        `SELECT pe.id, pe.project_id, pe.judge_id, pe.status, p.title, p.team_id, p.hackathon_id
         FROM project_evaluations pe
         LEFT JOIN projects p ON pe.project_id = p.id
         WHERE pe.judge_id = $1
         LIMIT 5`,
        [judgeId]
      );
      console.log('📋 Sample assignments:', assignmentDetails.rows);
    }

    const result = await query(
      `SELECT 
        pe.id as evaluation_id,
        pe.status as evaluation_status,
        p.id as project_id,
        p.title as project_title,
        p.description as project_description,
        p.repo_link as project_repo,
        p.demo_video_link as project_demo,
        t.name as team_name,
        h.id as hackathon_id,
        h.name as hackathon_name,
        COALESCE(
          json_agg(
            DISTINCT jsonb_build_object(
              'technology', pts.technology,
              'category', pts.category
            )
          ) FILTER (WHERE pts.technology IS NOT NULL),
          '[]'::json
        ) as tech_stack,
        (SELECT COUNT(*) FROM scores s WHERE s.evaluation_id = pe.id) as scores_submitted,
        (SELECT AVG(s.score) FROM scores s WHERE s.evaluation_id = pe.id) as average_score
       FROM project_evaluations pe
       INNER JOIN projects p ON pe.project_id = p.id
       INNER JOIN teams t ON p.team_id = t.id
       INNER JOIN hackathons h ON p.hackathon_id = h.id
       LEFT JOIN project_tech_stack pts ON p.id = pts.project_id
       WHERE pe.judge_id = $1
       GROUP BY pe.id, p.id, p.title, p.description, p.repo_link, p.demo_video_link, t.name, h.id, h.name, pe.status
       ORDER BY pe.status, p.title`,
      [judgeId]
    );

    console.log('✅ Found', result.rows.length, 'assignments after JOINs');

    // If we have assignments in DB but none after JOINs, there might be missing relationships
    if (parseInt(assignmentCheck.rows[0].count) > 0 && result.rows.length === 0) {
      console.warn('⚠️ WARNING: Assignments exist but were filtered out by JOINs. Check project/team/hackathon relationships.');
      
      // Get details about missing relationships
      const missingRelations = await query(
        `SELECT 
          pe.id as evaluation_id,
          pe.project_id,
          p.id as project_exists,
          p.team_id,
          p.hackathon_id,
          t.id as team_exists,
          h.id as hackathon_exists
         FROM project_evaluations pe
         LEFT JOIN projects p ON pe.project_id = p.id
         LEFT JOIN teams t ON p.team_id = t.id
         LEFT JOIN hackathons h ON p.hackathon_id = h.id
         WHERE pe.judge_id = $1
         LIMIT 5`,
        [judgeId]
      );
      console.log('🔍 Missing relationship details:', missingRelations.rows);
    }

    res.json({
      assignments: result.rows
    });

  } catch (error) {
    console.error('❌ Get assignments error:', error);
    console.error('❌ Error details:', error.message, error.stack);
    res.status(500).json({
      message: 'Internal server error fetching assignments',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

// Submit project evaluation
export const submitEvaluation = async (req, res) => {
  try {
    const { evaluation_id, scores, comments } = req.body;

    // Validation
    if (!evaluation_id || !scores) {
      return res.status(400).json({
        message: 'Evaluation ID and scores are required'
      });
    }

    // Check if user is a judge
    if (req.user.role !== 'judge') {
      return res.status(403).json({
        message: 'Only judges can submit evaluations'
      });
    }

    // Check if evaluation exists and belongs to this judge
    const evaluationResult = await query(
      'SELECT * FROM project_evaluations WHERE id = $1 AND judge_id = $2',
      [evaluation_id, req.user.id]
    );

    if (evaluationResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Evaluation not found or you do not have permission'
      });
    }

    // Start transaction - delete old scores and insert new ones
    await query('BEGIN');

    try {
      // Delete existing scores
      await query(
        'DELETE FROM scores WHERE evaluation_id = $1',
        [evaluation_id]
      );

      // Insert new scores and calculate weighted average
      let totalWeightedScore = 0;
      let totalWeight = 0;
      const allFeedback = [];

      for (const score of scores) {
        await query(
          `INSERT INTO scores (evaluation_id, criterion_id, score, feedback)
           VALUES ($1, $2, $3, $4)`,
          [evaluation_id, score.criterion_id, score.score, score.feedback || score.comments || null]
        );

        // Get criterion weight for weighted average calculation
        const criterionResult = await query(
          'SELECT weight FROM judging_criteria WHERE id = $1',
          [score.criterion_id]
        );
        
        if (criterionResult.rows.length > 0) {
          const weight = parseFloat(criterionResult.rows[0].weight) || 1.0;
          totalWeightedScore += parseFloat(score.score) * weight;
          totalWeight += weight;
        }

        if (score.feedback || score.comments) {
          allFeedback.push(score.feedback || score.comments);
        }
      }

      // Calculate overall score (weighted average)
      const overallScore = totalWeight > 0 ? (totalWeightedScore / totalWeight) : null;
      const overallFeedback = comments || allFeedback.join('; ') || null;

      // Update evaluation status with overall score and feedback
      await query(
        `UPDATE project_evaluations 
         SET status = $1, submitted_at = NOW(), overall_score = $2, overall_feedback = $3 
         WHERE id = $4`,
        ['completed', overallScore, overallFeedback, evaluation_id]
      );

      await query('COMMIT');

      res.json({
        message: 'Evaluation submitted successfully'
      });

    } catch (error) {
      await query('ROLLBACK');
      throw error;
    }

  } catch (error) {
    console.error('Submit evaluation error:', error);
    res.status(500).json({
      message: 'Internal server error submitting evaluation'
    });
  }
};

// Get evaluation details
export const getEvaluationDetails = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if user is a judge
    if (req.user.role !== 'judge') {
      return res.status(403).json({
        message: 'Only judges can view evaluation details'
      });
    }

    const result = await query(
      `SELECT 
        pe.id as evaluation_id,
        pe.status,
        pe.submitted_at,
        pe.overall_score,
        pe.overall_feedback,
        p.id as project_id,
        p.title,
        p.description,
        p.repo_link,
        p.demo_video_link,
        t.name as team_name,
        h.id as hackathon_id,
        h.name as hackathon_name,
        json_agg(
          DISTINCT jsonb_build_object(
            'technology', pts.technology,
            'category', pts.category
          )
        ) as tech_stack
       FROM project_evaluations pe
       JOIN projects p ON pe.project_id = p.id
       JOIN teams t ON p.team_id = t.id
       JOIN hackathons h ON p.hackathon_id = h.id
       LEFT JOIN project_tech_stack pts ON p.id = pts.project_id
       WHERE pe.id = $1 AND pe.judge_id = $2
       GROUP BY pe.id, p.id, t.name, h.id, h.name`,
      [id, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Evaluation not found'
      });
    }

    // Get scores
    const scoresResult = await query(
      `SELECT s.id, s.criterion_id, s.score, s.feedback, c.name as criterion_name, c.weight
       FROM scores s
       JOIN judging_criteria c ON s.criterion_id = c.id
       WHERE s.evaluation_id = $1`,
      [id]
    );

    res.json({
      evaluation: result.rows[0],
      scores: scoresResult.rows
    });

  } catch (error) {
    console.error('Get evaluation details error:', error);
    res.status(500).json({
      message: 'Internal server error fetching evaluation details'
    });
  }
};

// Declare conflict of interest
export const declareConflict = async (req, res) => {
  try {
    const { evaluation_id, reason } = req.body;

    // Validation
    if (!evaluation_id || !reason) {
      return res.status(400).json({
        message: 'Evaluation ID and reason are required'
      });
    }

    // Check if user is a judge
    if (req.user.role !== 'judge') {
      return res.status(403).json({
        message: 'Only judges can declare conflicts'
      });
    }

    // Check if evaluation exists and belongs to this judge
    const evaluationResult = await query(
      'SELECT * FROM project_evaluations WHERE id = $1 AND judge_id = $2',
      [evaluation_id, req.user.id]
    );

    if (evaluationResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Evaluation not found or you do not have permission'
      });
    }

    // Update evaluation status to conflict
    await query(
      `UPDATE project_evaluations 
       SET status = 'conflict', overall_feedback = $1, submitted_at = NOW() 
       WHERE id = $2`,
      [reason, evaluation_id]
    );

    res.json({
      message: 'Conflict of interest declared successfully'
    });

  } catch (error) {
    console.error('Declare conflict error:', error);
    res.status(500).json({
      message: 'Internal server error declaring conflict'
    });
  }
};

// Get judging criteria for judge's assigned hackathons
export const getMyJudgingCriteria = async (req, res) => {
  try {
    // Check if user is a judge
    if (req.user.role !== 'judge') {
      return res.status(403).json({
        message: 'Only judges can view judging criteria'
      });
    }

    // Get all hackathons the judge is assigned to
    const hackathonsResult = await query(
      `SELECT DISTINCT h.id, h.name, h.description
       FROM hackathon_judges hj
       JOIN hackathons h ON hj.hackathon_id = h.id
       WHERE hj.judge_id = $1
       ORDER BY h.name`,
      [req.user.id]
    );

    const hackathons = hackathonsResult.rows;
    const criteriaByHackathon = [];

    // Get criteria for each hackathon
    for (const hackathon of hackathons) {
      const criteriaResult = await query(
        `SELECT id, name, description, weight, max_score
         FROM judging_criteria
         WHERE hackathon_id = $1
         ORDER BY weight DESC, name`,
        [hackathon.id]
      );

      criteriaByHackathon.push({
        hackathon_id: hackathon.id,
        hackathon_name: hackathon.name,
        hackathon_description: hackathon.description,
        criteria: criteriaResult.rows
      });
    }

    res.json({
      criteria: criteriaByHackathon
    });

  } catch (error) {
    console.error('Get judging criteria error:', error);
    res.status(500).json({
      message: 'Internal server error fetching judging criteria'
    });
  }
};

// Get hackathon results
export const getHackathonResults = async (req, res) => {
  try {
    const { hackathon_id } = req.query;

    if (!hackathon_id) {
      return res.status(400).json({
        message: 'Hackathon ID is required'
      });
    }

    const result = await query(
      `SELECT 
        p.id as project_id,
        p.title as project_title,
        p.description,
        t.name as team_name,
        AVG(pe.overall_score) as average_score,
        COUNT(pe.id) as evaluation_count,
        json_agg(
          DISTINCT jsonb_build_object(
            'technology', pts.technology,
            'category', pts.category
          )
        ) as tech_stack
       FROM projects p
       JOIN teams t ON p.team_id = t.id
       LEFT JOIN project_evaluations pe ON p.id = pe.project_id AND pe.status = 'completed'
       LEFT JOIN project_tech_stack pts ON p.id = pts.project_id
       WHERE p.hackathon_id = $1 AND p.withdrawn = false
       GROUP BY p.id, t.name
       HAVING COUNT(pe.id) > 0
       ORDER BY average_score DESC NULLS LAST`,
      [hackathon_id]
    );

    res.json({
      results: result.rows,
      hackathon_id: parseInt(hackathon_id)
    });

  } catch (error) {
    console.error('Get results error:', error);
    res.status(500).json({
      message: 'Internal server error fetching results'
    });
  }
};

// Get conflicts for organizer's hackathons (Organizer only)
export const getConflicts = async (req, res) => {
  try {
    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can view conflicts'
      });
    }

    const { hackathon_id } = req.query;

    // Build query to get conflicts (both resolved and unresolved)
    let queryText = `
      SELECT 
        pe.id as evaluation_id,
        pe.status,
        pe.overall_feedback as conflict_reason,
        pe.submitted_at as conflict_declared_at,
        pe.resolved_at,
        p.id as project_id,
        p.title as project_title,
        p.description as project_description,
        t.name as team_name,
        h.id as hackathon_id,
        h.name as hackathon_name,
        u.id as judge_id,
        u.username as judge_username,
        u.email as judge_email
      FROM project_evaluations pe
      JOIN projects p ON pe.project_id = p.id
      JOIN teams t ON p.team_id = t.id
      JOIN hackathons h ON p.hackathon_id = h.id
      JOIN users u ON pe.judge_id = u.id
      WHERE pe.status = 'conflict'
      AND h.organizer_id = $1
    `;

    const queryParams = [req.user.id];

    // Filter by hackathon if provided
    if (hackathon_id) {
      queryText += ' AND h.id = $2';
      queryParams.push(hackathon_id);
    }

    queryText += ' ORDER BY pe.submitted_at DESC';

    const result = await query(queryText, queryParams);

    res.json({
      conflicts: result.rows
    });

  } catch (error) {
    console.error('Get conflicts error:', error);
    res.status(500).json({
      message: 'Internal server error fetching conflicts'
    });
  }
};

// Remove conflict assignment (Organizer only)
export const removeConflictAssignment = async (req, res) => {
  try {
    const { evaluation_id } = req.params;

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can remove conflict assignments'
      });
    }

    // Check if evaluation exists and is a conflict
    const evaluationResult = await query(
      `SELECT pe.*, h.organizer_id
       FROM project_evaluations pe
       JOIN projects p ON pe.project_id = p.id
       JOIN hackathons h ON p.hackathon_id = h.id
       WHERE pe.id = $1 AND pe.status = 'conflict'`,
      [evaluation_id]
    );

    if (evaluationResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Conflict assignment not found'
      });
    }

    // Check if organizer owns this hackathon
    if (evaluationResult.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only remove conflicts for your own hackathons'
      });
    }

    // Mark the conflict as resolved instead of deleting (to keep history)
    await query(
      `UPDATE project_evaluations 
       SET resolved_at = NOW() 
       WHERE id = $1`,
      [evaluation_id]
    );

    res.json({
      message: 'Conflict assignment resolved successfully. You can now reassign this project to another judge. The conflict history has been preserved.'
    });

  } catch (error) {
    console.error('Remove conflict assignment error:', error);
    res.status(500).json({
      message: 'Internal server error removing conflict assignment'
    });
  }
};

// Get judging criteria for a hackathon (Organizer only)
export const getHackathonCriteria = async (req, res) => {
  try {
    const { hackathon_id } = req.params;

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can view hackathon criteria'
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
        message: 'You can only view criteria for your own hackathons'
      });
    }

    const result = await query(
      `SELECT id, name, description, weight, max_score, created_at
       FROM judging_criteria
       WHERE hackathon_id = $1
       ORDER BY weight DESC, name`,
      [hackathon_id]
    );

    res.json({
      criteria: result.rows
    });

  } catch (error) {
    console.error('Get hackathon criteria error:', error);
    res.status(500).json({
      message: 'Internal server error fetching criteria'
    });
  }
};

// Create judging criterion (Organizer only)
export const createJudgingCriterion = async (req, res) => {
  try {
    const { hackathon_id, name, description, weight, max_score } = req.body;

    // Validation
    if (!hackathon_id || !name) {
      return res.status(400).json({
        message: 'Hackathon ID and name are required'
      });
    }

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can create judging criteria'
      });
    }

    // Validate hackathon_id is a number
    const hackathonIdInt = parseInt(hackathon_id);
    if (isNaN(hackathonIdInt)) {
      return res.status(400).json({
        message: 'Invalid hackathon ID'
      });
    }

    // Check if hackathon exists and user is the organizer
    const hackathonResult = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathonIdInt]
    );

    if (hackathonResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonResult.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only create criteria for your own hackathons'
      });
    }

    // Insert criterion - ensure proper types and validate
    let weightValue = 1.0;
    let maxScoreValue = 10;
    
    if (weight !== undefined && weight !== null && weight !== '') {
      weightValue = parseFloat(weight);
      if (isNaN(weightValue)) {
        return res.status(400).json({
          message: 'Weight must be a valid number'
        });
      }
    }
    
    if (max_score !== undefined && max_score !== null && max_score !== '') {
      maxScoreValue = parseInt(max_score);
      if (isNaN(maxScoreValue)) {
        return res.status(400).json({
          message: 'Max score must be a valid integer'
        });
      }
    }
    
    // Validate weight (NUMERIC(3,2) means max 9.99, min 0)
    if (weightValue < 0 || weightValue > 9.99) {
      return res.status(400).json({
        message: `Weight must be between 0 and 9.99 (you entered: ${weightValue})`
      });
    }
    
    // Validate max_score
    if (maxScoreValue < 1 || maxScoreValue > 100) {
      return res.status(400).json({
        message: `Max score must be between 1 and 100 (you entered: ${maxScoreValue})`
      });
    }
    
    // Validate name length (VARCHAR(100))
    if (name.length > 100) {
      return res.status(400).json({
        message: 'Criterion name must be 100 characters or less'
      });
    }
    
    console.log('📝 Creating criterion with values:', {
      hackathon_id: hackathonIdInt,
      name,
      description: description || null,
      weight: weightValue,
      max_score: maxScoreValue
    });

    // Insert criterion
    try {
      const result = await query(
        `INSERT INTO judging_criteria (hackathon_id, name, description, weight, max_score)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [hackathonIdInt, name, description || null, weightValue, maxScoreValue]
      );

      console.log('✅ Criterion created successfully:', result.rows[0]);
      
      res.status(201).json({
        message: 'Judging criterion created successfully',
        criterion: result.rows[0]
      });
    } catch (dbError) {
      console.error('❌ Database error inserting criterion:', dbError);
      console.error('❌ Error code:', dbError.code);
      console.error('❌ Error detail:', dbError.detail);
      console.error('❌ Error constraint:', dbError.constraint);
      
      // Check if table exists
      if (dbError.code === '42P01') {
        return res.status(500).json({
          message: 'Judging criteria table does not exist. Please run database migrations.',
          error: process.env.NODE_ENV === 'development' ? dbError.message : undefined
        });
      }
      
      // Re-throw to be caught by outer catch
      throw dbError;
    }

  } catch (error) {
    console.error('❌ Create judging criterion error:', error);
    console.error('❌ Error details:', error.message);
    console.error('❌ Error code:', error.code);
    console.error('❌ Error stack:', error.stack);
    res.status(500).json({
      message: 'Internal server error creating criterion',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

// Update judging criterion (Organizer only)
export const updateJudgingCriterion = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, weight, max_score } = req.body;

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can update judging criteria'
      });
    }

    // Check if criterion exists and belongs to organizer's hackathon
    const criterionResult = await query(
      `SELECT jc.*, h.organizer_id
       FROM judging_criteria jc
       JOIN hackathons h ON jc.hackathon_id = h.id
       WHERE jc.id = $1`,
      [id]
    );

    if (criterionResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Criterion not found'
      });
    }

    if (criterionResult.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only update criteria for your own hackathons'
      });
    }

    // Update criterion
    const result = await query(
      `UPDATE judging_criteria
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           weight = COALESCE($3, weight),
           max_score = COALESCE($4, max_score)
       WHERE id = $5
       RETURNING *`,
      [name || null, description || null, weight || null, max_score || null, id]
    );

    res.json({
      message: 'Judging criterion updated successfully',
      criterion: result.rows[0]
    });

  } catch (error) {
    console.error('Update judging criterion error:', error);
    res.status(500).json({
      message: 'Internal server error updating criterion'
    });
  }
};

// Delete judging criterion (Organizer only)
export const deleteJudgingCriterion = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can delete judging criteria'
      });
    }

    // Check if criterion exists and belongs to organizer's hackathon
    const criterionResult = await query(
      `SELECT jc.*, h.organizer_id
       FROM judging_criteria jc
       JOIN hackathons h ON jc.hackathon_id = h.id
       WHERE jc.id = $1`,
      [id]
    );

    if (criterionResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Criterion not found'
      });
    }

    if (criterionResult.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only delete criteria for your own hackathons'
      });
    }

    // Delete criterion
    await query('DELETE FROM judging_criteria WHERE id = $1', [id]);

    res.json({
      message: 'Judging criterion deleted successfully'
    });

  } catch (error) {
    console.error('Delete judging criterion error:', error);
    res.status(500).json({
      message: 'Internal server error deleting criterion'
    });
  }
};

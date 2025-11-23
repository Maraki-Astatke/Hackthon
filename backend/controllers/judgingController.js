import { query } from '../config/database.js';

// Assign judge to projects
export const assignJudgeToProjects = async (req, res) => {
  try {
    const { judge_id, project_ids, hackathon_id } = req.body;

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

    const assignments = [];
    const errors = [];

    // Assign judge to each project
    for (const project_id of project_ids) {
      try {
        // Check if project exists and belongs to hackathon
        const projectCheck = await query(
          'SELECT id FROM projects WHERE id = $1 AND hackathon_id = $2',
          [project_id, hackathon_id]
        );

        if (projectCheck.rows.length === 0) {
          errors.push(`Project ${project_id} not found in this hackathon`);
          continue;
        }

        // Check if assignment already exists
        const existingAssignment = await query(
          'SELECT id FROM hackathon_judges WHERE hackathon_id = $1 AND judge_id = $2',
          [hackathon_id, judge_id]
        );

        if (existingAssignment.rows.length === 0) {
          // Add judge to hackathon judges if not already assigned
          await query(
            'INSERT INTO hackathon_judges (hackathon_id, judge_id) VALUES ($1, $2)',
            [hackathon_id, judge_id]
          );
        }

        // Check if project is already assigned to this judge
        const existingProjectAssignment = await query(
          `SELECT pe.id FROM project_evaluations pe 
           WHERE pe.project_id = $1 AND pe.judge_id = $2`,
          [project_id, judge_id]
        );

        if (existingProjectAssignment.rows.length === 0) {
          // Create evaluation record
          const result = await query(
            `INSERT INTO project_evaluations (project_id, judge_id, status) 
             VALUES ($1, $2, 'assigned')
             RETURNING id`,
            [project_id, judge_id]
          );

          assignments.push({
            project_id,
            evaluation_id: result.rows[0].id,
            status: 'assigned'
          });
        } else {
          assignments.push({
            project_id,
            evaluation_id: existingProjectAssignment.rows[0].id,
            status: 'already_assigned'
          });
        }
      } catch (error) {
        errors.push(`Failed to assign project ${project_id}: ${error.message}`);
      }
    }

    res.json({
      message: 'Judge assignments completed',
      assignments,
      errors: errors.length > 0 ? errors : undefined
    });

  } catch (error) {
    console.error('Assign judge error:', error);
    res.status(500).json({
      message: 'Internal server error assigning judge'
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
        h.name as hackathon_name,
        json_agg(
          DISTINCT jsonb_build_object(
            'technology', pts.technology,
            'category', pts.category
          )
        ) as tech_stack,
        (SELECT COUNT(*) FROM scores s WHERE s.evaluation_id = pe.id) as scores_submitted
       FROM project_evaluations pe
       JOIN projects p ON pe.project_id = p.id
       JOIN teams t ON p.team_id = t.id
       JOIN hackathons h ON p.hackathon_id = h.id
       LEFT JOIN project_tech_stack pts ON p.id = pts.project_id
       WHERE pe.judge_id = $1
       GROUP BY pe.id, p.id, t.name, h.name
       ORDER BY pe.status, p.title`,
      [req.user.id]
    );

    res.json({
      assignments: result.rows
    });

  } catch (error) {
    console.error('Get assignments error:', error);
    res.status(500).json({
      message: 'Internal server error fetching assignments'
    });
  }
};

// Submit project evaluation
export const submitEvaluation = async (req, res) => {
  try {
    const { evaluation_id, scores, overall_feedback } = req.body;

    if (!evaluation_id || !scores || !Array.isArray(scores)) {
      return res.status(400).json({
        message: 'Evaluation ID and scores array are required'
      });
    }

    // Check if evaluation exists and belongs to judge
    const evaluationCheck = await query(
      `SELECT pe.*, p.hackathon_id, jc.id as criterion_id, jc.max_score
       FROM project_evaluations pe
       JOIN projects p ON pe.project_id = p.id
       JOIN judging_criteria jc ON p.hackathon_id = jc.hackathon_id
       WHERE pe.id = $1 AND pe.judge_id = $2`,
      [evaluation_id, req.user.id]
    );

    if (evaluationCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Evaluation not found or you are not assigned to this project'
      });
    }

    const evaluation = evaluationCheck.rows[0];

    // Validate scores against criteria
    const criteriaMap = {};
    evaluationCheck.rows.forEach(row => {
      criteriaMap[row.criterion_id] = row.max_score;
    });

    for (const score of scores) {
      if (!criteriaMap[score.criterion_id]) {
        return res.status(400).json({
          message: `Invalid criterion ID: ${score.criterion_id}`
        });
      }

      if (score.score < 0 || score.score > criteriaMap[score.criterion_id]) {
        return res.status(400).json({
          message: `Score for criterion ${score.criterion_id} must be between 0 and ${criteriaMap[score.criterion_id]}`
        });
      }
    }

    // Calculate overall score
    const totalWeight = evaluationCheck.rows.reduce((sum, row) => sum + parseFloat(row.weight), 0);
    let overallScore = 0;

    // Submit scores
    for (const score of scores) {
      await query(
        `INSERT INTO scores (evaluation_id, criterion_id, score, feedback)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (evaluation_id, criterion_id) 
         DO UPDATE SET score = $3, feedback = $4`,
        [evaluation_id, score.criterion_id, score.score, score.feedback]
      );

      // Calculate weighted score
      const criterion = evaluationCheck.rows.find(row => row.criterion_id === score.criterion_id);
      if (criterion) {
        const weightedScore = (score.score / criterion.max_score) * parseFloat(criterion.weight);
        overallScore += weightedScore;
      }
    }

    // Convert to percentage
    overallScore = (overallScore / totalWeight) * 100;

    // Update evaluation status
    await query(
      `UPDATE project_evaluations 
       SET overall_score = $1, overall_feedback = $2, status = 'completed', submitted_at = NOW()
       WHERE id = $3`,
      [overallScore, overall_feedback, evaluation_id]
    );

    res.json({
      message: 'Evaluation submitted successfully',
      overall_score: overallScore,
      evaluation_id: evaluation_id
    });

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

    const result = await query(
      `SELECT 
        pe.*,
        p.title as project_title,
        p.description as project_description,
        p.repo_link,
        p.demo_video_link,
        t.name as team_name,
        h.name as hackathon_name,
        json_agg(
          DISTINCT jsonb_build_object(
            'criterion_id', jc.id,
            'criterion_name', jc.name,
            'weight', jc.weight,
            'max_score', jc.max_score,
            'score', s.score,
            'feedback', s.feedback
          )
        ) as criteria_scores
       FROM project_evaluations pe
       JOIN projects p ON pe.project_id = p.id
       JOIN teams t ON p.team_id = t.id
       JOIN hackathons h ON p.hackathon_id = h.id
       JOIN judging_criteria jc ON h.id = jc.hackathon_id
       LEFT JOIN scores s ON pe.id = s.evaluation_id AND jc.id = s.criterion_id
       WHERE pe.id = $1 AND pe.judge_id = $2
       GROUP BY pe.id, p.id, t.name, h.name`,
      [id, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Evaluation not found'
      });
    }

    res.json({
      evaluation: result.rows[0]
    });

  } catch (error) {
    console.error('Get evaluation error:', error);
    res.status(500).json({
      message: 'Internal server error fetching evaluation'
    });
  }
};

// Declare conflict of interest
export const declareConflict = async (req, res) => {
  try {
    const { project_id, reason } = req.body;

    if (!project_id) {
      return res.status(400).json({
        message: 'Project ID is required'
      });
    }

    // Check if user is a judge
    if (req.user.role !== 'judge') {
      return res.status(403).json({
        message: 'Only judges can declare conflicts'
      });
    }

    // Check if project exists
    const projectCheck = await query(
      'SELECT id FROM projects WHERE id = $1',
      [project_id]
    );

    if (projectCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Project not found'
      });
    }

    // Check if conflict already declared
    const existingConflict = await query(
      'SELECT id FROM evaluation_conflicts WHERE judge_id = $1 AND project_id = $2',
      [req.user.id, project_id]
    );

    if (existingConflict.rows.length > 0) {
      return res.status(400).json({
        message: 'Conflict already declared for this project'
      });
    }

    // Declare conflict
    await query(
      'INSERT INTO evaluation_conflicts (judge_id, project_id, reason) VALUES ($1, $2, $3)',
      [req.user.id, project_id, reason]
    );

    // Remove any existing assignments
    await query(
      'DELETE FROM project_evaluations WHERE judge_id = $1 AND project_id = $2',
      [req.user.id, project_id]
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
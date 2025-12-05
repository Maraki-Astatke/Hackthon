import { query } from '../config/database.js';
import path from 'path';
import fs from 'fs';

// Upload mentor resource (PDF or video)
export const uploadResource = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { title, description, hackathon_id, team_ids } = req.body;
    const file = req.file;

    if (!file) {
      return res.status(400).json({
        message: 'No file uploaded'
      });
    }

    if (!title) {
      return res.status(400).json({
        message: 'Title is required'
      });
    }

    // Validate file type
    const fileType = file.mimetype.startsWith('application/pdf') ? 'pdf' : 
                     file.mimetype.startsWith('video/') ? 'video' : null;
    
    if (!fileType) {
      // Delete uploaded file if invalid
      fs.unlinkSync(file.path);
      return res.status(400).json({
        message: 'Only PDF and video files are allowed'
      });
    }

    // Validate hackathon assignment if hackathon_id provided
    if (hackathon_id) {
      const hackathonCheck = await query(
        'SELECT id FROM hackathon_mentors WHERE hackathon_id = $1 AND mentor_id = $2',
        [hackathon_id, mentorId]
      );

      if (hackathonCheck.rows.length === 0) {
        fs.unlinkSync(file.path);
        return res.status(403).json({
          message: 'You are not assigned to this hackathon'
        });
      }
    }

    // Parse team_ids (should be array)
    let teamIdsArray = [];
    if (team_ids) {
      if (typeof team_ids === 'string') {
        try {
          teamIdsArray = JSON.parse(team_ids);
        } catch {
          teamIdsArray = [team_ids];
        }
      } else if (Array.isArray(team_ids)) {
        teamIdsArray = team_ids;
      }
    }

    // Validate teams if provided
    if (teamIdsArray.length > 0 && hackathon_id) {
      for (const teamId of teamIdsArray) {
        const teamCheck = await query(
          'SELECT id FROM teams WHERE id = $1 AND hackathon_id = $2',
          [teamId, hackathon_id]
        );

        if (teamCheck.rows.length === 0) {
          fs.unlinkSync(file.path);
          return res.status(404).json({
            message: `Team ${teamId} not found or does not belong to this hackathon`
          });
        }
      }
    }

    // Save resource to database
    const relativePath = `/uploads/mentor_resources/${file.filename}`;
    const result = await query(
      `INSERT INTO mentor_resources 
       (mentor_id, hackathon_id, title, description, file_path, file_name, file_type, file_size, mime_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        mentorId,
        hackathon_id || null,
        title,
        description || null,
        relativePath,
        file.originalname,
        fileType,
        file.size,
        file.mimetype
      ]
    );

    const resourceId = result.rows[0].id;

    // Create recipient entries
    if (hackathon_id) {
      if (teamIdsArray.length > 0) {
        // Share with specific teams
        for (const teamId of teamIdsArray) {
          await query(
            `INSERT INTO mentor_resource_recipients (resource_id, team_id, hackathon_id)
             VALUES ($1, $2, $3)
             ON CONFLICT (resource_id, team_id) DO NOTHING`,
            [resourceId, teamId, hackathon_id]
          );
        }
      } else {
        // If no teams specified, share with ALL teams in the hackathon
        const allTeamsResult = await query(
          'SELECT id FROM teams WHERE hackathon_id = $1',
          [hackathon_id]
        );

        for (const teamRow of allTeamsResult.rows) {
          await query(
            `INSERT INTO mentor_resource_recipients (resource_id, team_id, hackathon_id)
             VALUES ($1, $2, $3)
             ON CONFLICT (resource_id, team_id) DO NOTHING`,
            [resourceId, teamRow.id, hackathon_id]
          );
        }
      }
    }

    res.status(201).json({
      message: 'Resource uploaded successfully',
      resource: {
        id: result.rows[0].id,
        title: result.rows[0].title,
        description: result.rows[0].description,
        fileType: result.rows[0].file_type,
        fileName: result.rows[0].file_name,
        filePath: result.rows[0].file_path,
        createdAt: result.rows[0].created_at
      }
    });
  } catch (error) {
    console.error('Upload resource error:', error);
    // Clean up file if database insert failed
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    res.status(500).json({
      message: 'Internal server error uploading resource'
    });
  }
};

// Get resources uploaded by mentor
export const getMyResources = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { hackathon_id } = req.query;

    let whereClause = 'WHERE mr.mentor_id = $1';
    const queryParams = [mentorId];

    if (hackathon_id) {
      whereClause += ' AND mr.hackathon_id = $2';
      queryParams.push(hackathon_id);
    }

    const result = await query(
      `SELECT 
        mr.id,
        mr.title,
        mr.description,
        mr.file_path,
        mr.file_name,
        mr.file_type,
        mr.file_size,
        mr.mime_type,
        mr.created_at,
        mr.hackathon_id,
        h.name as hackathon_name,
        COUNT(DISTINCT mrr.team_id) as recipient_count
       FROM mentor_resources mr
       LEFT JOIN hackathons h ON mr.hackathon_id = h.id
       LEFT JOIN mentor_resource_recipients mrr ON mr.id = mrr.resource_id
       ${whereClause}
       GROUP BY mr.id, mr.title, mr.description, mr.file_path, mr.file_name, mr.file_type, mr.file_size, mr.mime_type, mr.created_at, mr.hackathon_id, h.name
       ORDER BY mr.created_at DESC`,
      queryParams
    );

    const resources = result.rows.map(row => ({
      id: row.id,
      title: row.title,
      description: row.description,
      filePath: row.file_path,
      fileName: row.file_name,
      fileType: row.file_type,
      fileSize: row.file_size,
      mimeType: row.mime_type,
      createdAt: row.created_at,
      hackathon: row.hackathon_id ? {
        id: row.hackathon_id,
        name: row.hackathon_name
      } : null,
      recipientCount: parseInt(row.recipient_count || 0)
    }));

    res.json({ resources });
  } catch (error) {
    console.error('Get my resources error:', error);
    res.status(500).json({
      message: 'Internal server error fetching resources'
    });
  }
};

// Get resources for a team (participants view)
export const getTeamResources = async (req, res) => {
  try {
    const userId = req.user.id;
    const teamId = req.params.id; // Route uses :id, not :team_id

    console.log('Getting resources for team:', teamId, 'User:', userId);

    // Get team and hackathon info
    const teamCheck = await query(
      `SELECT t.id, t.hackathon_id 
       FROM teams t
       WHERE t.id = $1`,
      [teamId]
    );

    if (teamCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Team not found'
      });
    }

    const hackathonId = teamCheck.rows[0].hackathon_id;
    console.log('Team hackathon_id:', hackathonId);

    // Verify user is either:
    // 1. A member of this team, OR
    // 2. Registered for the hackathon that this team belongs to
    // Convert to numbers to ensure type matching
    const teamMemberCheck = await query(
      `SELECT id FROM team_members WHERE team_id = $1 AND user_id = $2`,
      [Number(teamId), Number(userId)]
    );

    console.log('Team member check - teamId:', teamId, 'userId:', userId, 'result:', teamMemberCheck.rows.length > 0);

    const hackathonRegistrationCheck = await query(
      `SELECT id FROM registrations WHERE user_id = $1 AND hackathon_id = $2`,
      [Number(userId), Number(hackathonId)]
    );

    console.log('Hackathon registration check - userId:', userId, 'hackathonId:', hackathonId, 'result:', hackathonRegistrationCheck.rows.length > 0);

    if (teamMemberCheck.rows.length === 0 && hackathonRegistrationCheck.rows.length === 0) {
      console.log('Access denied - not a team member and not registered for hackathon');
      return res.status(403).json({
        message: 'You must be a team member or registered for this hackathon to view resources'
      });
    }

    // Get resources shared with this team
    const result = await query(
      `SELECT 
        mr.id,
        mr.title,
        mr.description,
        mr.file_path,
        mr.file_name,
        mr.file_type,
        mr.file_size,
        mr.mime_type,
        mr.created_at,
        u.username as mentor_name,
        u.id as mentor_id,
        h.name as hackathon_name
       FROM mentor_resource_recipients mrr
       JOIN mentor_resources mr ON mrr.resource_id = mr.id
       JOIN users u ON mr.mentor_id = u.id
       LEFT JOIN hackathons h ON mr.hackathon_id = h.id
       WHERE mrr.team_id = $1 AND mrr.hackathon_id = $2
       ORDER BY mr.created_at DESC`,
      [Number(teamId), Number(hackathonId)]
    );

    console.log('Found resources:', result.rows.length);

    const resources = result.rows.map(row => ({
      id: row.id,
      title: row.title,
      description: row.description,
      filePath: row.file_path,
      fileName: row.file_name,
      fileType: row.file_type,
      fileSize: row.file_size,
      mimeType: row.mime_type,
      createdAt: row.created_at,
      mentor: {
        id: row.mentor_id,
        name: row.mentor_name
      },
      hackathon: row.hackathon_name ? {
        name: row.hackathon_name
      } : null
    }));

    res.json({ resources });
  } catch (error) {
    console.error('Get team resources error:', error);
    res.status(500).json({
      message: 'Internal server error fetching team resources'
    });
  }
};

// Get resource recipients (teams that received the resource)
export const getResourceRecipients = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { id } = req.params;

    // Verify resource belongs to mentor
    const resourceCheck = await query(
      'SELECT id FROM mentor_resources WHERE id = $1 AND mentor_id = $2',
      [id, mentorId]
    );

    if (resourceCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Resource not found or you do not have permission to view it'
      });
    }

    const result = await query(
      `SELECT 
        mrr.id,
        mrr.team_id,
        mrr.hackathon_id,
        t.name as team_name,
        h.name as hackathon_name
       FROM mentor_resource_recipients mrr
       JOIN teams t ON mrr.team_id = t.id
       JOIN hackathons h ON mrr.hackathon_id = h.id
       WHERE mrr.resource_id = $1
       ORDER BY t.name ASC`,
      [id]
    );

    const recipients = result.rows.map(row => ({
      id: row.id,
      team: {
        id: row.team_id,
        name: row.team_name
      },
      hackathon: {
        id: row.hackathon_id,
        name: row.hackathon_name
      }
    }));

    res.json({ recipients });
  } catch (error) {
    console.error('Get resource recipients error:', error);
    res.status(500).json({
      message: 'Internal server error fetching resource recipients'
    });
  }
};

// Delete resource
export const deleteResource = async (req, res) => {
  try {
    const mentorId = req.user.id;
    const { id } = req.params;

    // Get resource info
    const resourceCheck = await query(
      'SELECT id, file_path FROM mentor_resources WHERE id = $1 AND mentor_id = $2',
      [id, mentorId]
    );

    if (resourceCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Resource not found or you do not have permission to delete it'
      });
    }

    const filePath = resourceCheck.rows[0].file_path;

    // Delete file from filesystem
    const fullPath = path.join(process.cwd(), filePath);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }

    // Delete from database (cascade will delete recipients)
    await query('DELETE FROM mentor_resources WHERE id = $1', [id]);

    res.json({
      message: 'Resource deleted successfully'
    });
  } catch (error) {
    console.error('Delete resource error:', error);
    res.status(500).json({
      message: 'Internal server error deleting resource'
    });
  }
};


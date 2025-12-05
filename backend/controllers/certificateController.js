import { query } from '../config/database.js';
import crypto from 'crypto';

// Get all certificates for the current user (participants)
export const getMyCertificates = async (req, res) => {
  try {
    const userId = req.user.id;

    const result = await query(
      `SELECT 
        c.*,
        h.name as hackathon_name,
        h.start_date,
        h.end_date
       FROM certificates c
       JOIN hackathons h ON c.hackathon_id = h.id
       WHERE c.user_id = $1
       ORDER BY c.issued_at DESC`,
      [userId]
    );

    res.json({
      certificates: result.rows
    });

  } catch (error) {
    console.error('Get my certificates error:', error);
    res.status(500).json({
      message: 'Internal server error fetching certificates'
    });
  }
};

// Get a specific certificate by ID
export const getCertificateById = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const result = await query(
      `SELECT 
        c.*,
        h.name as hackathon_name,
        h.start_date,
        h.end_date,
        u.username as participant_username,
        u.email as participant_email
       FROM certificates c
       JOIN hackathons h ON c.hackathon_id = h.id
       JOIN users u ON c.user_id = u.id
       WHERE c.id = $1 AND c.user_id = $2`,
      [id, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Certificate not found'
      });
    }

    res.json({
      certificate: result.rows[0]
    });

  } catch (error) {
    console.error('Get certificate by ID error:', error);
    res.status(500).json({
      message: 'Internal server error fetching certificate'
    });
  }
};

// Get all certificates for a specific hackathon (organizers)
export const getHackathonCertificates = async (req, res) => {
  try {
    const { hackathonId } = req.params;
    const userId = req.user.id;

    // Verify user is the organizer of this hackathon
    const hackathonCheck = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathonId]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonCheck.rows[0].organizer_id !== userId && req.user.role !== 'admin') {
      return res.status(403).json({
        message: 'You can only view certificates for your own hackathons'
      });
    }

    const result = await query(
      `SELECT 
        c.*,
        h.name as hackathon_name,
        u.username as participant_username,
        u.email as participant_email
       FROM certificates c
       JOIN hackathons h ON c.hackathon_id = h.id
       JOIN users u ON c.user_id = u.id
       WHERE c.hackathon_id = $1
       ORDER BY c.issued_at DESC`,
      [hackathonId]
    );

    res.json({
      certificates: result.rows,
      hackathon_id: parseInt(hackathonId)
    });

  } catch (error) {
    console.error('Get hackathon certificates error:', error);
    res.status(500).json({
      message: 'Internal server error fetching certificates'
    });
  }
};

// Generate/Issue a new certificate (organizers)
export const generateCertificate = async (req, res) => {
  try {
    const {
      user_id,
      hackathon_id,
      certificate_type,
      achievement_level
    } = req.body;

    const userId = req.user.id;

    // Validation
    if (!user_id || !hackathon_id || !certificate_type) {
      return res.status(400).json({
        message: 'user_id, hackathon_id, and certificate_type are required'
      });
    }

    // Verify user is the organizer of this hackathon
    const hackathonCheck = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonCheck.rows[0].organizer_id !== userId && req.user.role !== 'admin') {
      return res.status(403).json({
        message: 'You can only generate certificates for your own hackathons'
      });
    }

    // Check if certificate already exists for this user and hackathon
    const existingCheck = await query(
      `SELECT id FROM certificates 
       WHERE user_id = $1 AND hackathon_id = $2 AND certificate_type = $3`,
      [user_id, hackathon_id, certificate_type]
    );

    if (existingCheck.rows.length > 0) {
      return res.status(400).json({
        message: 'Certificate of this type already exists for this user and hackathon'
      });
    }

    // Generate unique certificate number
    const certificateNumber = `CERT-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    // For now, certificate_url will be null (can be generated later with PDF generation)
    // In production, you would generate a PDF here and store the URL
    const certificateUrl = null; // TODO: Generate PDF and store URL

    // Insert certificate
    const result = await query(
      `INSERT INTO certificates (
        user_id, hackathon_id, certificate_type, achievement_level,
        certificate_url, certificate_number, issued_by, issued_at, is_verified
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), true)
      RETURNING *`,
      [
        user_id,
        hackathon_id,
        certificate_type,
        achievement_level || null,
        certificateUrl,
        certificateNumber,
        userId
      ]
    );

    res.status(201).json({
      message: 'Certificate generated successfully',
      certificate: result.rows[0]
    });

  } catch (error) {
    console.error('Generate certificate error:', error);
    res.status(500).json({
      message: 'Internal server error generating certificate'
    });
  }
};

// Verify a certificate by certificate number (public endpoint)
export const verifyCertificate = async (req, res) => {
  try {
    const { certificateNumber } = req.params;

    if (!certificateNumber) {
      return res.status(400).json({
        message: 'Certificate number is required'
      });
    }

    const result = await query(
      `SELECT 
        c.*,
        h.name as hackathon_name,
        h.start_date,
        h.end_date,
        u.username as participant_username,
        u.email as participant_email
       FROM certificates c
       JOIN hackathons h ON c.hackathon_id = h.id
       JOIN users u ON c.user_id = u.id
       WHERE c.certificate_number = $1`,
      [certificateNumber]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        valid: false,
        message: 'Certificate not found'
      });
    }

    const certificate = result.rows[0];

    res.json({
      valid: certificate.is_verified === true,
      certificate: {
        id: certificate.id,
        certificate_number: certificate.certificate_number,
        certificate_type: certificate.certificate_type,
        achievement_level: certificate.achievement_level,
        issued_at: certificate.issued_at,
        hackathon_name: certificate.hackathon_name,
        participant_username: certificate.participant_username
      }
    });

  } catch (error) {
    console.error('Verify certificate error:', error);
    res.status(500).json({
      message: 'Internal server error verifying certificate'
    });
  }
};

// Bulk generate certificates for a hackathon (organizers)
export const bulkGenerateCertificates = async (req, res) => {
  try {
    const { hackathon_id, certificate_type, user_ids } = req.body;
    const userId = req.user.id;

    // Validation
    if (!hackathon_id || !certificate_type || !user_ids || !Array.isArray(user_ids)) {
      return res.status(400).json({
        message: 'hackathon_id, certificate_type, and user_ids array are required'
      });
    }

    // Verify user is the organizer
    const hackathonCheck = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonCheck.rows[0].organizer_id !== userId && req.user.role !== 'admin') {
      return res.status(403).json({
        message: 'You can only generate certificates for your own hackathons'
      });
    }

    const generated = [];
    const errors = [];

    for (const user_id of user_ids) {
      try {
        // Check if certificate already exists
        const existingCheck = await query(
          `SELECT id FROM certificates 
           WHERE user_id = $1 AND hackathon_id = $2 AND certificate_type = $3`,
          [user_id, hackathon_id, certificate_type]
        );

        if (existingCheck.rows.length > 0) {
          errors.push({
            user_id,
            message: 'Certificate already exists'
          });
          continue;
        }

        // Generate certificate number
        const certificateNumber = `CERT-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        // Insert certificate
        const result = await query(
          `INSERT INTO certificates (
            user_id, hackathon_id, certificate_type, achievement_level,
            certificate_url, certificate_number, issued_by, issued_at, is_verified
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), true)
          RETURNING *`,
          [
            user_id,
            hackathon_id,
            certificate_type,
            null, // achievement_level can be set per user if needed
            null, // certificate_url - TODO: Generate PDF
            certificateNumber,
            userId
          ]
        );

        generated.push(result.rows[0]);
      } catch (error) {
        errors.push({
          user_id,
          message: error.message
        });
      }
    }

    res.status(201).json({
      message: `Generated ${generated.length} certificates`,
      generated: generated.length,
      certificates: generated,
      errors: errors.length > 0 ? errors : undefined
    });

  } catch (error) {
    console.error('Bulk generate certificates error:', error);
    res.status(500).json({
      message: 'Internal server error generating certificates'
    });
  }
};

// Auto-generate certificates for all participants with submitted projects
export const autoGenerateCertificates = async (req, res) => {
  try {
    const { hackathon_id, include_winners } = req.body;
    const userId = req.user.id;

    if (!hackathon_id) {
      return res.status(400).json({
        message: 'hackathon_id is required'
      });
    }

    // Verify user is the organizer
    const hackathonCheck = await query(
      'SELECT organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonCheck.rows[0].organizer_id !== userId && req.user.role !== 'admin') {
      return res.status(403).json({
        message: 'You can only generate certificates for your own hackathons'
      });
    }

    // Get all participants with submitted projects
    const participantsWithProjects = await query(
      `SELECT DISTINCT tm.user_id, u.username, u.email
       FROM projects p
       JOIN teams t ON p.team_id = t.id
       JOIN team_members tm ON t.id = tm.team_id
       JOIN users u ON tm.user_id = u.id
       WHERE p.hackathon_id = $1 
       AND p.withdrawn = false
       AND u.role = 'participant'`,
      [hackathon_id]
    );

    if (participantsWithProjects.rows.length === 0) {
      return res.status(400).json({
        message: 'No participants with submitted projects found for this hackathon'
      });
    }

    const generated = [];
    const errors = [];
    const userIds = participantsWithProjects.rows.map(p => p.user_id);

    // Generate participation certificates for all participants
    for (const participant of participantsWithProjects.rows) {
      try {
        // Check if participation certificate already exists
        const existingCheck = await query(
          `SELECT id FROM certificates 
           WHERE user_id = $1 AND hackathon_id = $2 AND certificate_type = 'participation'`,
          [participant.user_id, hackathon_id]
        );

        if (existingCheck.rows.length > 0) {
          continue; // Skip if already exists
        }

        // Generate certificate number
        const certificateNumber = `CERT-${hackathon_id}-${participant.user_id}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

        // Insert participation certificate
        const result = await query(
          `INSERT INTO certificates (
            user_id, hackathon_id, certificate_type, achievement_level,
            certificate_url, certificate_number, issued_by, issued_at, is_verified
          ) VALUES ($1, $2, 'participation', $3, $4, $5, $6, NOW(), true)
          RETURNING *`,
          [
            participant.user_id,
            hackathon_id,
            'Participant',
            null, // certificate_url - TODO: Generate PDF
            certificateNumber,
            userId
          ]
        );

        generated.push({
          ...result.rows[0],
          username: participant.username
        });
      } catch (error) {
        errors.push({
          user_id: participant.user_id,
          username: participant.username,
          message: error.message
        });
      }
    }

    // Generate winner certificates if requested
    let winnerCertificates = [];
    if (include_winners) {
      // Get top 3 projects based on average score
      const topProjects = await query(
        `SELECT 
          p.id as project_id,
          p.team_id,
          AVG(pe.overall_score) as average_score,
          ROW_NUMBER() OVER (ORDER BY AVG(pe.overall_score) DESC) as rank
         FROM projects p
         LEFT JOIN project_evaluations pe ON p.id = pe.project_id AND pe.status = 'completed'
         WHERE p.hackathon_id = $1 AND p.withdrawn = false
         GROUP BY p.id, p.team_id
         HAVING COUNT(pe.id) > 0
         ORDER BY average_score DESC
         LIMIT 3`,
        [hackathon_id]
      );

      const achievementLevels = {
        1: '1st Place',
        2: '2nd Place',
        3: '3rd Place'
      };

      for (const topProject of topProjects.rows) {
        // Get all team members for this project
        const teamMembers = await query(
          `SELECT tm.user_id, u.username
           FROM team_members tm
           JOIN users u ON tm.user_id = u.id
           WHERE tm.team_id = $1`,
          [topProject.team_id]
        );

        for (const member of teamMembers.rows) {
          try {
            // Check if winner certificate already exists
            const existingCheck = await query(
              `SELECT id FROM certificates 
               WHERE user_id = $1 AND hackathon_id = $2 AND certificate_type = 'winner'`,
              [member.user_id, hackathon_id]
            );

            if (existingCheck.rows.length > 0) {
              continue; // Skip if already exists
            }

            // Generate certificate number
            const certificateNumber = `CERT-${hackathon_id}-${member.user_id}-WIN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

            // Insert winner certificate
            const result = await query(
              `INSERT INTO certificates (
                user_id, hackathon_id, certificate_type, achievement_level,
                certificate_url, certificate_number, issued_by, issued_at, is_verified
              ) VALUES ($1, $2, 'winner', $3, $4, $5, $6, NOW(), true)
              RETURNING *`,
              [
                member.user_id,
                hackathon_id,
                achievementLevels[topProject.rank],
                null, // certificate_url - TODO: Generate PDF
                certificateNumber,
                userId
              ]
            );

            winnerCertificates.push({
              ...result.rows[0],
              username: member.username
            });
          } catch (error) {
            errors.push({
              user_id: member.user_id,
              username: member.username,
              message: error.message
            });
          }
        }
      }
    }

    res.status(201).json({
      message: `Generated ${generated.length} participation certificates${winnerCertificates.length > 0 ? ` and ${winnerCertificates.length} winner certificates` : ''}`,
      participation_certificates: generated.length,
      winner_certificates: winnerCertificates.length,
      certificates: [...generated, ...winnerCertificates],
      errors: errors.length > 0 ? errors : undefined
    });

  } catch (error) {
    console.error('Auto generate certificates error:', error);
    res.status(500).json({
      message: 'Internal server error generating certificates'
    });
  }
};


import { query } from '../config/database.js';

// CREATE - Create new hackathon (Organizers only)
export const createHackathon = async (req, res) => {
  try {
    const {
      name,
      description,
      theme,
      start_date,
      end_date,
      registration_deadline,
      location_type,
      location,
      rules
    } = req.body;

    // Validation
    if (!name || !description || !start_date || !end_date || !registration_deadline) {
      return res.status(400).json({
        message: 'Name, description, start_date, end_date, and registration_deadline are required'
      });
    }

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can create hackathons'
      });
    }

    // datetime-local sends "YYYY-MM-DDTHH:mm" (local time, no timezone)
    // PostgreSQL TIMESTAMP columns store these as-is in the server's timezone
    // For consistency, we'll use them as-is and let PostgreSQL handle the storage
    // The comparison in registration will use PostgreSQL's NOW() to avoid timezone issues

    // Create hackathon
    const result = await query(
      `INSERT INTO hackathons (
        organizer_id, name, description, theme, start_date, end_date, 
        registration_deadline, location_type, location, rules, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'draft')
      RETURNING *`,
      [
        req.user.id, name, description, theme, start_date, end_date,
        registration_deadline, location_type, location, rules
      ]
    );

    const hackathon = result.rows[0];

    res.status(201).json({
      message: 'Hackathon created successfully',
      hackathon
    });

  } catch (error) {
    console.error('Create hackathon error:', error);
    res.status(500).json({
      message: 'Internal server error creating hackathon'
    });
  }
};

// READ - Get all hackathons (with filtering)
export const getHackathons = async (req, res) => {
  try {
    const { status, page = 1, limit = 10 } = req.query;
    const offset = (page - 1) * limit;

    let whereClause = '';
    let queryParams = [];
    
    if (status) {
      whereClause = 'WHERE status = $1';
      queryParams.push(status);
    }

    // Get hackathons with organizer info
    const result = await query(
      `SELECT h.*, u.username as organizer_username, u.email as organizer_email
       FROM hackathons h
       JOIN users u ON h.organizer_id = u.id
       ${whereClause}
       ORDER BY h.created_at DESC
       LIMIT $${queryParams.length + 1} OFFSET $${queryParams.length + 2}`,
      [...queryParams, limit, offset]
    );

    // Get approved sponsors for each hackathon
    const hackathonIds = result.rows.map(h => h.id);
    let sponsorsMap = {};
    
    if (hackathonIds.length > 0) {
      const sponsorsResult = await query(
        `SELECT 
          hs.hackathon_id,
          hs.sponsor_id,
          sp.company_name,
          sp.logo_url,
          st.name as tier_name,
          st.min_amount as tier_min_amount
        FROM hackathon_sponsors hs
        JOIN sponsor_company_profiles sp ON hs.sponsor_id = sp.sponsor_id
        LEFT JOIN sponsorship_tiers st ON hs.tier_id = st.id
        WHERE hs.hackathon_id = ANY($1::int[])
        AND hs.status IN ('approved', 'active')
        ORDER BY st.min_amount DESC NULLS LAST, hs.sponsored_at ASC`,
        [hackathonIds]
      );

      // Group sponsors by hackathon_id
      sponsorsResult.rows.forEach(sponsor => {
        if (!sponsorsMap[sponsor.hackathon_id]) {
          sponsorsMap[sponsor.hackathon_id] = [];
        }
        sponsorsMap[sponsor.hackathon_id].push({
          sponsor_id: sponsor.sponsor_id,
          company_name: sponsor.company_name,
          logo_url: sponsor.logo_url,
          tier_name: sponsor.tier_name,
          tier_min_amount: sponsor.tier_min_amount
        });
      });
    }

    // Attach sponsors to each hackathon
    const hackathonsWithSponsors = result.rows.map(hackathon => ({
      ...hackathon,
      sponsors: sponsorsMap[hackathon.id] || []
    }));

    // Get total count for pagination
    const countResult = await query(
      `SELECT COUNT(*) FROM hackathons ${whereClause}`,
      queryParams
    );

    const total = parseInt(countResult.rows[0].count);
    const totalPages = Math.ceil(total / limit);

    res.json({
      hackathons: hackathonsWithSponsors,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages
      }
    });

  } catch (error) {
    console.error('Get hackathons error:', error);
    res.status(500).json({
      message: 'Internal server error fetching hackathons'
    });
  }
};

// READ - Get single hackathon by ID
export const getHackathonById = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await query(
      `SELECT h.*, u.username as organizer_username, u.email as organizer_email
       FROM hackathons h
       JOIN users u ON h.organizer_id = u.id
       WHERE h.id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    // Get approved sponsors for this hackathon
    const sponsorsResult = await query(
      `SELECT 
        hs.sponsor_id,
        sp.company_name,
        sp.logo_url,
        st.name as tier_name,
        st.min_amount as tier_min_amount
      FROM hackathon_sponsors hs
      JOIN sponsor_company_profiles sp ON hs.sponsor_id = sp.sponsor_id
      LEFT JOIN sponsorship_tiers st ON hs.tier_id = st.id
      WHERE hs.hackathon_id = $1
      AND hs.status IN ('approved', 'active')
      ORDER BY st.min_amount DESC NULLS LAST, hs.sponsored_at ASC`,
      [id]
    );

    const hackathon = {
      ...result.rows[0],
      sponsors: sponsorsResult.rows.map(sponsor => ({
        sponsor_id: sponsor.sponsor_id,
        company_name: sponsor.company_name,
        logo_url: sponsor.logo_url,
        tier_name: sponsor.tier_name,
        tier_min_amount: sponsor.tier_min_amount
      }))
    };

    res.json({
      hackathon
    });

  } catch (error) {
    console.error('Get hackathon error:', error);
    res.status(500).json({
      message: 'Internal server error fetching hackathon'
    });
  }
};

// UPDATE - Update hackathon (Organizer only)
export const updateHackathon = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    // Check if hackathon exists and user is the organizer
    const hackathonResult = await query(
      'SELECT * FROM hackathons WHERE id = $1',
      [id]
    );

    if (hackathonResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    const hackathon = hackathonResult.rows[0];

    if (hackathon.organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only update your own hackathons'
      });
    }

    // Build dynamic update query
    const allowedFields = [
      'name', 'description', 'theme', 'start_date', 'end_date',
      'registration_deadline', 'location_type', 'location', 'rules', 'status'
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
      `UPDATE hackathons 
       SET ${setClause.join(', ')}, updated_at = NOW()
       WHERE id = $${paramCount}
       RETURNING *`,
      values
    );

    res.json({
      message: 'Hackathon updated successfully',
      hackathon: updateResult.rows[0]
    });

  } catch (error) {
    console.error('Update hackathon error:', error);
    res.status(500).json({
      message: 'Internal server error updating hackathon'
    });
  }
};

// DELETE - Delete hackathon (Organizer only)
export const deleteHackathon = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if hackathon exists and user is the organizer
    const hackathonResult = await query(
      'SELECT * FROM hackathons WHERE id = $1',
      [id]
    );

    if (hackathonResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    const hackathon = hackathonResult.rows[0];

    if (hackathon.organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only delete your own hackathons'
      });
    }

    await query('DELETE FROM hackathons WHERE id = $1', [id]);

    res.json({
      message: 'Hackathon deleted successfully'
    });

  } catch (error) {
    console.error('Delete hackathon error:', error);
    res.status(500).json({
      message: 'Internal server error deleting hackathon'
    });
  }
};

// Get my hackathons (Organizer's own hackathons)
export const getMyHackathons = async (req, res) => {
  try {
    const result = await query(
      `SELECT * FROM hackathons 
       WHERE organizer_id = $1 
       ORDER BY created_at DESC`,
      [req.user.id]
    );

    // Get approved sponsors for each hackathon
    const hackathonIds = result.rows.map(h => h.id);
    let sponsorsMap = {};
    
    if (hackathonIds.length > 0) {
      const sponsorsResult = await query(
        `SELECT 
          hs.hackathon_id,
          hs.sponsor_id,
          sp.company_name,
          sp.logo_url,
          st.name as tier_name,
          st.min_amount as tier_min_amount
        FROM hackathon_sponsors hs
        JOIN sponsor_company_profiles sp ON hs.sponsor_id = sp.sponsor_id
        LEFT JOIN sponsorship_tiers st ON hs.tier_id = st.id
        WHERE hs.hackathon_id = ANY($1::int[])
        AND hs.status IN ('approved', 'active')
        ORDER BY st.min_amount DESC NULLS LAST, hs.sponsored_at ASC`,
        [hackathonIds]
      );

      // Group sponsors by hackathon_id
      sponsorsResult.rows.forEach(sponsor => {
        if (!sponsorsMap[sponsor.hackathon_id]) {
          sponsorsMap[sponsor.hackathon_id] = [];
        }
        sponsorsMap[sponsor.hackathon_id].push({
          sponsor_id: sponsor.sponsor_id,
          company_name: sponsor.company_name,
          logo_url: sponsor.logo_url,
          tier_name: sponsor.tier_name,
          tier_min_amount: sponsor.tier_min_amount
        });
      });
    }

    // Attach sponsors to each hackathon
    const hackathonsWithSponsors = result.rows.map(hackathon => ({
      ...hackathon,
      sponsors: sponsorsMap[hackathon.id] || []
    }));

    res.json({
      hackathons: hackathonsWithSponsors
    });

  } catch (error) {
    console.error('Get my hackathons error:', error);
    res.status(500).json({
      message: 'Internal server error fetching your hackathons'
    });
  }
};

// Register for hackathon (UPDATED WITH DEBUG LOGGING)
export const registerForHackathon = async (req, res) => {
  try {
    const { hackathon_id } = req.body;
    const user_id = req.user.id;

    console.log('🎯 Registration attempt - User:', user_id, 'Hackathon:', hackathon_id);

    if (!hackathon_id) {
      console.log('❌ Missing hackathon_id');
      return res.status(400).json({
        message: 'Hackathon ID is required'
      });
    }

    // Check if hackathon exists
    const hackathonResult = await query(
      'SELECT * FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonResult.rows.length === 0) {
      console.log('❌ Hackathon not found:', hackathon_id);
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    const hackathon = hackathonResult.rows[0];
    console.log('📋 Hackathon found:', hackathon.name, 'Status:', hackathon.status);

    // Check if hackathon is published
    if (hackathon.status !== 'published') {
      console.log('❌ Hackathon not published:', hackathon.status);
      return res.status(400).json({
        message: 'Hackathon is not open for registration'
      });
    }

    // Check if registration deadline exists and has passed
    // Use PostgreSQL's NOW() for comparison to avoid timezone issues
    if (hackathon.registration_deadline) {
      // Compare directly in the database to avoid timezone conversion issues
      const deadlineCheck = await query(
        'SELECT NOW() as current_time, $1::timestamp as deadline, (NOW() > $1::timestamp) as has_passed',
        [hackathon.registration_deadline]
      );
      
      const { current_time, deadline, has_passed } = deadlineCheck.rows[0];
      
      console.log('📅 Database current time:', current_time);
      console.log('📅 Registration deadline:', deadline);
      console.log('📅 Has passed:', has_passed);
      
      if (has_passed) {
        console.log('❌ Registration deadline has passed');
        return res.status(400).json({
          message: 'Registration deadline has passed'
        });
      }
    }

    // Check if already registered
    const existingRegistration = await query(
      'SELECT id FROM registrations WHERE user_id = $1 AND hackathon_id = $2',
      [user_id, hackathon_id]
    );

    if (existingRegistration.rows.length > 0) {
      console.log('❌ Already registered');
      return res.status(400).json({
        message: 'You are already registered for this hackathon'
      });
    }

    // Register user
    console.log('✅ Proceeding with registration...');
    const result = await query(
      `INSERT INTO registrations (user_id, hackathon_id, status) 
       VALUES ($1, $2, 'registered')
       RETURNING *`,
      [user_id, hackathon_id]
    );

    console.log('✅ Registration successful');

    res.status(201).json({
      message: 'Successfully registered for the hackathon',
      registration: result.rows[0]
    });

  } catch (error) {
    console.error('❌ Register for hackathon error:', error);
    
    // More specific error handling
    if (error.code === '23505') { // Unique violation
      return res.status(400).json({
        message: 'You are already registered for this hackathon'
      });
    }
    
    if (error.code === '23503') { // Foreign key violation
      return res.status(400).json({
        message: 'Hackathon not found'
      });
    }

    res.status(500).json({
      message: 'Internal server error registering for hackathon'
    });
  }
};

// Get user's hackathon registrations
export const getMyRegistrations = async (req, res) => {
  try {
    const user_id = req.user.id;

    console.log('📋 Getting registrations for user:', user_id);

    const result = await query(
      `SELECT r.*, h.name as hackathon_name, h.start_date, h.end_date, 
              h.status as hackathon_status, h.location_type, h.location
       FROM registrations r
       JOIN hackathons h ON r.hackathon_id = h.id
       WHERE r.user_id = $1
       ORDER BY r.registration_date DESC`,
      [user_id]
    );

    console.log('✅ Found registrations:', result.rows.length);

    res.json({
      registrations: result.rows
    });

  } catch (error) {
    console.error('Get my registrations error:', error);
    res.status(500).json({
      message: 'Internal server error fetching registrations'
    });
  }
};

// Cancel registration
export const cancelRegistration = async (req, res) => {
  try {
    const { registration_id } = req.params;
    const user_id = req.user.id;

    console.log('🗑️ Cancelling registration:', registration_id, 'for user:', user_id);

    // Check if registration exists and belongs to user
    const registrationResult = await query(
      'SELECT * FROM registrations WHERE id = $1 AND user_id = $2',
      [registration_id, user_id]
    );

    if (registrationResult.rows.length === 0) {
      console.log('❌ Registration not found');
      return res.status(404).json({
        message: 'Registration not found'
      });
    }

    const registration = registrationResult.rows[0];

    // Check if hackathon has already started
    const hackathonResult = await query(
      'SELECT start_date FROM hackathons WHERE id = $1',
      [registration.hackathon_id]
    );

    const hackathonStart = new Date(hackathonResult.rows[0].start_date);
    const now = new Date();

    if (now > hackathonStart) {
      console.log('❌ Hackathon already started');
      return res.status(400).json({
        message: 'Cannot cancel registration after hackathon has started'
      });
    }

    // Delete registration
    await query(
      'DELETE FROM registrations WHERE id = $1',
      [registration_id]
    );

    console.log('✅ Registration cancelled successfully');

    res.json({
      message: 'Registration cancelled successfully'
    });

  } catch (error) {
    console.error('Cancel registration error:', error);
    res.status(500).json({
      message: 'Internal server error cancelling registration'
    });
  }
};

// Get hackathon participants (Organizer only)
export const getHackathonParticipants = async (req, res) => {
  try {
    const { hackathon_id } = req.params;

    // Check if user is organizer of this hackathon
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
        message: 'You can only view participants of your own hackathons'
      });
    }

    const result = await query(
      `SELECT u.id, u.username, u.email, u.role, r.registration_date, r.status
       FROM registrations r
       JOIN users u ON r.user_id = u.id
       WHERE r.hackathon_id = $1
       ORDER BY r.registration_date DESC`,
      [hackathon_id]
    );

    res.json({
      participants: result.rows
    });

  } catch (error) {
    console.error('Get hackathon participants error:', error);
    res.status(500).json({
      message: 'Internal server error fetching participants'
    });
  }
};

// Publish hackathon (Organizer only)
export const publishHackathon = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if hackathon exists and user is the organizer
    const hackathonResult = await query(
      'SELECT * FROM hackathons WHERE id = $1',
      [id]
    );

    if (hackathonResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    const hackathon = hackathonResult.rows[0];

    if (hackathon.organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only publish your own hackathons'
      });
    }

    // Update status to published
    const updateResult = await query(
      'UPDATE hackathons SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      ['published', id]
    );

    res.json({
      message: 'Hackathon published successfully',
      hackathon: updateResult.rows[0]
    });

  } catch (error) {
    console.error('Publish hackathon error:', error);
    res.status(500).json({
      message: 'Internal server error publishing hackathon'
    });
  }
};

// Unpublish hackathon (Organizer only)
export const unpublishHackathon = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if hackathon exists and user is the organizer
    const hackathonResult = await query(
      'SELECT * FROM hackathons WHERE id = $1',
      [id]
    );

    if (hackathonResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    const hackathon = hackathonResult.rows[0];

    if (hackathon.organizer_id !== req.user.id) {
      return res.status(403).json({
        message: 'You can only unpublish your own hackathons'
      });
    }

    // Update status to draft
    const updateResult = await query(
      'UPDATE hackathons SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      ['draft', id]
    );

    res.json({
      message: 'Hackathon unpublished successfully',
      hackathon: updateResult.rows[0]
    });

  } catch (error) {
    console.error('Unpublish hackathon error:', error);
    res.status(500).json({
      message: 'Internal server error unpublishing hackathon'
    });
  }
};
import { query } from '../config/database.js';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import fs from 'fs';
import { createNotification } from './notificationController.js';
import { getIO } from '../services/socketService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, '../uploads/sponsor_ads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + '-' + file.originalname);
  }
});

export const upload = multer({
  storage: storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|webp/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    if (mimetype && extname) {
      return cb(null, true);
    } else {
      cb(new Error('Only image files are allowed!'));
    }
  }
});

// Get sponsor stats
export const getStats = async (req, res) => {
  try {
    const sponsorId = req.user.id;

    // Get active sponsorships
    const activeSponsorships = await query(
      `SELECT COUNT(*) FROM hackathon_sponsors 
       WHERE sponsor_id = $1 AND status IN ('approved', 'active')`,
      [sponsorId]
    );

    // Get total sponsored hackathons
    const totalHackathons = await query(
      `SELECT COUNT(*) FROM hackathon_sponsors 
       WHERE sponsor_id = $1 AND status IN ('approved', 'active', 'completed')`,
      [sponsorId]
    );

    // Get pending requests
    const pendingRequests = await query(
      `SELECT COUNT(*) FROM hackathon_sponsors 
       WHERE sponsor_id = $1 AND status = 'pending'`,
      [sponsorId]
    );

    // Get total sponsored projects
    const totalProjects = await query(
      `SELECT COUNT(*) FROM project_sponsors 
       WHERE sponsor_id = $1 AND status IN ('approved', 'active')`,
      [sponsorId]
    );

    // Get active advertisements
    const activeAds = await query(
      `SELECT COUNT(*) FROM advertisements 
       WHERE sponsor_id = $1 AND status = 'active' 
       AND start_date <= NOW() AND end_date >= NOW()`,
      [sponsorId]
    );

    res.json({
      activeSponsorships: parseInt(activeSponsorships.rows[0].count),
      totalSponsoredHackathons: parseInt(totalHackathons.rows[0].count),
      pendingRequests: parseInt(pendingRequests.rows[0].count),
      totalSponsoredProjects: parseInt(totalProjects.rows[0].count),
      activeAdvertisements: parseInt(activeAds.rows[0].count)
    });
  } catch (error) {
    console.error('Get sponsor stats error:', error);
    res.status(500).json({
      message: 'Internal server error fetching sponsor stats'
    });
  }
};

// Get my sponsorships
export const getMySponsorships = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const { status } = req.query;

    let whereClause = 'WHERE hs.sponsor_id = $1';
    let queryParams = [sponsorId];

    if (status) {
      whereClause += ' AND hs.status = $2';
      queryParams.push(status);
    }

    const result = await query(
      `SELECT 
        hs.*,
        h.name as hackathon_name,
        h.description as hackathon_description,
        h.start_date,
        h.end_date,
        h.location,
        h.location_type,
        st.name as tier_name,
        st.description as tier_description
      FROM hackathon_sponsors hs
      JOIN hackathons h ON hs.hackathon_id = h.id
      LEFT JOIN sponsorship_tiers st ON hs.tier_id = st.id
      ${whereClause}
      ORDER BY hs.sponsored_at DESC`,
      queryParams
    );

    res.json({
      sponsorships: result.rows
    });
  } catch (error) {
    console.error('Get my sponsorships error:', error);
    res.status(500).json({
      message: 'Internal server error fetching sponsorships'
    });
  }
};

// Request sponsorship
export const requestSponsorship = async (req, res) => {
  try {
    console.log('🚀 ===== SPONSORSHIP REQUEST STARTED =====');
    const { hackathon_id, tier_id, amount, message } = req.body;
    const sponsorId = req.user.id;
    console.log('📥 Request data:', { hackathon_id, tier_id, amount, sponsorId });

    // Validation
    if (!hackathon_id || !tier_id || !amount) {
      return res.status(400).json({
        message: 'hackathon_id, tier_id, and amount are required'
      });
    }

    // Check if hackathon exists
    const hackathonCheck = await query(
      'SELECT id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    // Check if tier exists
    const tierCheck = await query(
      'SELECT id, min_amount FROM sponsorship_tiers WHERE id = $1',
      [tier_id]
    );

    if (tierCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Sponsorship tier not found'
      });
    }

    // Check if amount meets minimum
    const minAmount = parseFloat(tierCheck.rows[0].min_amount);
    if (parseFloat(amount) < minAmount) {
      return res.status(400).json({
        message: `Amount must be at least $${minAmount} for this tier`
      });
    }

    // Check if sponsorship already exists
    const existingCheck = await query(
      'SELECT id FROM hackathon_sponsors WHERE hackathon_id = $1 AND sponsor_id = $2',
      [hackathon_id, sponsorId]
    );

    if (existingCheck.rows.length > 0) {
      return res.status(400).json({
        message: 'You have already requested sponsorship for this hackathon'
      });
    }

    // Check if initiated_by column exists
    let columnExists = false;
    try {
      const columnCheck = await query(
        `SELECT column_name 
         FROM information_schema.columns 
         WHERE table_name = 'hackathon_sponsors' 
         AND column_name = 'initiated_by'`
      );
      columnExists = columnCheck.rows.length > 0;
    } catch (err) {
      console.log('Could not check for initiated_by column, assuming it does not exist');
    }

    // Convert amount to number
    const amountValue = typeof amount === 'string' ? parseFloat(amount) : amount;

    // Get hackathon and organizer info for notification
    console.log('🔍 Fetching hackathon info for notification, hackathon_id:', hackathon_id);
    const hackathonInfo = await query(
      `SELECT h.name, h.organizer_id
       FROM hackathons h
       WHERE h.id = $1`,
      [hackathon_id]
    );
    console.log('📋 Hackathon info result:', {
      found: hackathonInfo.rows.length > 0,
      name: hackathonInfo.rows[0]?.name,
      organizer_id: hackathonInfo.rows[0]?.organizer_id
    });
    
    // Get sponsor username
    console.log('🔍 Fetching sponsor info for notification, sponsorId:', sponsorId);
    const sponsorInfo = await query(
      'SELECT username FROM users WHERE id = $1',
      [sponsorId]
    );
    console.log('📋 Sponsor info result:', {
      found: sponsorInfo.rows.length > 0,
      username: sponsorInfo.rows[0]?.username
    });

    // Create sponsorship request
    let result;
    if (columnExists) {
      result = await query(
        `INSERT INTO hackathon_sponsors (hackathon_id, sponsor_id, tier_id, amount, status, initiated_by)
         VALUES ($1, $2, $3, $4, 'pending', 'sponsor')
         RETURNING *`,
        [hackathon_id, sponsorId, tier_id, amountValue]
      );
    } else {
      // Fallback for older schema without initiated_by column
      result = await query(
        `INSERT INTO hackathon_sponsors (hackathon_id, sponsor_id, tier_id, amount, status)
         VALUES ($1, $2, $3, $4, 'pending')
         RETURNING *`,
        [hackathon_id, sponsorId, tier_id, amountValue]
      );
    }

    console.log('Sponsorship request created:', {
      id: result.rows[0].id,
      hackathon_id: result.rows[0].hackathon_id,
      sponsor_id: result.rows[0].sponsor_id,
      status: result.rows[0].status,
      tier_id: result.rows[0].tier_id,
      amount: result.rows[0].amount
    });

    // Notify organizer about new sponsorship request
    if (hackathonInfo.rows.length > 0 && sponsorInfo.rows.length > 0) {
      const organizerId = hackathonInfo.rows[0].organizer_id;
      const hackathonName = hackathonInfo.rows[0].name;
      const sponsorUsername = sponsorInfo.rows[0].username;

      console.log('Creating notification for organizer:', {
        organizerId,
        hackathonName,
        sponsorUsername,
        amount: amountValue
      });

      try {
        const notification = await createNotification(organizerId, {
          title: 'New Sponsorship Request',
          message: `${sponsorUsername} has requested to sponsor "${hackathonName}" with $${amountValue.toLocaleString()}`,
          type: 'sponsorship_request',
          related_entity_type: 'hackathon',
          related_entity_id: hackathon_id,
          action_url: `/organizer/sponsorships`
        });

        console.log('✅ Notification created successfully:', notification.id);

        // Emit real-time notification via Socket.io (optional)
        const io = getIO();
        if (io) {
          console.log('Emitting notification via Socket.io to user:', organizerId);
          io.to(`user-${organizerId}`).emit('new-notification', notification);
        } else {
          console.log('Socket.io not available, notification saved to database only');
        }
      } catch (error) {
        console.error('❌ ERROR creating sponsorship notification:', error);
        console.error('Error details:', {
          message: error.message,
          code: error.code,
          detail: error.detail,
          constraint: error.constraint,
          stack: error.stack
        });
        // Don't throw - notification failure shouldn't break the request
      }
    } else {
      console.warn('⚠️ Could not create notification - missing hackathon or sponsor info:', {
        hackathonInfoRows: hackathonInfo.rows.length,
        sponsorInfoRows: sponsorInfo.rows.length
      });
    }

    console.log('✅ ===== SPONSORSHIP REQUEST COMPLETED =====');
    res.status(201).json({
      message: 'Sponsorship request submitted successfully',
      sponsorship: result.rows[0]
    });
  } catch (error) {
    console.error('❌ ===== SPONSORSHIP REQUEST ERROR =====');
    console.error('Error:', error.message);
    console.error('Request sponsorship error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint,
      constraint: error.constraint,
      table: error.table,
      column: error.column,
      stack: error.stack
    });
    res.status(500).json({
      message: 'Internal server error submitting sponsorship request',
      error: process.env.NODE_ENV === 'development' ? {
        message: error.message,
        code: error.code,
        detail: error.detail,
        hint: error.hint
      } : undefined
    });
  }
};

// Delete/Cancel sponsorship request (Sponsor only)
export const deleteSponsorship = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const { sponsorshipId } = req.params;

    // Verify sponsorship exists and belongs to sponsor
    const sponsorshipCheck = await query(
      `SELECT hs.id, hs.hackathon_id, hs.status, h.name as hackathon_name
       FROM hackathon_sponsors hs
       JOIN hackathons h ON hs.hackathon_id = h.id
       WHERE hs.id = $1 AND hs.sponsor_id = $2`,
      [sponsorshipId, sponsorId]
    );

    if (sponsorshipCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Sponsorship request not found'
      });
    }

    const sponsorship = sponsorshipCheck.rows[0];

    // Only allow deletion of pending requests
    if (sponsorship.status !== 'pending') {
      return res.status(400).json({
        message: `Cannot delete sponsorship request with status: ${sponsorship.status}. Only pending requests can be deleted.`
      });
    }

    // Delete the sponsorship request
    await query(
      'DELETE FROM hackathon_sponsors WHERE id = $1',
      [sponsorshipId]
    );

    // Notify organizer about cancellation
    try {
      const hackathonInfo = await query(
        `SELECT h.name, h.organizer_id
         FROM hackathons h
         WHERE h.id = $1`,
        [sponsorship.hackathon_id]
      );

      if (hackathonInfo.rows.length > 0) {
        const organizerId = hackathonInfo.rows[0].organizer_id;
        const hackathonName = hackathonInfo.rows[0].name;

        const sponsorInfo = await query(
          'SELECT username FROM users WHERE id = $1',
          [sponsorId]
        );

        if (sponsorInfo.rows.length > 0) {
          const sponsorName = sponsorInfo.rows[0].username;

          try {
            const notification = await createNotification(organizerId, {
              title: 'Sponsorship Request Cancelled',
              message: `Sponsor "${sponsorName}" has cancelled their sponsorship request for "${hackathonName}"`,
              type: 'sponsorship_cancelled',
              related_entity_type: 'hackathon',
              related_entity_id: sponsorship.hackathon_id,
              action_url: `/organizer/sponsorships`
            });
            console.log('Cancellation notification created:', notification.id);
          } catch (error) {
            console.error('Error creating cancellation notification:', error);
          }

          // Emit real-time notification via Socket.io
          const io = getIO();
          if (io) {
            io.to(`user-${organizerId}`).emit('new-notification', {
              message: `Sponsor "${sponsorName}" has cancelled their sponsorship request for "${hackathonName}"`,
              type: 'sponsorship_cancelled'
            });
          }
        }
      }
    } catch (error) {
      console.error('Error creating cancellation notification:', error);
      // Don't fail the request if notification fails
    }

    res.json({
      message: 'Sponsorship request deleted successfully'
    });
  } catch (error) {
    console.error('Delete sponsorship error:', error);
    res.status(500).json({
      message: 'Internal server error deleting sponsorship request'
    });
  }
};

// Get sponsorship tiers
export const getSponsorshipTiers = async (req, res) => {
  try {
    const result = await query(
      'SELECT * FROM sponsorship_tiers ORDER BY min_amount ASC'
    );

    res.json({
      tiers: result.rows
    });
  } catch (error) {
    console.error('Get sponsorship tiers error:', error);
    res.status(500).json({
      message: 'Internal server error fetching sponsorship tiers'
    });
  }
};

// Get company profile
export const getCompanyProfile = async (req, res) => {
  try {
    const sponsorId = req.user.id;

    const result = await query(
      'SELECT * FROM sponsor_company_profiles WHERE sponsor_id = $1',
      [sponsorId]
    );

    // Return empty profile object if not found, so frontend can render the form
    if (result.rows.length === 0) {
      return res.json({
        profile: null
      });
    }

    res.json({
      profile: result.rows[0]
    });
  } catch (error) {
    console.error('Get company profile error:', error);
    res.status(500).json({
      message: 'Internal server error fetching company profile'
    });
  }
};

// Create or update company profile
export const updateCompanyProfile = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const {
      company_name,
      website,
      industry,
      company_size,
      description,
      contact_email,
      contact_phone,
      address,
      founded_year
    } = req.body;

    // Validate required field
    if (!company_name || company_name.trim() === '') {
      return res.status(400).json({
        message: 'company_name is required'
      });
    }

    // Convert empty strings to null for optional fields
    const cleanValue = (val) => (val === '' || val === null || val === undefined ? null : val);
    const cleanFoundedYear = founded_year === '' || founded_year === null || founded_year === undefined 
      ? null 
      : parseInt(founded_year);

    // Check if profile exists
    const existing = await query(
      'SELECT id FROM sponsor_company_profiles WHERE sponsor_id = $1',
      [sponsorId]
    );

    let result;
    if (existing.rows.length > 0) {
      // Update existing profile
      result = await query(
        `UPDATE sponsor_company_profiles 
         SET company_name = $1,
             website = $2,
             industry = $3,
             company_size = $4,
             description = $5,
             contact_email = $6,
             contact_phone = $7,
             address = $8,
             founded_year = $9,
             updated_at = NOW()
         WHERE sponsor_id = $10
         RETURNING *`,
        [
          company_name,
          cleanValue(website),
          cleanValue(industry),
          cleanValue(company_size),
          cleanValue(description),
          cleanValue(contact_email),
          cleanValue(contact_phone),
          cleanValue(address),
          cleanFoundedYear,
          sponsorId
        ]
      );
    } else {
      // Create new profile
      result = await query(
        `INSERT INTO sponsor_company_profiles 
         (sponsor_id, company_name, website, industry, company_size, description,
          contact_email, contact_phone, address, founded_year)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          sponsorId,
          company_name,
          cleanValue(website),
          cleanValue(industry),
          cleanValue(company_size),
          cleanValue(description),
          cleanValue(contact_email),
          cleanValue(contact_phone),
          cleanValue(address),
          cleanFoundedYear
        ]
      );
    }

    res.json({
      message: 'Company profile updated successfully',
      profile: result.rows[0]
    });
  } catch (error) {
    console.error('Update company profile error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint
    });
    res.status(500).json({
      message: 'Internal server error updating company profile',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

// Upload company logo
export const uploadCompanyLogo = async (req, res) => {
  try {
    const sponsorId = req.user.id;

    if (!req.file) {
      return res.status(400).json({
        message: 'No file uploaded'
      });
    }

    const logoUrl = `/uploads/sponsor_ads/${req.file.filename}`;

    // Check if profile exists
    const existing = await query(
      'SELECT id FROM sponsor_company_profiles WHERE sponsor_id = $1',
      [sponsorId]
    );

    let result;
    if (existing.rows.length === 0) {
      // Profile doesn't exist, create it with logo
      // Get user's username as default company name
      const userResult = await query(
        'SELECT username FROM users WHERE id = $1',
        [sponsorId]
      );
      const defaultCompanyName = userResult.rows[0]?.username || 'Company';

      result = await query(
        `INSERT INTO sponsor_company_profiles 
         (sponsor_id, company_name, logo_url)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [sponsorId, defaultCompanyName, logoUrl]
      );
    } else {
      // Profile exists, update logo URL
      result = await query(
        `UPDATE sponsor_company_profiles 
         SET logo_url = $1, updated_at = NOW()
         WHERE sponsor_id = $2
         RETURNING *`,
        [logoUrl, sponsorId]
      );
    }

    if (!result || !result.rows || result.rows.length === 0) {
      throw new Error('Failed to save logo to database');
    }

    res.json({
      message: 'Logo uploaded successfully',
      logo_url: logoUrl,
      profile: result.rows[0]
    });
  } catch (error) {
    console.error('Upload logo error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint,
      constraint: error.constraint,
      table: error.table,
      column: error.column
    });
    res.status(500).json({
      message: 'Internal server error uploading logo',
      error: process.env.NODE_ENV === 'development' ? {
        message: error.message,
        code: error.code,
        detail: error.detail,
        hint: error.hint
      } : undefined
    });
  }
};

// Get my advertisements
export const getMyAdvertisements = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const { status } = req.query;

    let whereClause = 'WHERE sponsor_id = $1';
    let queryParams = [sponsorId];

    if (status) {
      whereClause += ' AND status = $2';
      queryParams.push(status);
    }

    const result = await query(
      `SELECT * FROM advertisements 
       ${whereClause}
       ORDER BY created_at DESC`,
      queryParams
    );

    res.json({
      advertisements: result.rows
    });
  } catch (error) {
    console.error('Get advertisements error:', error);
    res.status(500).json({
      message: 'Internal server error fetching advertisements'
    });
  }
};

// Create advertisement
export const createAdvertisement = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const {
      title,
      description,
      target_url,
      ad_type,
      placement,
      start_date,
      end_date,
      budget
    } = req.body;

    // Validation
    if (!title || !target_url || !ad_type || !start_date || !end_date || !budget) {
      return res.status(400).json({
        message: 'title, target_url, ad_type, start_date, end_date, and budget are required'
      });
    }

    if (!req.file) {
      return res.status(400).json({
        message: 'Image file is required'
      });
    }

    const imageUrl = `/uploads/sponsor_ads/${req.file.filename}`;

    // Convert budget to number if it's a string
    const budgetValue = typeof budget === 'string' ? parseFloat(budget) : budget;
    
    // Convert empty strings to null for optional fields
    const descriptionValue = description && description.trim() !== '' ? description : null;
    const placementValue = placement && placement.trim() !== '' ? placement : null;

    const result = await query(
      `INSERT INTO advertisements 
       (sponsor_id, title, description, image_url, target_url, ad_type, placement, 
        start_date, end_date, budget, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending')
       RETURNING *`,
      [
        sponsorId, title, descriptionValue, imageUrl, target_url, ad_type,
        placementValue, start_date, end_date, budgetValue
      ]
    );

    res.status(201).json({
      message: 'Advertisement created successfully',
      advertisement: result.rows[0]
    });
  } catch (error) {
    console.error('Create advertisement error:', error);
    console.error('Error details:', error.message, error.code, error.detail);
    res.status(500).json({
      message: 'Internal server error creating advertisement',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

// Update advertisement
export const updateAdvertisement = async (req, res) => {
  try {
    const { id } = req.params;
    const sponsorId = req.user.id;
    const {
      title,
      description,
      target_url,
      ad_type,
      placement,
      start_date,
      end_date,
      budget,
      status
    } = req.body;

    // Check if advertisement belongs to sponsor
    const check = await query(
      'SELECT id FROM advertisements WHERE id = $1 AND sponsor_id = $2',
      [id, sponsorId]
    );

    if (check.rows.length === 0) {
      return res.status(404).json({
        message: 'Advertisement not found'
      });
    }

    let imageUrl = null;
    if (req.file) {
      imageUrl = `/uploads/sponsor_ads/${req.file.filename}`;
    }

    // Sponsors cannot set status to 'active' - only organizers can approve
    // They can only set to 'pending' or 'paused'
    let statusValue = status;
    if (status && status === 'active') {
      statusValue = null; // Don't allow sponsors to activate their own ads
    }

    const result = await query(
      `UPDATE advertisements 
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           image_url = COALESCE($3, image_url),
           target_url = COALESCE($4, target_url),
           ad_type = COALESCE($5, ad_type),
           placement = COALESCE($6, placement),
           start_date = COALESCE($7, start_date),
           end_date = COALESCE($8, end_date),
           budget = COALESCE($9, budget),
           status = COALESCE($10, status),
           updated_at = NOW()
       WHERE id = $11 AND sponsor_id = $12
       RETURNING *`,
      [
        title, description, imageUrl, target_url, ad_type, placement,
        start_date, end_date, budget, statusValue, id, sponsorId
      ]
    );

    res.json({
      message: 'Advertisement updated successfully',
      advertisement: result.rows[0]
    });
  } catch (error) {
    console.error('Update advertisement error:', error);
    res.status(500).json({
      message: 'Internal server error updating advertisement'
    });
  }
};

// Delete advertisement
export const deleteAdvertisement = async (req, res) => {
  try {
    const { id } = req.params;
    const sponsorId = req.user.id;

    // Check if advertisement belongs to sponsor
    const check = await query(
      'SELECT id, image_url FROM advertisements WHERE id = $1 AND sponsor_id = $2',
      [id, sponsorId]
    );

    if (check.rows.length === 0) {
      return res.status(404).json({
        message: 'Advertisement not found'
      });
    }

    // Delete image file if exists
    if (check.rows[0].image_url) {
      const imagePath = path.join(__dirname, '..', check.rows[0].image_url);
      if (fs.existsSync(imagePath)) {
        fs.unlinkSync(imagePath);
      }
    }

    await query(
      'DELETE FROM advertisements WHERE id = $1 AND sponsor_id = $2',
      [id, sponsorId]
    );

    res.json({
      message: 'Advertisement deleted successfully'
    });
  } catch (error) {
    console.error('Delete advertisement error:', error);
    res.status(500).json({
      message: 'Internal server error deleting advertisement'
    });
  }
};

// Get public advertisements (no authentication required)
export const getPublicAdvertisements = async (req, res) => {
  try {
    const { hackathon_id, placement, limit = 10 } = req.query;

    // Show active ads that haven't expired yet
    // Ads can show even if start_date is in the future (for upcoming campaigns)
    // Only filter by end_date to ensure ads haven't expired
    let whereClause = `WHERE a.status = 'active' 
                       AND (a.end_date IS NULL OR DATE(a.end_date) >= CURRENT_DATE)`;
    let queryParams = [];
    let paramIndex = 1;

    // If hackathon_id is provided, only show ads from sponsors of that hackathon
    if (hackathon_id) {
      whereClause += ` AND a.sponsor_id IN (
        SELECT sponsor_id 
        FROM hackathon_sponsors 
        WHERE hackathon_id = $${paramIndex} 
        AND status IN ('approved', 'active')
      )`;
      queryParams.push(parseInt(hackathon_id));
      paramIndex++;
    }

    // Optional placement filter
    if (placement) {
      whereClause += ` AND (a.placement = $${paramIndex} OR a.placement IS NULL)`;
      queryParams.push(placement);
      paramIndex++;
    }

    // Limit results
    const limitValue = parseInt(limit) || 10;
    whereClause += ` ORDER BY a.created_at DESC LIMIT $${paramIndex}`;
    queryParams.push(limitValue);

    const queryString = `SELECT 
        a.id,
        a.title,
        a.description,
        a.image_url,
        a.target_url,
        a.ad_type,
        a.placement,
        sp.company_name,
        sp.logo_url as sponsor_logo
       FROM advertisements a
       LEFT JOIN sponsor_company_profiles sp ON a.sponsor_id = sp.sponsor_id
       ${whereClause}`;
    
    console.log('Executing public advertisements query:', queryString);
    console.log('Query params:', queryParams);

    const result = await query(queryString, queryParams);

    console.log(`Found ${result.rows.length} active advertisements for public display`);
    if (result.rows.length > 0) {
      console.log('Sample ad:', {
        id: result.rows[0].id,
        title: result.rows[0].title,
        company_name: result.rows[0].company_name
      });
    }

    res.json({
      advertisements: result.rows
    });
  } catch (error) {
    console.error('Get public advertisements error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint
    });
    res.status(500).json({
      message: 'Internal server error fetching advertisements',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

// Get participants in sponsored hackathons
export const getParticipants = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const { hackathon_id } = req.query;

    let whereClause = `
      WHERE hs.sponsor_id = $1 
      AND hs.status IN ('approved', 'active')
    `;
    let queryParams = [sponsorId];

    if (hackathon_id) {
      whereClause += ' AND h.id = $2';
      queryParams.push(hackathon_id);
    }

    // Get participants from sponsored hackathons
    const participantsResult = await query(
      `SELECT DISTINCT
        u.id,
        u.username,
        u.email,
        u.bio,
        u.profile_picture_url,
        u.skills,
        h.id as hackathon_id,
        h.name as hackathon_name
      FROM users u
      JOIN registrations hr ON u.id = hr.user_id
      JOIN hackathons h ON hr.hackathon_id = h.id
      JOIN hackathon_sponsors hs ON h.id = hs.hackathon_id
      ${whereClause}
      ORDER BY u.username`,
      queryParams
    );

    res.json({
      participants: participantsResult.rows
    });
  } catch (error) {
    console.error('Get participants error:', error);
    res.status(500).json({
      message: 'Internal server error fetching participants'
    });
  }
};

// Get teams in sponsored hackathons
export const getTeams = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const { hackathon_id } = req.query;

    let whereClause = `
      WHERE hs.sponsor_id = $1 
      AND hs.status IN ('approved', 'active')
    `;
    let queryParams = [sponsorId];

    if (hackathon_id) {
      whereClause += ' AND h.id = $2';
      queryParams.push(hackathon_id);
    }

    const result = await query(
      `SELECT DISTINCT
        t.id,
        t.name,
        t.description,
        t.max_size,
        h.id as hackathon_id,
        h.name as hackathon_name,
        COUNT(DISTINCT tm.user_id) as member_count
      FROM teams t
      JOIN hackathons h ON t.hackathon_id = h.id
      JOIN hackathon_sponsors hs ON h.id = hs.hackathon_id
      LEFT JOIN team_members tm ON t.id = tm.team_id
      ${whereClause}
      GROUP BY t.id, t.name, t.description, t.max_size, h.id, h.name
      ORDER BY t.name`,
      queryParams
    );

    res.json({
      teams: result.rows
    });
  } catch (error) {
    console.error('Get teams error:', error);
    res.status(500).json({
      message: 'Internal server error fetching teams'
    });
  }
};

// Get sponsored projects
export const getSponsoredProjects = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const { hackathon_id } = req.query;

    let whereClause = 'WHERE ps.sponsor_id = $1';
    let queryParams = [sponsorId];

    if (hackathon_id) {
      whereClause += ' AND p.hackathon_id = $2';
      queryParams.push(hackathon_id);
    }

    const result = await query(
      `SELECT 
        p.*,
        ps.amount as sponsorship_amount,
        ps.resources_provided,
        ps.sponsorship_type,
        ps.status as sponsorship_status,
        h.name as hackathon_name,
        t.name as team_name
      FROM project_sponsors ps
      JOIN projects p ON ps.project_id = p.id
      JOIN hackathons h ON p.hackathon_id = h.id
      LEFT JOIN teams t ON p.team_id = t.id
      ${whereClause}
      ORDER BY ps.sponsored_at DESC`,
      queryParams
    );

    res.json({
      projects: result.rows
    });
  } catch (error) {
    console.error('Get sponsored projects error:', error);
    res.status(500).json({
      message: 'Internal server error fetching sponsored projects'
    });
  }
};

// ========== ORGANIZER SPONSORSHIP MANAGEMENT ==========

// Get sponsorship requests for organizer's hackathons
export const getSponsorshipRequests = async (req, res) => {
  try {
    const organizerId = req.user.id;
    const { hackathon_id, status } = req.query;

    let whereClause = 'WHERE h.organizer_id = $1';
    let queryParams = [organizerId];

    if (hackathon_id) {
      whereClause += ` AND hs.hackathon_id = $${queryParams.length + 1}`;
      queryParams.push(parseInt(hackathon_id));
    }

    if (status) {
      whereClause += ` AND hs.status = $${queryParams.length + 1}`;
      queryParams.push(status);
    }

    console.log('Fetching sponsorship requests for organizer:', organizerId);
    console.log('Query params:', { hackathon_id, status });
    console.log('Where clause:', whereClause);
    console.log('Query params array:', queryParams);

    const result = await query(
      `SELECT 
        hs.*,
        h.name as hackathon_name,
        h.start_date as hackathon_start_date,
        h.end_date as hackathon_end_date,
        COALESCE(sp.company_name, u.username) as company_name,
        sp.contact_email as company_email,
        sp.website as company_website,
        sp.logo_url as company_logo_url,
        st.name as tier_name,
        st.min_amount as tier_min_amount,
        st.description as tier_description
      FROM hackathon_sponsors hs
      JOIN hackathons h ON hs.hackathon_id = h.id
      JOIN users u ON hs.sponsor_id = u.id
      LEFT JOIN sponsor_company_profiles sp ON hs.sponsor_id = sp.sponsor_id
      LEFT JOIN sponsorship_tiers st ON hs.tier_id = st.id
      ${whereClause}
      ORDER BY hs.id DESC`,
      queryParams
    );

    console.log(`Found ${result.rows.length} sponsorship requests`);

    res.json({
      requests: result.rows
    });
  } catch (error) {
    console.error('Get sponsorship requests error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint,
      stack: error.stack
    });
    res.status(500).json({
      message: 'Internal server error fetching sponsorship requests',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

// Approve sponsorship request (Organizer only)
export const approveSponsorshipRequest = async (req, res) => {
  try {
    const organizerId = req.user.id;
    const { requestId } = req.params;

    // Verify request exists and belongs to organizer's hackathon
    const requestCheck = await query(
      `SELECT hs.id, hs.hackathon_id, hs.sponsor_id, hs.status, h.organizer_id
       FROM hackathon_sponsors hs
       JOIN hackathons h ON hs.hackathon_id = h.id
       WHERE hs.id = $1`,
      [requestId]
    );

    if (requestCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Sponsorship request not found'
      });
    }

    if (requestCheck.rows[0].organizer_id !== organizerId) {
      return res.status(403).json({
        message: 'You can only approve sponsorship requests for your own hackathons'
      });
    }

    if (requestCheck.rows[0].status !== 'pending') {
      return res.status(400).json({
        message: `Cannot approve request with status: ${requestCheck.rows[0].status}`
      });
    }

    // Update status to approved
    const result = await query(
      `UPDATE hackathon_sponsors 
       SET status = 'approved'
       WHERE id = $1
       RETURNING *`,
      [requestId]
    );

    const request = requestCheck.rows[0];
    const sponsorId = request.sponsor_id;
    const hackathonId = request.hackathon_id;

    // Get hackathon name
    const hackathonInfo = await query(
      'SELECT name FROM hackathons WHERE id = $1',
      [hackathonId]
    );

    // Notify sponsor that their request was approved
    if (hackathonInfo.rows.length > 0) {
      const hackathonName = hackathonInfo.rows[0].name;
      
      console.log('Creating approval notification for sponsor:', {
        sponsorId,
        hackathonName,
        hackathonId
      });

      try {
        const notification = await createNotification(sponsorId, {
          title: 'Sponsorship Request Approved',
          message: `Your sponsorship request for "${hackathonName}" has been approved!`,
          type: 'sponsorship_approved',
          related_entity_type: 'hackathon',
          related_entity_id: hackathonId,
          action_url: `/sponsor/sponsorships`
        });

        console.log('Approval notification created successfully:', notification.id);

        // Emit real-time notification via Socket.io
        const io = getIO();
        if (io) {
          console.log('Emitting approval notification via Socket.io to user:', sponsorId);
          io.to(`user-${sponsorId}`).emit('new-notification', notification);
        } else {
          console.warn('Socket.io instance not available for approval notification');
        }
      } catch (error) {
        console.error('Error creating sponsorship approval notification:', error);
        console.error('Error details:', {
          message: error.message,
          stack: error.stack
        });
      }
    } else {
      console.warn('Could not create approval notification - hackathon not found:', hackathonId);
    }

    res.json({
      message: 'Sponsorship request approved successfully',
      sponsorship: result.rows[0]
    });
  } catch (error) {
    console.error('Approve sponsorship request error:', error);
    res.status(500).json({
      message: 'Internal server error approving sponsorship request'
    });
  }
};

// Reject sponsorship request (Organizer only)
export const rejectSponsorshipRequest = async (req, res) => {
  try {
    const organizerId = req.user.id;
    const { requestId } = req.params;

    // Verify request exists and belongs to organizer's hackathon
    const requestCheck = await query(
      `SELECT hs.id, hs.hackathon_id, hs.sponsor_id, hs.status, h.organizer_id
       FROM hackathon_sponsors hs
       JOIN hackathons h ON hs.hackathon_id = h.id
       WHERE hs.id = $1`,
      [requestId]
    );

    if (requestCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Sponsorship request not found'
      });
    }

    if (requestCheck.rows[0].organizer_id !== organizerId) {
      return res.status(403).json({
        message: 'You can only reject sponsorship requests for your own hackathons'
      });
    }

    if (requestCheck.rows[0].status !== 'pending') {
      return res.status(400).json({
        message: `Cannot reject request with status: ${requestCheck.rows[0].status}`
      });
    }

    // Update status to rejected
    const result = await query(
      `UPDATE hackathon_sponsors 
       SET status = 'rejected'
       WHERE id = $1
       RETURNING *`,
      [requestId]
    );

    const request = requestCheck.rows[0];
    const sponsorId = request.sponsor_id;
    const hackathonId = request.hackathon_id;

    // Get hackathon name
    const hackathonInfo = await query(
      'SELECT name FROM hackathons WHERE id = $1',
      [hackathonId]
    );

    // Notify sponsor that their request was rejected
    if (hackathonInfo.rows.length > 0) {
      const hackathonName = hackathonInfo.rows[0].name;
      
      console.log('Creating rejection notification for sponsor:', {
        sponsorId,
        hackathonName,
        hackathonId
      });

      try {
        const notification = await createNotification(sponsorId, {
          title: 'Sponsorship Request Declined',
          message: `Your sponsorship request for "${hackathonName}" has been declined.`,
          type: 'sponsorship_rejected',
          related_entity_type: 'hackathon',
          related_entity_id: hackathonId,
          action_url: `/sponsor/sponsorships`
        });

        console.log('Rejection notification created successfully:', notification.id);

        // Emit real-time notification via Socket.io
        const io = getIO();
        if (io) {
          console.log('Emitting rejection notification via Socket.io to user:', sponsorId);
          io.to(`user-${sponsorId}`).emit('new-notification', notification);
        } else {
          console.warn('Socket.io instance not available for rejection notification');
        }
      } catch (error) {
        console.error('Error creating sponsorship rejection notification:', error);
        console.error('Error details:', {
          message: error.message,
          stack: error.stack
        });
      }
    } else {
      console.warn('Could not create rejection notification - hackathon not found:', hackathonId);
    }

    res.json({
      message: 'Sponsorship request rejected successfully',
      sponsorship: result.rows[0]
    });
  } catch (error) {
    console.error('Reject sponsorship request error:', error);
    res.status(500).json({
      message: 'Internal server error rejecting sponsorship request'
    });
  }
};

// Add sponsor directly to hackathon (Organizer only)
// ========== CONNECTION REQUESTS ==========

// Create connection request (Sponsor to Team/Participant)
export const createConnectionRequest = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const { target_type, target_id, project_id, message } = req.body;

    console.log('📥 Create connection request received:', {
      sponsorId,
      target_type,
      target_id,
      project_id,
      message: message ? 'provided' : 'not provided'
    });

    // Check if table exists first
    const tableCheck = await query(
      `SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'connection_requests'
      )`
    );

    if (!tableCheck.rows[0].exists) {
      return res.status(500).json({
        message: 'Connection requests table not yet created. Please run the migration: create_connection_requests_table.sql'
      });
    }

    // Validation
    if (!target_type || target_id === undefined || target_id === null) {
      return res.status(400).json({
        message: 'target_type and target_id are required'
      });
    }

    if (!['team', 'participant'].includes(target_type)) {
      return res.status(400).json({
        message: 'target_type must be "team" or "participant"'
      });
    }

    // Ensure target_id is an integer
    const targetIdInt = parseInt(target_id);
    if (isNaN(targetIdInt)) {
      return res.status(400).json({
        message: 'target_id must be a valid number'
      });
    }

    // Ensure project_id is an integer if provided
    let projectIdInt = null;
    if (project_id !== undefined && project_id !== null) {
      projectIdInt = parseInt(project_id);
      if (isNaN(projectIdInt)) {
        return res.status(400).json({
          message: 'project_id must be a valid number'
        });
      }
    }

    // Verify sponsor has active sponsorship for the hackathon (if project_id provided)
    if (projectIdInt) {
      const projectCheck = await query(
        `SELECT p.hackathon_id 
         FROM projects p
         JOIN hackathon_sponsors hs ON p.hackathon_id = hs.hackathon_id
         WHERE p.id = $1 AND hs.sponsor_id = $2 AND hs.status = 'approved'`,
        [projectIdInt, sponsorId]
      );

      if (projectCheck.rows.length === 0) {
        return res.status(403).json({
          message: 'You must be an approved sponsor of the hackathon to request connection'
        });
      }
    }

    // Verify target exists
    if (target_type === 'team') {
      const teamCheck = await query(
        'SELECT id, hackathon_id FROM teams WHERE id = $1',
        [targetIdInt]
      );
      if (teamCheck.rows.length === 0) {
        return res.status(404).json({ message: 'Team not found' });
      }
    } else {
      const userCheck = await query(
        'SELECT id, role FROM users WHERE id = $1 AND role = $2',
        [targetIdInt, 'participant']
      );
      if (userCheck.rows.length === 0) {
        return res.status(404).json({ message: 'Participant not found' });
      }
    }

    // Check for existing pending request
    const existingRequest = await query(
      `SELECT id FROM connection_requests 
       WHERE sponsor_id = $1 AND target_type = $2 AND target_id = $3 AND status = 'pending'`,
      [sponsorId, target_type, targetIdInt]
    );

    if (existingRequest.rows.length > 0) {
      return res.status(400).json({
        message: 'You already have a pending connection request'
      });
    }

    // Create connection request
    console.log('💾 Inserting connection request:', {
      sponsorId,
      target_type,
      targetIdInt,
      projectIdInt,
      message: message || null
    });

    const result = await query(
      `INSERT INTO connection_requests (sponsor_id, target_type, target_id, project_id, message, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       RETURNING *`,
      [sponsorId, target_type, targetIdInt, projectIdInt, message || null]
    );

    const request = result.rows[0];

    // Create notification for team/participant (non-blocking)
    try {
      if (target_type === 'team') {
        // Get all team members (not just the lead)
        const teamMembers = await query(
          'SELECT user_id, role FROM team_members WHERE team_id = $1',
          [targetIdInt]
        );
        
        if (teamMembers.rows.length > 0) {
          const sponsorInfo = await query(
            'SELECT username, id FROM users WHERE id = $1',
            [sponsorId]
          );
          
          const sponsorUsername = sponsorInfo.rows[0]?.username || 'A sponsor';
          const io = getIO();
          
          // Notify all team members
          for (const member of teamMembers.rows) {
            try {
              const notification = await createNotification(member.user_id, {
                title: 'New Connection Request',
                message: `${sponsorUsername} wants to connect with your team`,
                type: 'connection_request',
                related_entity_type: 'connection_request',
                related_entity_id: request.id,
                action_url: `/teams/${targetIdInt}?tab=requests`
              });

              // Emit real-time notification via Socket.io
              if (io) {
                io.to(`user-${member.user_id}`).emit('new-notification', notification);
              }
            } catch (memberNotificationError) {
              console.error(`Failed to notify team member ${member.user_id}:`, memberNotificationError);
              // Continue with other members even if one fails
            }
          }
        }
      } else {
        // Notify participant
        const sponsorInfo = await query(
          'SELECT username FROM users WHERE id = $1',
          [sponsorId]
        );
        
        const notification = await createNotification(targetIdInt, {
          title: 'New Connection Request',
          message: `${sponsorInfo.rows[0]?.username || 'A sponsor'} wants to connect with you`,
          type: 'connection_request',
          related_entity_type: 'connection_request',
          related_entity_id: request.id,
          action_url: `/profile?tab=requests`
        });

        // Emit real-time notification via Socket.io
        const io = getIO();
        if (io) {
          io.to(`user-${targetIdInt}`).emit('new-notification', notification);
        }
      }
    } catch (notificationError) {
      // Don't fail the request if notification fails
      console.error('⚠️ Failed to create notification for connection request:', notificationError);
      console.error('⚠️ Connection request was still created successfully');
    }

    res.status(201).json({
      message: 'Connection request sent successfully',
      request: request
    });
  } catch (error) {
    console.error('❌ Create connection request error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint,
      constraint: error.constraint,
      table: error.table,
      column: error.column,
      stack: error.stack
    });
    res.status(500).json({
      message: 'Internal server error creating connection request',
      error: process.env.NODE_ENV === 'development' ? {
        message: error.message,
        code: error.code,
        detail: error.detail,
        hint: error.hint
      } : undefined
    });
  }
};

// Get connection requests (for sponsors - their sent requests)
export const getMyConnectionRequests = async (req, res) => {
  try {
    const sponsorId = req.user.id;
    const { status } = req.query;

    // Check if table exists first
    const tableCheck = await query(
      `SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'connection_requests'
      )`
    );

    if (!tableCheck.rows[0].exists) {
      return res.json({
        requests: [],
        message: 'Connection requests table not yet created. Please run the migration.'
      });
    }

    let whereClause = 'WHERE cr.sponsor_id = $1';
    let queryParams = [sponsorId];

    if (status) {
      whereClause += ' AND cr.status = $2';
      queryParams.push(status);
    }

    const result = await query(
      `SELECT 
        cr.*,
        CASE 
          WHEN cr.target_type = 'team' THEN t.name
          ELSE u.username
        END as target_name,
        p.title as project_name,
        p.title as project_title
       FROM connection_requests cr
       LEFT JOIN teams t ON cr.target_type = 'team' AND cr.target_id = t.id
       LEFT JOIN users u ON cr.target_type = 'participant' AND cr.target_id = u.id
       LEFT JOIN projects p ON cr.project_id = p.id
       ${whereClause}
       ORDER BY cr.created_at DESC`,
      queryParams
    );

    res.json({
      requests: result.rows
    });
  } catch (error) {
    console.error('Get connection requests error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      stack: error.stack
    });
    res.status(500).json({
      message: 'Internal server error fetching connection requests',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

export const addSponsorToHackathon = async (req, res) => {
  try {
    const organizerId = req.user.id;
    const { hackathon_id, sponsor_id, tier_id, amount } = req.body;

    // Validation
    if (!hackathon_id || !sponsor_id || !tier_id || !amount) {
      return res.status(400).json({
        message: 'hackathon_id, sponsor_id, tier_id, and amount are required'
      });
    }

    // Check if user is organizer
    if (req.user.role !== 'organizer') {
      return res.status(403).json({
        message: 'Only organizers can add sponsors to hackathons'
      });
    }

    // Check if hackathon exists and belongs to organizer
    const hackathonCheck = await query(
      'SELECT id, organizer_id FROM hackathons WHERE id = $1',
      [hackathon_id]
    );

    if (hackathonCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Hackathon not found'
      });
    }

    if (hackathonCheck.rows[0].organizer_id !== organizerId) {
      return res.status(403).json({
        message: 'You can only add sponsors to your own hackathons'
      });
    }

    // Check if sponsor exists and is actually a sponsor
    const sponsorCheck = await query(
      'SELECT id, role FROM users WHERE id = $1',
      [sponsor_id]
    );

    if (sponsorCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Sponsor not found'
      });
    }

    if (sponsorCheck.rows[0].role !== 'sponsor') {
      return res.status(400).json({
        message: 'User is not a sponsor'
      });
    }

    // Check if tier exists
    const tierCheck = await query(
      'SELECT id, min_amount FROM sponsorship_tiers WHERE id = $1',
      [tier_id]
    );

    if (tierCheck.rows.length === 0) {
      return res.status(404).json({
        message: 'Sponsorship tier not found'
      });
    }

    // Check if amount meets minimum
    const minAmount = parseFloat(tierCheck.rows[0].min_amount);
    if (parseFloat(amount) < minAmount) {
      return res.status(400).json({
        message: `Amount must be at least $${minAmount} for this tier`
      });
    }

    // Check if sponsorship already exists
    const existingCheck = await query(
      'SELECT id FROM hackathon_sponsors WHERE hackathon_id = $1 AND sponsor_id = $2',
      [hackathon_id, sponsor_id]
    );

    if (existingCheck.rows.length > 0) {
      return res.status(400).json({
        message: 'This sponsor is already associated with this hackathon'
      });
    }

    // Check if initiated_by column exists
    let columnExists = false;
    try {
      const columnCheck = await query(
        `SELECT column_name 
         FROM information_schema.columns 
         WHERE table_name = 'hackathon_sponsors' 
         AND column_name = 'initiated_by'`
      );
      columnExists = columnCheck.rows.length > 0;
    } catch (err) {
      console.log('Could not check for initiated_by column, assuming it does not exist');
    }

    // Convert amount to number
    const amountValue = typeof amount === 'string' ? parseFloat(amount) : amount;

    // Create sponsorship (directly approved since organizer added it)
    let result;
    if (columnExists) {
      result = await query(
        `INSERT INTO hackathon_sponsors (hackathon_id, sponsor_id, tier_id, amount, status, initiated_by)
         VALUES ($1, $2, $3, $4, 'approved', 'organizer')
         RETURNING *`,
        [hackathon_id, sponsor_id, tier_id, amountValue]
      );
    } else {
      // Fallback for older schema without initiated_by column
      result = await query(
        `INSERT INTO hackathon_sponsors (hackathon_id, sponsor_id, tier_id, amount, status)
         VALUES ($1, $2, $3, $4, 'approved')
         RETURNING *`,
        [hackathon_id, sponsor_id, tier_id, amountValue]
      );
    }

    res.status(201).json({
      message: 'Sponsor added to hackathon successfully',
      sponsorship: result.rows[0]
    });
  } catch (error) {
    console.error('Add sponsor to hackathon error:', error);
    res.status(500).json({
      message: 'Internal server error adding sponsor to hackathon'
    });
  }
};


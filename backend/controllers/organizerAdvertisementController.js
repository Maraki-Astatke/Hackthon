// controllers/organizerAdvertisementController.js
import { query } from '../config/database.js';

// Get all advertisements for organizer review
export const getAllAdvertisements = async (req, res) => {
  try {
    const { status } = req.query;

    let whereClause = '';
    let queryParams = [];
    let paramIndex = 1;

    if (status) {
      whereClause = `WHERE a.status = $${paramIndex}`;
      queryParams.push(status);
      paramIndex++;
    }

    const result = await query(
      `SELECT 
        a.id,
        a.title,
        a.description,
        a.image_url,
        a.target_url,
        a.ad_type,
        a.placement,
        a.start_date,
        a.end_date,
        a.budget,
        a.status,
        a.created_at,
        a.updated_at,
        sp.company_name,
        sp.logo_url as sponsor_logo,
        u.username as sponsor_username,
        u.email as sponsor_email
       FROM advertisements a
       LEFT JOIN sponsor_company_profiles sp ON a.sponsor_id = sp.sponsor_id
       LEFT JOIN users u ON a.sponsor_id = u.id
       ${whereClause}
       ORDER BY a.created_at DESC`,
      queryParams
    );

    res.json({
      advertisements: result.rows
    });
  } catch (error) {
    console.error('Get all advertisements error:', error);
    res.status(500).json({
      message: 'Internal server error fetching advertisements'
    });
  }
};

// Approve advertisement (change status to active)
export const approveAdvertisement = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if advertisement exists
    const check = await query(
      'SELECT id, status FROM advertisements WHERE id = $1',
      [id]
    );

    if (check.rows.length === 0) {
      return res.status(404).json({
        message: 'Advertisement not found'
      });
    }

    // Update status to active
    const result = await query(
      `UPDATE advertisements 
       SET status = 'active', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    res.json({
      message: 'Advertisement approved successfully',
      advertisement: result.rows[0]
    });
  } catch (error) {
    console.error('Approve advertisement error:', error);
    res.status(500).json({
      message: 'Internal server error approving advertisement'
    });
  }
};

// Reject advertisement (change status to rejected)
export const rejectAdvertisement = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body; // Optional rejection reason

    // Check if advertisement exists
    const check = await query(
      'SELECT id, status FROM advertisements WHERE id = $1',
      [id]
    );

    if (check.rows.length === 0) {
      return res.status(404).json({
        message: 'Advertisement not found'
      });
    }

    // Update status to rejected
    const result = await query(
      `UPDATE advertisements 
       SET status = 'rejected', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    res.json({
      message: 'Advertisement rejected successfully',
      advertisement: result.rows[0]
    });
  } catch (error) {
    console.error('Reject advertisement error:', error);
    res.status(500).json({
      message: 'Internal server error rejecting advertisement'
    });
  }
};

// Get advertisement statistics for organizer
export const getAdvertisementStats = async (req, res) => {
  try {
    const stats = await query(
      `SELECT 
        COUNT(*) FILTER (WHERE status = 'pending') as pending_count,
        COUNT(*) FILTER (WHERE status = 'active') as active_count,
        COUNT(*) FILTER (WHERE status = 'rejected') as rejected_count,
        COUNT(*) FILTER (WHERE status = 'paused') as paused_count,
        COUNT(*) as total_count
       FROM advertisements`
    );

    res.json({
      stats: stats.rows[0]
    });
  } catch (error) {
    console.error('Get advertisement stats error:', error);
    res.status(500).json({
      message: 'Internal server error fetching advertisement statistics'
    });
  }
};


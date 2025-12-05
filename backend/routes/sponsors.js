import express from 'express';
import {
  getStats,
  getMySponsorships,
  requestSponsorship,
  deleteSponsorship,
  getSponsorshipTiers,
  getCompanyProfile,
  updateCompanyProfile,
  uploadCompanyLogo,
  getMyAdvertisements,
  createAdvertisement,
  updateAdvertisement,
  deleteAdvertisement,
  getPublicAdvertisements,
  getParticipants,
  getTeams,
  getSponsoredProjects,
  createConnectionRequest,
  getMyConnectionRequests,
  upload
} from '../controllers/sponsorController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Public route - no authentication required
router.get('/advertisements/public', getPublicAdvertisements);

// All other routes require authentication and sponsor role
router.use(authenticateToken);
router.use(requireRole(['sponsor']));

// Stats
router.get('/stats', getStats);

// Sponsorships
router.get('/sponsorships', getMySponsorships);
router.post('/sponsorships/request', requestSponsorship);
router.delete('/sponsorships/:sponsorshipId', deleteSponsorship);
router.get('/tiers', getSponsorshipTiers);

// Company Profile
router.get('/profile', getCompanyProfile);
router.put('/profile', updateCompanyProfile);
router.post('/profile/logo', upload.single('logo'), uploadCompanyLogo);

// Advertisements
router.get('/advertisements', getMyAdvertisements);
router.post('/advertisements', upload.single('image'), createAdvertisement);
router.put('/advertisements/:id', upload.single('image'), updateAdvertisement);
router.delete('/advertisements/:id', deleteAdvertisement);

// Participants & Teams
router.get('/participants', getParticipants);
router.get('/teams', getTeams);
router.get('/projects', getSponsoredProjects);

// Connection Requests
router.post('/connection-requests', createConnectionRequest);
router.get('/connection-requests', getMyConnectionRequests);

export default router;


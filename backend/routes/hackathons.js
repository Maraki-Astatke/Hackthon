import express from 'express';
import { 
  createHackathon,
  getHackathons,
  getHackathonById,
  updateHackathon,
  deleteHackathon,
  getMyHackathons,
  registerForHackathon,
  getMyRegistrations,
  cancelRegistration,
  getHackathonParticipants,
  publishHackathon,
  unpublishHackathon
} from '../controllers/hackathonController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

// Public routes
router.get('/', getHackathons);
router.get('/:id', getHackathonById);

// All routes below require authentication
router.use(authenticateToken);

// Participant routes
router.post('/register', registerForHackathon);
router.get('/my/registrations', getMyRegistrations);
router.delete('/registrations/:registration_id', cancelRegistration);

// Organizer routes
router.post('/', createHackathon);
router.get('/my/hackathons', getMyHackathons);
router.put('/:id', updateHackathon);
router.delete('/:id', deleteHackathon);
router.get('/:hackathon_id/participants', getHackathonParticipants);
router.patch('/:id/publish', publishHackathon);
router.patch('/:id/unpublish', unpublishHackathon);

export default router;
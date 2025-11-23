import express from 'express';
import {
  createTeam,
  getHackathonTeams,
  getTeamById,
  joinTeam,
  requestToJoin,
  getMyTeams
} from '../controllers/teamController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// Team management routes
router.post('/', createTeam);
router.get('/my-teams', getMyTeams);
router.get('/', getHackathonTeams);
router.get('/:id', getTeamById);
router.post('/:id/join', joinTeam);
router.post('/:id/request', requestToJoin);

export default router;

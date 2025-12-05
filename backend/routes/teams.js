import express from 'express';
import {
  createTeam,
  getHackathonTeams,
  getOrganizerTeams,
  getTeamById,
  joinTeam,
  requestToJoin,
  getMyTeams,
  updateTeam,
  deleteTeam,
  leaveTeam,
  acceptJoinRequest,
  rejectJoinRequest,
  removeTeamMember,
  transferLeadership
} from '../controllers/teamController.js';
import { getTeamResources } from '../controllers/mentorResourceController.js';
import { getTeamConnectionRequests, approveConnectionRequest, declineConnectionRequest } from '../controllers/connectionRequestController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// Team management routes
router.post('/', createTeam);
router.get('/my-teams', getMyTeams);
router.get('/organizer', requireRole(['organizer']), getOrganizerTeams);
router.get('/', getHackathonTeams);
router.get('/:id/resources', getTeamResources);
router.get('/:id', getTeamById);
router.put('/:id', updateTeam);
router.delete('/:id', deleteTeam);
router.post('/:id/join', joinTeam);
router.post('/:id/leave', leaveTeam);
router.post('/:id/request', requestToJoin);
router.post('/:id/transfer-leadership', transferLeadership);
router.post('/:id/requests/:requestId/accept', acceptJoinRequest);
router.post('/:id/requests/:requestId/reject', rejectJoinRequest);
router.delete('/:id/members/:userId', removeTeamMember);

// Connection Requests
router.get('/:id/connection-requests', getTeamConnectionRequests);
router.post('/:id/connection-requests/:requestId/approve', approveConnectionRequest);
router.post('/:id/connection-requests/:requestId/decline', declineConnectionRequest);

export default router;

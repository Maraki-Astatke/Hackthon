import express from 'express';
import {
  getAllMentors,
  getHackathonMentors,
  assignMentorToHackathon,
  removeMentorFromHackathon,
  assignMentorToTeam,
  removeMentorFromTeam,
  getHackathonTeams
} from '../controllers/organizerMentorController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// All routes require organizer role
router.use(requireRole(['organizer']));

// Get all mentors
router.get('/mentors', getAllMentors);

// Get mentors for a hackathon (from hackathon_mentors table)
router.get('/hackathons/:hackathon_id/mentors', getHackathonMentors);

// Assign mentor to hackathon
router.post('/hackathons/assign-mentor', assignMentorToHackathon);

// Remove mentor from hackathon
router.delete('/hackathons/:hackathon_id/mentors/:mentor_id', removeMentorFromHackathon);

// Get teams for a hackathon
router.get('/hackathons/:hackathon_id/teams', getHackathonTeams);

// Assign mentor to team
router.post('/assignments', assignMentorToTeam);

// Remove mentor from team
router.delete('/assignments/:assignment_id', removeMentorFromTeam);

export default router;


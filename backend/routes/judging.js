import express from 'express';
import {
  assignJudgeToProjects,
  getAllJudges,
  getHackathonJudges,
  assignJudgeToHackathon,
  removeJudgeFromHackathon,
  getMyHackathons,
  getMyAssignments,
  submitEvaluation,
  getEvaluationDetails,
  declareConflict,
  getHackathonResults,
  getMyJudgingCriteria,
  getHackathonCriteria,
  createJudgingCriterion,
  updateJudgingCriterion,
  deleteJudgingCriterion,
  getConflicts,
  removeConflictAssignment
} from '../controllers/judgingController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// Organizer-only routes
router.get('/judges', requireRole(['organizer']), getAllJudges);
router.get('/hackathons/:hackathon_id/judges', requireRole(['organizer']), getHackathonJudges);
router.post('/hackathons/assign-judge', requireRole(['organizer']), assignJudgeToHackathon);
router.delete('/hackathons/:hackathon_id/judges/:judge_id', requireRole(['organizer']), removeJudgeFromHackathon);
router.post('/assignments', requireRole(['organizer']), assignJudgeToProjects);
router.get('/hackathons/:hackathon_id/criteria', requireRole(['organizer']), getHackathonCriteria);
router.post('/criteria', requireRole(['organizer']), createJudgingCriterion);
router.put('/criteria/:id', requireRole(['organizer']), updateJudgingCriterion);
router.delete('/criteria/:id', requireRole(['organizer']), deleteJudgingCriterion);
router.get('/conflicts', requireRole(['organizer']), getConflicts);
router.delete('/conflicts/:evaluation_id', requireRole(['organizer']), removeConflictAssignment);

// Judge-only routes
router.get('/my-hackathons', requireRole(['judge']), getMyHackathons);
router.get('/my-assignments', requireRole(['judge']), getMyAssignments);
router.get('/criteria', requireRole(['judge']), getMyJudgingCriteria);
router.post('/evaluations', requireRole(['judge']), submitEvaluation);
router.get('/evaluations/:id', requireRole(['judge']), getEvaluationDetails);
router.post('/conflicts', requireRole(['judge']), declareConflict);

// Public results (can be accessed by anyone)
router.get('/results', getHackathonResults);

export default router;
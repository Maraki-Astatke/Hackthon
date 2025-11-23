import express from 'express';
import {
  assignJudgeToProjects,
  getMyAssignments,
  submitEvaluation,
  getEvaluationDetails,
  declareConflict,
  getHackathonResults
} from '../controllers/judgingController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// Organizer-only routes
router.post('/assignments', requireRole(['organizer']), assignJudgeToProjects);

// Judge-only routes
router.get('/my-assignments', requireRole(['judge']), getMyAssignments);
router.post('/evaluations', requireRole(['judge']), submitEvaluation);
router.get('/evaluations/:id', requireRole(['judge']), getEvaluationDetails);
router.post('/conflicts', requireRole(['judge']), declareConflict);

// Public results (can be accessed by anyone)
router.get('/results', getHackathonResults);

export default router;
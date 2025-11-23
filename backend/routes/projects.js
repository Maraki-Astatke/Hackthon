// src/routes/projects.js
import express from 'express';
import { 
  createProject,
  getHackathonProjects,
  getProjectById,
  updateProject,
  withdrawProject,
  getMyTeamProject
} from '../controllers/projectController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// Project management routes
router.get('/team/project', getMyTeamProject);
router.get('/', getHackathonProjects);
router.get('/:id', getProjectById);
router.post('/', createProject);
router.put('/:id', updateProject);
router.delete('/:id', withdrawProject);

export default router;
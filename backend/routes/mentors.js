import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  getMentorStats,
  getUpcomingSessions,
  getAssignedTeams,
  getMentorAvailability,
  updateMentorAvailability,
  getAllSessions,
  createSession,
  updateSessionStatus,
  updateSession,
  submitFeedback,
  getSessionById,
  getMyHackathons
} from '../controllers/mentorController.js';
import {
  uploadResource,
  getMyResources,
  getResourceRecipients,
  deleteResource
} from '../controllers/mentorResourceController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const resourcesUploadsDir = path.join(__dirname, '..', 'uploads', 'mentor_resources');

// Create uploads directory if it doesn't exist
if (!fs.existsSync(resourcesUploadsDir)) {
  fs.mkdirSync(resourcesUploadsDir, { recursive: true });
}

// Configure multer for resource uploads (PDF and video)
const resourcesStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, resourcesUploadsDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    const base = path.basename(file.originalname, ext).replace(/\s+/g, '-');
    cb(null, `${Date.now()}-${base}${ext}`);
  }
});

const resourcesFileFilter = (req, file, cb) => {
  // Allow PDF and video files
  if (file.mimetype === 'application/pdf' || file.mimetype.startsWith('video/')) {
    cb(null, true);
  } else {
    cb(new Error('Only PDF and video files are allowed'));
  }
};

const resourcesUpload = multer({
  storage: resourcesStorage,
  fileFilter: resourcesFileFilter,
  limits: { fileSize: 100 * 1024 * 1024 } // 100MB limit
});

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// All routes require mentor role
router.use(requireRole(['mentor']));

// Dashboard stats
router.get('/stats', getMentorStats);

// Get assigned hackathons
router.get('/hackathons', getMyHackathons);

// Upcoming sessions
router.get('/sessions/upcoming', getUpcomingSessions);

// All sessions with filters
router.get('/sessions', getAllSessions);

// Session management
router.post('/sessions', createSession);
router.get('/sessions/:id', getSessionById);
router.patch('/sessions/:id/status', updateSessionStatus);
router.put('/sessions/:id', updateSession);

// Feedback
router.post('/feedback', submitFeedback);

// Assigned teams
router.get('/teams', getAssignedTeams);

// Availability
router.get('/availability', getMentorAvailability);
router.put('/availability', updateMentorAvailability);

// Resources
router.post('/resources', (req, res, next) => {
  resourcesUpload.single('file')(req, res, function (err) {
    if (err) {
      return res.status(400).json({
        message: err.message || 'Failed to upload file'
      });
    }
    uploadResource(req, res, next);
  });
});
router.get('/resources', getMyResources);
router.get('/resources/:id/recipients', getResourceRecipients);
router.delete('/resources/:id', deleteResource);

export default router;


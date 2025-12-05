import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  getUserProfile,
  updateProfile,
  changePassword,
  searchUsers,
  getMyProfile,
  uploadProfilePicture,
  proxyImage
} from '../controllers/userController.js';
import { authenticateToken } from '../middleware/auth.js';
import { getParticipantConnectionRequests, approveConnectionRequest, declineConnectionRequest } from '../controllers/connectionRequestController.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.join(__dirname, '..', 'uploads', 'profile_pics');

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    const base = path.basename(file.originalname, ext).replace(/\s+/g, '-');
    cb(null, `${Date.now()}-${base}${ext}`);
  }
});

const fileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image/')) {
    cb(null, true);
  } else {
    cb(new Error('Only image files are allowed'));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }
});

// Public routes
router.get('/search', searchUsers);
router.get('/image/proxy', proxyImage); // Proxy external images (Google, GitHub, etc.)
router.get('/:id', getUserProfile);

// Protected routes (require authentication)
router.use(authenticateToken);

// User management routes
router.get('/profile/me', getMyProfile);
router.put('/profile', updateProfile);
router.put('/password', changePassword);
router.post('/profile/photo', (req, res, next) => {
  upload.single('profile_picture')(req, res, function (err) {
    if (err) {
      return res.status(400).json({
        message: err.message || 'Failed to upload file'
      });
    }
    uploadProfilePicture(req, res, next);
  });
});

// Connection Requests (for participants)
router.get('/connection-requests', getParticipantConnectionRequests);
router.post('/connection-requests/:requestId/approve', approveConnectionRequest);
router.post('/connection-requests/:requestId/decline', declineConnectionRequest);

// Admin-only routes (optional - add later if needed)
// router.get('/', requireRole(['admin']), getAllUsers);
// router.put('/:id/role', requireRole(['admin']), updateUserRole);

export default router;
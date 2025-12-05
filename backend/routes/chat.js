import express from 'express';
import {
  getOrCreateTeamChat,
  getChatMessages,
  sendMessage,
  getChatParticipants,
  getOrCreateSponsorTeamChat,
  getSponsorTeamChatMessages,
  sendSponsorTeamMessage
} from '../controllers/chatController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);

// Team chat routes (internal team chat)
router.get('/teams/:teamId/chat', getOrCreateTeamChat);
router.get('/teams/:teamId/messages', getChatMessages);
router.post('/teams/:teamId/messages', sendMessage);
router.get('/teams/:teamId/participants', getChatParticipants);

// Sponsor-team chat routes (separate from team chat)
router.get('/teams/:teamId/sponsor-chat', getOrCreateSponsorTeamChat);
router.get('/teams/:teamId/sponsor-messages', getSponsorTeamChatMessages);
router.post('/teams/:teamId/sponsor-messages', sendSponsorTeamMessage);

export default router;


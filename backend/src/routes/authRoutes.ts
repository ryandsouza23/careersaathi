import { Router } from 'express';
import * as auth from '../controllers/authController';
import { authenticate } from '../middleware/authenticate';
import { loginLimiter } from '../middleware/rateLimits';
import { validateRequest } from '../middleware/validateRequest';
import { loginBody } from '../validators/schemas';

export const authRoutes = Router();
authRoutes.post('/login', loginLimiter, validateRequest({ body: loginBody }), auth.login);
authRoutes.post('/logout', authenticate, auth.logout);
authRoutes.get('/me', authenticate, auth.me);

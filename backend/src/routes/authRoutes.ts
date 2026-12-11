import { Router } from 'express';
import { z } from 'zod';
import * as auth from '../controllers/authController';
import { authenticate } from '../middleware/authenticate';
import { inviteLimiter, loginLimiter, otpRequestLimiter, otpVerifyLimiter } from '../middleware/rateLimits';
import { validateRequest } from '../middleware/validateRequest';
import { loginBody } from '../validators/schemas';

const challenge = z.object({ challengeId: z.string().min(4).max(80), code: z.string().trim().max(12) });

export const authRoutes = Router();
authRoutes.post('/login', loginLimiter, validateRequest({ body: loginBody }), auth.login);
authRoutes.post('/logout', authenticate, auth.logout);
authRoutes.get('/me', authenticate, auth.me);
// Staff: email → one-time code → (admins) second code.
authRoutes.post(
  '/otp/request',
  otpRequestLimiter,
  validateRequest({ body: z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email address, for example name@school.edu.').max(254) }) }),
  auth.requestOtp,
);
authRoutes.post('/otp/verify', otpVerifyLimiter, validateRequest({ body: challenge }), auth.verifyOtp);
authRoutes.post('/2fa/verify', otpVerifyLimiter, validateRequest({ body: challenge }), auth.verifySecondFactor);

const tokenParam = z.object({ token: z.string().min(6).max(200) });
export const inviteRoutes = Router();
inviteRoutes.get('/:token', inviteLimiter, validateRequest({ params: tokenParam }), auth.getInvite);
inviteRoutes.post(
  '/:token/accept',
  inviteLimiter,
  validateRequest({
    params: tokenParam,
    body: z.object({
      name: z.string().trim().max(120).optional(),
      password: z.string().min(10, 'Use at least 10 characters for your password.').max(200).optional(),
      agree: z.boolean(),
    }),
  }),
  auth.acceptInvite,
);

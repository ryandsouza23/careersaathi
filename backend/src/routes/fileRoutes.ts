/**
 * Signed file transfer (no session needed: the signature in the URL is the permission, and it expires
 * within minutes) and the guardian consent link.
 */
import express, { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/environment';
import { inviteLimiter } from '../middleware/rateLimits';
import { validateRequest } from '../middleware/validateRequest';
import { recordConsentResponse } from '../services/admin/studentsService';
import { readFile, receiveUpload, verifySignature } from '../services/storageService';
import { sendSuccess } from '../utils/apiResponse';

const idParam = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) });

export const fileRoutes = Router();

fileRoutes.put(
  '/uploads/:id',
  express.raw({ type: () => true, limit: `${env.UPLOAD_MAX_MB}mb` }),
  validateRequest({ params: idParam }),
  async (req, res) => {
    verifySignature(String(req.params.id), 'put', req.query.exp, req.query.sig);
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    return sendSuccess(res, await receiveUpload(String(req.params.id), body), 'File uploaded');
  },
);

fileRoutes.get('/files/:id', validateRequest({ params: idParam }), async (req, res) => {
  verifySignature(String(req.params.id), 'get', req.query.exp, req.query.sig);
  const f = await readFile(String(req.params.id));
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${f.name.replace(/[^\w.\-]+/g, '_')}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(f.data);
});

/** The guardian's answer from the consent link they received. */
fileRoutes.post(
  '/consent/:token',
  inviteLimiter,
  validateRequest({
    params: z.object({ token: z.string().min(16).max(200) }),
    body: z.object({ decision: z.enum(['accepted', 'declined']), guardianName: z.string().trim().max(120).optional() }),
  }),
  async (req, res) => sendSuccess(res, await recordConsentResponse(String(req.params.token), req.body), 'Thank you. Your answer has been recorded.'),
);

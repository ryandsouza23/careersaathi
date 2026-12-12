import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { describeReasoningModel, bedrockConfig } from './config/bedrock';
import { allowedOrigins, env } from './config/environment';
import { describeLiveVoiceModel, heyKoalaConfig } from './config/heykoala';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { academicRoutes } from './routes/academicRoutes';
import { adminRoutes } from './routes/adminRoutes';
import { fileRoutes } from './routes/fileRoutes';
import { platformRouter } from './routes/platformRoutes';
import { authRoutes, inviteRoutes } from './routes/authRoutes';
import { careerRoutes } from './routes/careerRoutes';
import { institutionRoutes } from './routes/institutionRoutes';
import { sessionRoutes } from './routes/sessionRoutes';
import { shareRoutes } from './routes/shareRoutes';
import { followUpRoutes } from './routes/followUpRoutes';
import { studentRoutes } from './routes/studentRoutes';
import { voiceRoutes } from './routes/voiceRoutes';
import { sendSuccess } from './utils/apiResponse';
import { logger } from './utils/logger';

/** Removes secrets that travel in query strings (webhook key, WebSocket token) before logging. */
export function redactUrl(url: string | undefined) {
  return (url ?? '').replace(/([?&](?:key|token)=)[^&]*/gi, '$1[redacted]');
}

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind a load balancer: trust one hop. Otherwise trust only proxies on this machine (e.g. the
  // ngrok agent or a dev proxy), so client IPs for rate limits come from X-Forwarded-For correctly.
  app.set('trust proxy', env.TRUST_PROXY ? 1 : 'loopback');

  app.use(
    pinoHttp({
      logger,
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: redactUrl(req.url) }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
    }),
  );
  app.use(helmet());
  const schoolCors = cors({
    origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin.replace(/\/$/, ''))),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  });
  // /api/platform (Raahi Ops) has its own CORS: only the panel's origin, never the school site's.
  app.use((req, res, next) => (req.path.startsWith('/api/platform') ? next() : schoolCors(req, res, next)));
  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) =>
    sendSuccess(res, {
      status: 'ok',
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      voiceProvider: heyKoalaConfig.provider,
      liveVoiceModel: describeLiveVoiceModel(),
      reasoningEngine: describeReasoningModel(),
      mock: {
        voice: heyKoalaConfig.provider === 'mock',
        reasoning: bedrockConfig.provider === 'mock',
      },
    }),
  );

  if (env.PLATFORM_ENABLED) app.use('/api/platform', platformRouter());
  app.use('/api/auth', authRoutes);
  app.use('/api/invites', inviteRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', fileRoutes);
  app.use('/api/institution', institutionRoutes);
  app.use('/api', academicRoutes);
  app.use('/api', voiceRoutes);
  app.use('/api', careerRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/sessions', sessionRoutes);
  app.use('/api/record-shares', shareRoutes);
  app.use('/api/follow-ups', followUpRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

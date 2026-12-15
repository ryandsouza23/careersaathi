import http from 'node:http';
import { createApp } from './app';
import { describeReasoningModel } from './config/bedrock';
import { connectDatabase, disconnectDatabase } from './config/database';
import { allowedOrigins, env, isProduction } from './config/environment';
import { describeLiveVoiceModel, heyKoalaConfig } from './config/heykoala';
import { startFollowUpScheduler, stopFollowUpScheduler } from './services/followUpScheduler';
import { startSyncScheduler, stopSyncScheduler } from './services/admin/integrations/integrationService';
import { startPlatformJobs, stopPlatformJobs } from './services/platform/platformJobs';
import { attachSessionSocket } from './sockets/sessionSocket';
import { logger } from './utils/logger';

async function main() {
  await connectDatabase();
  const app = createApp();
  const server = http.createServer(app);
  attachSessionSocket(server, allowedOrigins);

  server.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        voiceProvider: heyKoalaConfig.provider,
        liveVoiceModel: describeLiveVoiceModel(),
        reasoningEngine: describeReasoningModel(),
      },
      'CareerSaathi API listening',
    );
    if (heyKoalaConfig.provider === 'mock') logger.warn('VOICE_PROVIDER=mock: calls are simulated and no agent joins. Development only.');
    if (heyKoalaConfig.provider === 'heykoala' && !heyKoalaConfig.bedrockTool) {
      logger.warn('HEYKOALA_BEDROCK_TOOL=false: AWS Bedrock is used only after calls, not during them.');
    }
    if (!env.PUBLIC_BACKEND_URL) logger.warn('PUBLIC_BACKEND_URL not set: Hey Koala cannot reach the webhooks.');
    if (env.EMAIL_PROVIDER === 'log' && isProduction) {
      logger.warn('EMAIL_PROVIDER is not set: sign-in codes and invites are not emailed, so staff cannot sign in. Set EMAIL_PROVIDER=brevo.');
    }
    startFollowUpScheduler();
    startSyncScheduler();
    startPlatformJobs();
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    stopFollowUpScheduler();
    stopSyncScheduler();
    stopPlatformJobs();
    server.close();
    await disconnectDatabase().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});

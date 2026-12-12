import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://placeholder-replaced-by-tests',
      JWT_SECRET: 'test-secret-test-secret-test-secret-0123456789',
      FRONTEND_URL: 'http://localhost:5173',
      PUBLIC_BACKEND_URL: 'https://api.careersaathi.test',
      VOICE_PROVIDER: 'heykoala',
      HEYKOALA_API_KEY: 'test-heykoala-key',
      HEYKOALA_BASE_URL: 'https://heykoala.test/api',
      HEYKOALA_WEBHOOK_SECRET: 'test-webhook-secret',
      HEYKOALA_LIVEKIT_URL: 'wss://livekit.test',
      AI_PROVIDER: 'mock',
      SAFETY_END_CALL_DELAY_SECONDS: '0',
      HEYKOALA_ARTIFACTS_PATH: '/test-artifacts',
      HEYKOALA_PHONE_NUMBER: '+91 80000 12345',
      HEYKOALA_OUTBOUND_SIP_TRUNK_ID: 'test-outbound-trunk',
      PLATFORM_ENABLED: 'true',
      PLATFORM_FRONTEND_URL: 'http://ops.test',
    },
  },
});

import { env } from './environment';

/**
 * Hey Koala web-call settings. The base URL and API key come only from the environment:
 * nothing here guesses a provider URL.
 */
export const heyKoalaConfig = {
  provider: env.VOICE_PROVIDER,
  apiKey: env.HEYKOALA_API_KEY,
  baseUrl: env.HEYKOALA_BASE_URL?.replace(/\/$/, ''),
  webhookSecret: env.HEYKOALA_WEBHOOK_SECRET,
  livekitUrl: env.HEYKOALA_LIVEKIT_URL,
  timeoutMs: env.HEYKOALA_REQUEST_TIMEOUT_MS,
  noiseCancellation: {
    enabled: env.HEYKOALA_NOISE_CANCELLATION,
    provider: env.HEYKOALA_NOISE_CANCELLATION_PROVIDER,
    level: env.HEYKOALA_NOISE_CANCELLATION_LEVEL,
  },
  /** LLM the live voice agent uses. Unset = provider default (which is NOT Bedrock). */
  llm:
    env.HEYKOALA_LLM_PROVIDER && env.HEYKOALA_LLM_MODEL
      ? { provider: env.HEYKOALA_LLM_PROVIDER, model: env.HEYKOALA_LLM_MODEL, temperature: env.HEYKOALA_LLM_TEMPERATURE }
      : undefined,
  maxCallDuration: env.HEYKOALA_MAX_CALL_DURATION,
  maxSilenceSeconds: env.HEYKOALA_MAX_SILENCE_SECONDS,
  inactivityTimeout: env.HEYKOALA_INACTIVITY_TIMEOUT,
  inactivityMessage: env.HEYKOALA_INACTIVITY_MESSAGE,
  sessionStartWindowMinutes: env.SESSION_START_WINDOW_MINUTES,
};

export function publicBackendUrl(): string | undefined {
  return env.PUBLIC_BACKEND_URL?.replace(/\/$/, '');
}

/** Webhook URL given to Hey Koala. The shared secret travels as a query parameter we control. */
export function webhookUrl(path: '/api/voice/config' | '/api/voice/events'): string {
  const base = publicBackendUrl() ?? `http://localhost:${env.PORT}`;
  const url = new URL(path, base);
  if (heyKoalaConfig.webhookSecret) url.searchParams.set('key', heyKoalaConfig.webhookSecret);
  return url.toString();
}

/** Plain-language description of which model speaks on the live call. */
export function describeLiveVoiceModel(): string {
  if (heyKoalaConfig.provider === 'mock') return 'mock voice provider (no live agent)';
  if (!heyKoalaConfig.llm) return 'Hey Koala default LLM (not configured; NOT AWS Bedrock)';
  return `${heyKoalaConfig.llm.provider} / ${heyKoalaConfig.llm.model}`;
}

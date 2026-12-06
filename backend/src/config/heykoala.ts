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
  /** LLM the live voice agent uses (Hey Koala does not offer Bedrock models here). */
  llm: { provider: env.HEYKOALA_LLM_PROVIDER, model: env.HEYKOALA_LLM_MODEL, temperature: env.HEYKOALA_LLM_TEMPERATURE },
  stt: env.HEYKOALA_STT,
  tts: env.HEYKOALA_TTS,
  ttsVoice: env.HEYKOALA_TTS_VOICE,
  uninterruptibleGreeting: env.HEYKOALA_UNINTERRUPTIBLE_GREETING,
  bedrockTool: env.HEYKOALA_BEDROCK_TOOL,
  phoneNumber: env.HEYKOALA_PHONE_NUMBER,
  artifactsPath: env.HEYKOALA_ARTIFACTS_PATH,
  sipTrunkId: env.HEYKOALA_SIP_TRUNK_ID,
  /** Outbound follow-up calls (POST /call). */
  outbound: {
    sipTrunkId: env.HEYKOALA_OUTBOUND_SIP_TRUNK_ID ?? env.HEYKOALA_SIP_TRUNK_ID,
    fromNumber: env.HEYKOALA_FROM_NUMBER ?? env.HEYKOALA_PHONE_NUMBER,
    fromNumberAsWritten: env.HEYKOALA_FROM_NUMBER,
    recordingDisclosure: env.HEYKOALA_RECORDING_DISCLOSURE,
  },
  inboundEnabled: env.PHONE_INBOUND_ENABLED,
  phoneCodeTtlSeconds: env.PHONE_CODE_TTL_SECONDS,
  phoneCodeMaxTries: env.PHONE_CODE_MAX_TRIES,
  maxCallDuration: env.HEYKOALA_MAX_CALL_DURATION,
  maxSilenceSeconds: env.HEYKOALA_MAX_SILENCE_SECONDS,
  inactivityTimeout: env.HEYKOALA_INACTIVITY_TIMEOUT,
  inactivityMessage: env.HEYKOALA_INACTIVITY_MESSAGE,
  sessionStartWindowMinutes: env.SESSION_START_WINDOW_MINUTES,
};

export function publicBackendUrl(): string | undefined {
  return env.PUBLIC_BACKEND_URL?.replace(/\/$/, '');
}

/**
 * URL of a tool the live agent may call. `ref` is the session ID, or for a phone call that is not
 * verified yet, the call attempt ID.
 */
export function toolUrl(ref: string, tool: 'career-insight' | 'verify-code' | 'verify-student' | 'schedule-follow-up' | 'report-concern' | 'switch-language' = 'career-insight'): string {
  const base = publicBackendUrl() ?? `http://localhost:${env.PORT}`;
  return new URL(`/api/voice/tools/${encodeURIComponent(ref)}/${tool}`, base).toString();
}

/** Webhook URL given to Hey Koala. The shared secret travels as a query parameter we control. */
export function webhookUrl(path: '/api/voice/config' | '/api/voice/events', extra: Record<string, string> = {}): string {
  const base = publicBackendUrl() ?? `http://localhost:${env.PORT}`;
  const url = new URL(path, base);
  if (heyKoalaConfig.webhookSecret) url.searchParams.set('key', heyKoalaConfig.webhookSecret);
  // Outbound calls carry no metadata, so the session travels in the URL we give Hey Koala.
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
  return url.toString();
}

/** Plain-language description of which model speaks on the live call. */
export function describeLiveVoiceModel(): string {
  if (heyKoalaConfig.provider === 'mock') return 'mock voice provider (no live agent)';
  const tool = heyKoalaConfig.bedrockTool ? ' + career_insight tool on AWS Bedrock' : '';
  return `${heyKoalaConfig.llm.provider} / ${heyKoalaConfig.llm.model}${tool}`;
}

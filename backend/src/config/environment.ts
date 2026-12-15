import 'dotenv/config';
import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  LOG_LEVEL: z.string().default('info'),

  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN_HOURS: z.coerce.number().positive().default(8),
  COOKIE_NAME: z.string().default('cs_session'),
  /** "lax" when frontend and API share a site (dev proxy); "none" for cross-site deployments (requires HTTPS). */
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_SECURE: bool(false),

  /** Comma-separated list of allowed browser origins. */
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  /** Public HTTPS origin of this API, used to build the webhook URLs given to Hey Koala. */
  PUBLIC_BACKEND_URL: optionalString,
  /**
   * How many proxies sit in front of the server, so req.ip is the visitor's own address.
   * false = none; true or 1 = one (Render alone); 2 = Vercel's /api forwarding plus Render.
   */
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v, ctx) => {
      const t = (v ?? '').trim().toLowerCase();
      if (!t || ['false', 'no', 'off', '0'].includes(t)) return 0;
      if (['true', 'yes', 'on'].includes(t)) return 1;
      if (/^[1-5]$/.test(t)) return Number(t);
      ctx.addIssue({ code: 'custom', message: 'TRUST_PROXY must be false, true or a number of proxies (1-5)' });
      return 0;
    }),
  /** Sign-in attempts per address per 15 minutes. A whole class can share one school address. */
  LOGIN_RATE_LIMIT: z.coerce.number().int().positive().default(100),

  // ---- Voice (Hey Koala web call) ----
  VOICE_PROVIDER: z.enum(['heykoala', 'mock']).default('heykoala'),
  HEYKOALA_API_KEY: optionalString,
  HEYKOALA_BASE_URL: optionalString,
  HEYKOALA_WEBHOOK_SECRET: optionalString,
  HEYKOALA_LIVEKIT_URL: optionalString,
  HEYKOALA_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  // Organiser guide: "noise_cancellation: all 3 fields: use as shown" (true / krisp_viva / 75).
  HEYKOALA_NOISE_CANCELLATION: z.string().default('true'),
  HEYKOALA_NOISE_CANCELLATION_PROVIDER: z.string().default('krisp_viva'),
  HEYKOALA_NOISE_CANCELLATION_LEVEL: z.string().default('75'),
  // Live voice model. The guide offers "inference" with openai/gpt-5.4-mini or gemini-3.1-flash-lite.
  HEYKOALA_LLM_PROVIDER: z.string().default('inference'),
  HEYKOALA_LLM_MODEL: z.string().default('openai/gpt-5.4-mini'),
  HEYKOALA_LLM_TEMPERATURE: z.coerce.number().min(0).max(2).default(0.4),
  /** Speech-to-text: sarvam (saaras:v3, Indian English / multilingual) or deepgram (nova-3). */
  HEYKOALA_STT: z.enum(['sarvam', 'deepgram']).default('sarvam'),
  /** Text-to-speech: sarvam (bulbul:v3) or cartesia (sonic-3). */
  HEYKOALA_TTS: z.enum(['sarvam', 'cartesia']).default('sarvam'),
  /** Sarvam speaker name or Cartesia voice id. Empty = the guide's example voice. */
  HEYKOALA_TTS_VOICE: optionalString,
  HEYKOALA_UNINTERRUPTIBLE_GREETING: bool(false),
  /** Phone calls (SIP): the event's number and SIP trunk id. */
  HEYKOALA_PHONE_NUMBER: optionalString,
  HEYKOALA_SIP_TRUNK_ID: optionalString,
  HEYKOALA_DISPATCH_RULE_ID: optionalString,
  /** Outbound calls (POST /call): SIP trunk to ring students from. Falls back to HEYKOALA_SIP_TRUNK_ID. */
  HEYKOALA_OUTBOUND_SIP_TRUNK_ID: optionalString,
  /** Number shown to the student on an outbound call. Falls back to HEYKOALA_PHONE_NUMBER. */
  HEYKOALA_FROM_NUMBER: optionalString,
  /** Hey Koala's "presigned recording + transcript URLs for a room" endpoint (GET ?room_name=). */
  HEYKOALA_ARTIFACTS_PATH: z.string().default('/recordings'),
  /** Telephony provider of the event number, as the inbound API expects (its example: plivo). */
  HEYKOALA_PHONE_PROVIDER: z.string().default('plivo'),
  /** Ask Hey Koala to tell callers the call may be recorded (students should know). */
  HEYKOALA_RECORDING_DISCLOSURE: bool(true),
  /** Answer calls to the event number; callers prove who they are with a one-time code. */
  PHONE_INBOUND_ENABLED: bool(true),
  /** How long the one-time code shown on screen stays valid. */
  PHONE_CODE_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(300),
  /** Wrong codes allowed per phone call before the agent hangs up. */
  PHONE_CODE_MAX_TRIES: z.coerce.number().int().min(1).max(10).default(3),
  /** Give the live agent a tool that answers career questions with AWS Bedrock during the call. */
  HEYKOALA_BEDROCK_TOOL: bool(true),
  HEYKOALA_MAX_CALL_DURATION: z.coerce.number().int().positive().default(480),
  HEYKOALA_MAX_SILENCE_SECONDS: z.coerce.number().int().positive().default(60),
  /** Seconds of silence before the agent checks in (must be below max silence to be useful). 0 disables. */
  HEYKOALA_INACTIVITY_TIMEOUT: z.coerce.number().int().min(0).default(20),
  HEYKOALA_INACTIVITY_MESSAGE: z.string().default('Are you still there? Take your time, I am listening.'),
  /** How long after request-call the agent may still join the room. */
  SESSION_START_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),

  // ---- Follow-ups booked by the agent during a call ----
  FOLLOWUP_ENABLED: bool(true),
  /** Time zone the student speaks in ("Tuesday at 5" means 5 pm here). */
  FOLLOWUP_TIMEZONE: z.string().default('Asia/Kolkata'),
  /** Allowed local hours, [start, end). */
  FOLLOWUP_START_HOUR: z.coerce.number().int().min(0).max(23).default(9),
  FOLLOWUP_END_HOUR: z.coerce.number().int().min(1).max(24).default(21),
  /** Allowed weekdays, 0 = Sunday … 6 = Saturday, comma-separated. */
  FOLLOWUP_DAYS: z.string().default('0,1,2,3,4,5,6'),
  FOLLOWUP_MIN_MINUTES_AHEAD: z.coerce.number().int().min(0).default(60),
  FOLLOWUP_MAX_DAYS_AHEAD: z.coerce.number().int().min(1).default(60),
  /**
   * Ring the student's registered mobile at the booked time (Hey Koala POST /call, checked every
   * minute). Off: the student only gets a reminder on their dashboard.
   */
  FOLLOWUP_AUTO_CALL: bool(false),
  FOLLOWUP_AUTO_CALL_RETRIES: z.coerce.number().int().min(0).max(5).default(1),
  FOLLOWUP_AUTO_CALL_RETRY_MINUTES: z.coerce.number().int().min(1).max(120).default(10),

  // ---- Guardrails ----
  /** After the agent ends a call for repeated misuse, the student waits this long before a new call. 0 = off. */
  SAFETY_MISUSE_COOLDOWN_MINUTES: z.coerce.number().int().min(0).max(1440).default(30),
  /** Abusive or harmful lines (live word check) after which the backend ends a web call itself. 0 = off. */
  SAFETY_MAX_STRIKES: z.coerce.number().int().min(0).max(20).default(4),
  /** Different languages allowed in one call (English + Indian languages). */
  SESSION_MAX_LANGUAGES: z.coerce.number().int().min(1).max(5).default(3),
  /** Seconds the agent gets to say goodbye before the backend ends the call. */
  SAFETY_END_CALL_DELAY_SECONDS: z.coerce.number().min(0).max(30).default(6),

  // ---- Reasoning (AWS Bedrock) ----
  AI_PROVIDER: z.enum(['openrouter', 'bedrock', 'mock']).default('openrouter'),
  OPENROUTER_API_KEY: optionalString,
  OPENROUTER_BASE_URL: z.string().default('https://openrouter.ai/api/v1'),
  OPENROUTER_MODEL: optionalString,
  /** OpenRouter provider routing: only use this upstream provider (no fallbacks). */
  /** Empty = let the key's own routing decide (no provider pin). */
  OPENROUTER_PROVIDER: z.string().default('amazon-bedrock').transform((v) => v.trim()),
  AWS_REGION: optionalString,
  BEDROCK_MODEL_ID: optionalString,
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),

  // ---- Raahi School Admin Portal ----
  /**
   * Development and tests only: this 6-digit code is accepted for staff sign-in codes, so the demo
   * flow works without an email provider. Refused in production.
   */
  RAAHI_DEMO_OTP: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined))
    .refine((v) => v === undefined || /^\d{6}$/.test(v), 'RAAHI_DEMO_OTP must be 6 digits'),
  /** Where uploaded files are kept (local disk for now). Relative paths are from the backend folder. */
  STORAGE_DIR: z.string().default('./storage'),
  UPLOAD_MAX_MB: z.coerce.number().positive().max(50).default(10),
  /**
   * 32-byte key (base64 or 64 hex characters) that encrypts integration credentials at rest.
   * Required in production; development derives one from JWT_SECRET.
   */
  DATA_ENCRYPTION_KEY: optionalString,
  /**
   * Email: "log" writes messages to the server log instead of sending them (development);
   * "brevo" sends them through Brevo. SMS and WhatsApp are still logged only.
   */
  EMAIL_PROVIDER: z.enum(['log', 'brevo']).default('log'),
  BREVO_API_KEY: optionalString,
  /** Sender address, verified in the Brevo account. */
  EMAIL_FROM: z.string().email('EMAIL_FROM must be an email address').optional(),
  EMAIL_FROM_NAME: z.string().default('Mimitra'),
  /** Runs scheduled school-system syncs in this process. */
  SYNC_SCHEDULER_ENABLED: bool(true),

  // ---- Raahi company admin panel (Raahi Ops) ----
  /** Mounts /api/platform. Off by default: the routes then do not exist at all (404). */
  PLATFORM_ENABLED: bool(false),
  /** The panel's own unlisted origin (CORS for /api/platform allows only this). */
  PLATFORM_FRONTEND_URL: z.string().default('http://localhost:5174'),
  /** Comma-separated client IPs allowed to reach /api/platform. Empty = no IP restriction. */
  PLATFORM_ALLOWED_IPS: optionalString,
  PLATFORM_SESSION_HOURS: z.coerce.number().positive().max(24).default(8),
  PLATFORM_IDLE_MINUTES: z.coerce.number().positive().max(240).default(30),
  /** Raahi's own state for GST (CGST+SGST inside it, IGST outside). Default for company settings. */
  COMPANY_STATE: z.string().default('Karnataka'),
  /** Total storage shown on the health page, in GB. */
  PLATFORM_STORAGE_GB: z.coerce.number().positive().default(100),

  // ---- Seed ----
  DEMO_STUDENT_MOBILE: optionalString,
  SEED_DEMO_PASSWORD: optionalString,
});

export type Env = z.infer<typeof schema>;

/** Variables where an empty value is meaningful and must not fall back to the default. */
const EMPTY_IS_MEANINGFUL = new Set(['OPENROUTER_PROVIDER']);

function load(): Env {
  // Treat `NAME=` (empty) like an unset variable, so defaults apply.
  const raw = Object.fromEntries(
    Object.entries(process.env).filter(([k, v]) => EMPTY_IS_MEANINGFUL.has(k) || (v !== undefined && v.trim() !== '')),
  );
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;

  if (env.EMAIL_PROVIDER === 'brevo' && (!env.BREVO_API_KEY || !env.EMAIL_FROM)) {
    throw new Error('Invalid environment configuration:\n  - EMAIL_PROVIDER=brevo needs BREVO_API_KEY and EMAIL_FROM');
  }

  if (env.NODE_ENV === 'production') {
    const problems: string[] = [];
    if (env.VOICE_PROVIDER === 'mock') problems.push('VOICE_PROVIDER=mock is not allowed in production');
    if (env.AI_PROVIDER === 'mock') problems.push('AI_PROVIDER=mock is not allowed in production');
    if (env.AI_PROVIDER === 'bedrock' && (!env.AWS_REGION || !env.BEDROCK_MODEL_ID)) problems.push('AI_PROVIDER=bedrock needs AWS_REGION and BEDROCK_MODEL_ID');
    if (env.AI_PROVIDER === 'openrouter' && !env.OPENROUTER_API_KEY) problems.push('AI_PROVIDER=openrouter needs OPENROUTER_API_KEY');
    if (!env.HEYKOALA_WEBHOOK_SECRET) problems.push('HEYKOALA_WEBHOOK_SECRET is required in production');
    if (!env.PUBLIC_BACKEND_URL?.startsWith('https://')) problems.push('PUBLIC_BACKEND_URL must be an https:// URL in production');
    if (env.RAAHI_DEMO_OTP) problems.push('RAAHI_DEMO_OTP must not be set in production');
    if (!env.DATA_ENCRYPTION_KEY) problems.push('DATA_ENCRYPTION_KEY is required in production');
    if (problems.length) throw new Error(`Invalid production configuration:\n  - ${problems.join('\n  - ')}`);
  }
  return env;
}

export const env = load();

export const allowedOrigins = env.FRONTEND_URL.split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

export const isTest = env.NODE_ENV === 'test';
export const isProduction = env.NODE_ENV === 'production';

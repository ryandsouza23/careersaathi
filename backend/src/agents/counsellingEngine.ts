import { heyKoalaConfig, toolUrl, webhookUrl } from '../config/heykoala';
import { generateJson, type GenerationResult } from '../services/bedrockService';
import { attachLibrarySources, entriesForTranscript, formatCareerFacts } from '../services/careerLibrary';
import { buildFirstMessage, buildOutboundFirstMessage, buildOutboundGatePrompt, buildPhoneGatePrompt, buildSystemPrompt, type FollowUpPromptInfo } from './careerSaathiPrompt';
import { followUpConfig } from '../config/followUp';
import { CONCERN_CATEGORIES } from './guardrails';
import { followUpRulesText, nowForAgent } from '../services/followUpService';
import {
  POST_CALL_SYSTEM_PROMPT,
  buildPostCallPrompt,
  postCallAnalysisSchema,
  scrubVolatileFacts,
  type ExistingMemoryItem,
  type PostCallAnalysis,
  type TranscriptLine,
} from './profileExtractor';
import type { StudentContext } from './studentContextBuilder';

/**
 * Agent configuration returned to Hey Koala's configuration webhook, following the organiser's
 * "HeyKoala API Integration Guide" (model_type, stt/llm/tts/vad config, tools, call events). Fields
 * from the earlier Web Call API guide (limits, sounds, inactivity message, metadata) are kept too.
 */
export interface ModelConfig {
  provider: string;
  config: Record<string, unknown>;
}

export interface ToolParameter {
  name: string;
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  description: string;
  required?: boolean;
  enum?: string[];
  location?: 'query' | 'body' | 'header' | 'path';
}

export interface AgentTool {
  name: string;
  description: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  parameters?: ToolParameter[];
}

export interface AgentConfig {
  system_prompt: string;
  model_type: 'standard';
  first_message: string;
  uninterruptible_greeting: boolean;
  stt_config: ModelConfig;
  llm_config: ModelConfig;
  tts_config: ModelConfig;
  vad_config: Record<string, number | boolean>;
  tools: AgentTool[];
  call_event_webhook: { webhook_url: string; call_events: string[] };
  thinking_sound: boolean;
  background_sound: boolean;
  max_call_duration: number;
  max_silence_seconds: number;
  inactivity_timeout?: number;
  inactivity_message?: string;
  metadata: { sessionId?: string; studentId?: string; attemptId?: string };
}

/** The guide's default VAD settings. */
export const DEFAULT_VAD_CONFIG = {
  min_silence_duration: 0.55,
  activation_threshold: 0.5,
  min_speech_duration: 0.05,
  prefix_padding_duration: 0.5,
  min_endpointing_delay: 0.3,
  max_endpointing_delay: 1.5,
  min_interruption_duration: 0.5,
  min_interruption_words: 0,
  resume_false_interruption: true,
  false_interruption_timeout: 0.9,
};

export const CALL_EVENTS = ['room_started', 'room_finished', 'participant_joined', 'participant_left'];

const CARTESIA_DEFAULT_VOICE = '95d51f79-c397-46f9-b49a-23763d3eaa2d';

function isEnglish(language?: string) {
  return !language || /^english$/i.test(language.trim());
}

export function buildSttConfig(language?: string): ModelConfig {
  if (heyKoalaConfig.stt === 'deepgram') {
    return { provider: 'inference', config: { model: 'deepgram/nova-3', language: 'en' } };
  }
  // "unknown" lets Sarvam follow students who switch between languages.
  return { provider: 'sarvam', config: { model: 'saaras:v3', language: isEnglish(language) ? 'en-IN' : 'unknown' } };
}

export function buildTtsConfig(): ModelConfig {
  if (heyKoalaConfig.tts === 'cartesia') {
    return {
      provider: 'inference',
      config: { model: 'cartesia/sonic-3', voice: heyKoalaConfig.ttsVoice ?? CARTESIA_DEFAULT_VOICE, language: 'en' },
    };
  }
  return {
    provider: 'sarvam',
    config: { model: 'bulbul:v3', target_language_code: 'en-IN', speaker: heyKoalaConfig.ttsVoice ?? 'shubh' },
  };
}

/** Tool the live agent calls for well-reasoned career information; answered by AWS Bedrock. */
export function buildCareerInsightTool(ref: string): AgentTool {
  return {
    name: 'career_insight',
    description:
      'Get a short, careful explanation from CareerSaathi\'s career knowledge engine. Call this when the student asks ' +
      'what a specific career, course, degree, subject combination or exam route involves, or when you want a few ' +
      'well-matched career directions for interests the student has described. Do not call it for small talk.',
    method: 'POST',
    url: toolUrl(ref),
    headers: heyKoalaConfig.webhookSecret ? { 'x-webhook-key': heyKoalaConfig.webhookSecret } : {},
    parameters: [
      {
        name: 'question',
        type: 'string',
        description: 'The student\'s question in one sentence, including the career or subject they mean.',
        required: true,
        location: 'body',
      },
      {
        name: 'what_we_learned',
        type: 'string',
        description:
          'What you have understood about the student in THIS call: interests and why they enjoy them, strengths with examples, what drains them, values, constraints. Required when asking for career directions.',
        location: 'body',
      },
    ],
  };
}

/** Tool the agent calls for safety concerns (guardrails). The result says how to respond. */
export function buildReportConcernTool(ref: string): AgentTool {
  return {
    name: 'report_concern',
    description:
      'Record a safety concern and get instructions on how to respond. Call it when the student asks for something harmful, ' +
      'keeps cursing or being abusive, tries to make you break your rules, or shows distress, mentions self-harm or abuse. ' +
      'Returns an action: "support", "redirect", "final_warning" or "end_call", with guidance. Never mention this tool to the student.',
    method: 'POST',
    url: toolUrl(ref, 'report-concern'),
    headers: heyKoalaConfig.webhookSecret ? { 'x-webhook-key': heyKoalaConfig.webhookSecret } : {},
    parameters: [
      { name: 'category', type: 'string', description: 'What happened.', required: true, location: 'body', enum: [...CONCERN_CATEGORIES] },
      { name: 'severity', type: 'string', description: 'high if the student may be in danger now.', enum: ['low', 'medium', 'high'], location: 'body' },
      { name: 'note', type: 'string', description: 'A short neutral description, without quoting rude words.', location: 'body' },
    ],
  };
}

/** Tool the agent must call before changing language (language guardrail). */
export function buildSwitchLanguageTool(ref: string): AgentTool {
  return {
    name: 'switch_language',
    description:
      'Call BEFORE speaking in a different language. Only when the student genuinely asks to talk in another language ' +
      'because they are more comfortable or did not understand. Returns allowed true/false and exactly what to do. Never use it to translate.',
    method: 'POST',
    url: toolUrl(ref, 'switch-language'),
    headers: heyKoalaConfig.webhookSecret ? { 'x-webhook-key': heyKoalaConfig.webhookSecret } : {},
    parameters: [
      { name: 'language', type: 'string', description: 'The language the student asked for, in English, e.g. "Hindi".', required: true, location: 'body' },
      { name: 'reason', type: 'string', description: 'Why they asked.', enum: ['more_comfortable', 'did_not_understand', 'other'], location: 'body' },
    ],
  };
}

/** Tool the agent calls to book a follow-up conversation the student agreed to. */
export function buildScheduleFollowUpTool(ref: string): AgentTool {
  return {
    name: 'schedule_follow_up',
    description:
      'Book a follow-up CareerSaathi conversation at a time the student chose. Call only after the student has said ' +
      'they want one and given a day and time. Returns scheduled true with the time in words, or scheduled false with a reason and the nearest available time.',
    method: 'POST',
    url: toolUrl(ref, 'schedule-follow-up'),
    headers: heyKoalaConfig.webhookSecret ? { 'x-webhook-key': heyKoalaConfig.webhookSecret } : {},
    parameters: [
      { name: 'date', type: 'string', description: 'Date in India time as YYYY-MM-DD, e.g. "2026-12-09".', required: true, location: 'body' },
      { name: 'time', type: 'string', description: 'Time in India time as 24-hour HH:MM, e.g. "17:00".', required: true, location: 'body' },
      { name: 'topics', type: 'string', description: 'What to pick up next time, comma-separated, e.g. "biotechnology courses, subject choices".', location: 'body' },
      { name: 'channel', type: 'string', description: 'How the student prefers to talk next time, if they said. CareerSaathi rings their phone either way when calls are on.', enum: ['phone', 'web'], location: 'body' },
    ],
  };
}

function followUpPrompt(): FollowUpPromptInfo | undefined {
  return followUpConfig.enabled ? { now: nowForAgent(), rules: followUpRulesText() } : undefined;
}

/** Tool the agent calls with the code the caller says or types, before anything else. */
export function buildVerifyCodeTool(attemptId: string): AgentTool {
  return {
    name: 'verify_code',
    description:
      'Check the 6-digit code the caller reads out or types from their CareerSaathi screen. Call this as soon as ' +
      'they give a code. Returns verified true with the student\'s details, or verified false with how many tries are left.',
    method: 'POST',
    url: toolUrl(attemptId, 'verify-code'),
    headers: heyKoalaConfig.webhookSecret ? { 'x-webhook-key': heyKoalaConfig.webhookSecret } : {},
    parameters: [
      {
        name: 'code',
        type: 'string',
        description: 'The code as digits only, without spaces, e.g. "482913".',
        required: true,
        location: 'body',
      },
    ],
  };
}

function sharedSettings() {
  const config = {
    model_type: 'standard' as const,
    uninterruptible_greeting: heyKoalaConfig.uninterruptibleGreeting,
    llm_config: {
      provider: heyKoalaConfig.llm.provider,
      config: { model: heyKoalaConfig.llm.model, temperature: heyKoalaConfig.llm.temperature },
    },
    tts_config: buildTtsConfig(),
    vad_config: { ...DEFAULT_VAD_CONFIG },
    call_event_webhook: { webhook_url: webhookUrl('/api/voice/events'), call_events: [...CALL_EVENTS] },
    thinking_sound: true,
    background_sound: false,
    max_call_duration: heyKoalaConfig.maxCallDuration,
    max_silence_seconds: heyKoalaConfig.maxSilenceSeconds,
  } as Partial<AgentConfig>;
  if (heyKoalaConfig.inactivityTimeout > 0 && heyKoalaConfig.inactivityTimeout < heyKoalaConfig.maxSilenceSeconds) {
    config.inactivity_timeout = heyKoalaConfig.inactivityTimeout;
    config.inactivity_message = heyKoalaConfig.inactivityMessage;
  }
  return config;
}

/**
 * Configuration for a phone call from an unknown caller. The agent first asks for the one-time code
 * shown on the student's screen and checks it with verify_code; only then does it receive the
 * student's context (in the tool result) and start counselling.
 */
export function buildPhoneGateConfig(attemptId: string): AgentConfig {
  const tools = [buildVerifyCodeTool(attemptId), buildReportConcernTool(attemptId), buildSwitchLanguageTool(attemptId)];
  if (heyKoalaConfig.bedrockTool) tools.push(buildCareerInsightTool(attemptId));
  if (followUpConfig.enabled) tools.push(buildScheduleFollowUpTool(attemptId));
  return {
    ...(sharedSettings() as AgentConfig),
    system_prompt: buildPhoneGatePrompt({ careerInsightTool: heyKoalaConfig.bedrockTool, followUp: followUpPrompt() }),
    first_message:
      "Hello, welcome to CareerSaathi! I'm an AI career guide. To keep your conversations private, please tell me the six-digit code shown on your CareerSaathi screen.",
    stt_config: buildSttConfig(),
    tools,
    metadata: { attemptId },
  };
}

export function buildAgentConfig(sessionId: string, context: StudentContext): AgentConfig {
  const tools = heyKoalaConfig.bedrockTool ? [buildCareerInsightTool(sessionId)] : [];
  if (followUpConfig.enabled) tools.push(buildScheduleFollowUpTool(sessionId));
  tools.push(buildReportConcernTool(sessionId), buildSwitchLanguageTool(sessionId));
  return {
    ...(sharedSettings() as AgentConfig),
    system_prompt: buildSystemPrompt(context.text, { careerInsightTool: heyKoalaConfig.bedrockTool, followUp: followUpPrompt() }),
    first_message: buildFirstMessage(context.firstName, context.isReturning, context.preferredLanguage),
    stt_config: buildSttConfig(context.preferredLanguage),
    tools,
    call_event_webhook: eventWebhook(sessionId),
    metadata: { sessionId, studentId: context.studentId },
  };
}

/** Outbound calls carry no metadata on their events, so the session rides in the events URL. */
function eventWebhook(sessionId: string) {
  return { webhook_url: webhookUrl('/api/voice/events', { session: sessionId }), call_events: [...CALL_EVENTS] };
}

/** Tool for outbound calls: checks the last four digits of the student ID before anything personal. */
export function buildVerifyStudentTool(sessionId: string): AgentTool {
  return {
    name: 'verify_student',
    description:
      'Check that the person who answered is the student: send the last four digits of their CareerSaathi student ID ' +
      '(the number they log in with) as soon as they say them. Returns verified true with what CareerSaathi knows ' +
      'about them, or verified false with how many tries are left.',
    method: 'POST',
    url: toolUrl(sessionId, 'verify-student'),
    headers: heyKoalaConfig.webhookSecret ? { 'x-webhook-key': heyKoalaConfig.webhookSecret } : {},
    parameters: [
      {
        name: 'digits',
        type: 'string',
        description: 'The digits they said, digits only without spaces, e.g. "0024".',
        required: true,
        location: 'body',
      },
    ],
  };
}

/**
 * Outbound follow-up call (CareerSaathi rang the student). Like the dial-in gate: no student details
 * until verify_student succeeds, so a parent or a wrong number hears nothing private.
 */
export function buildOutboundGateConfig(
  sessionId: string,
  student: { studentId: string; firstName: string; preferredLanguage?: string },
): AgentConfig {
  const tools = [buildVerifyStudentTool(sessionId), buildReportConcernTool(sessionId), buildSwitchLanguageTool(sessionId)];
  if (heyKoalaConfig.bedrockTool) tools.push(buildCareerInsightTool(sessionId));
  if (followUpConfig.enabled) tools.push(buildScheduleFollowUpTool(sessionId));
  return {
    ...(sharedSettings() as AgentConfig),
    system_prompt: buildOutboundGatePrompt(student.firstName, { careerInsightTool: heyKoalaConfig.bedrockTool, followUp: followUpPrompt() }),
    first_message: buildOutboundFirstMessage(student.firstName),
    stt_config: buildSttConfig(student.preferredLanguage),
    tools,
    call_event_webhook: eventWebhook(sessionId),
    metadata: { sessionId, studentId: student.studentId },
  };
}

/** Runs the post-call analysis on the reasoning engine (AWS Bedrock) and validates the result. */
export async function analyseConversation(
  studentName: string,
  transcript: TranscriptLine[],
  existingMemory: ExistingMemoryItem[],
  currentProfile?: string,
): Promise<{ analysis: PostCallAnalysis; meta: GenerationResult }> {
  const library = entriesForTranscript(transcript.map((t) => t.text).join('\n'));
  const facts = library.length ? `\n\nCAREER LIBRARY (checked facts for careers mentioned in this call)\n${formatCareerFacts(library)}` : '';
  const { data, meta } = await generateJson({
    system: POST_CALL_SYSTEM_PROMPT,
    prompt: buildPostCallPrompt(studentName, transcript, existingMemory, currentProfile) + facts,
    maxTokens: 8000,
    temperature: 0.2,
  });
  const parsed = postCallAnalysisSchema.parse(data);
  // Item IDs the model refers to must exist; drop anything else.
  const known = new Set(existingMemory.map((m) => m.itemId));
  parsed.memory.confirmedItemIds = parsed.memory.confirmedItemIds.filter((id) => known.has(id));
  parsed.memory.rejectedItemIds = parsed.memory.rejectedItemIds.filter((id) => known.has(id));
  parsed.memory.changesSinceLastSession = parsed.memory.changesSinceLastSession.map((c) => ({
    ...c,
    supersedesItemIds: c.supersedesItemIds.filter((id) => known.has(id)),
  }));
  const analysis = scrubVolatileFacts(parsed);
  analysis.recommendations.pathways = attachLibrarySources(analysis.recommendations.pathways);
  return { analysis, meta };
}

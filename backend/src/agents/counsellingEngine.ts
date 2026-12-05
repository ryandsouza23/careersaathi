import { heyKoalaConfig, webhookUrl } from '../config/heykoala';
import { generateJson, type GenerationResult } from '../services/bedrockService';
import { buildFirstMessage, buildSystemPrompt } from './careerSaathiPrompt';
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
 * Agent configuration returned to Hey Koala's configuration webhook.
 * Only fields documented in the Web Call API guide are used. stt_config / tts_config are omitted so
 * the provider defaults (AssemblyAI / Cartesia) apply. llm_config is sent only when configured.
 */
export interface AgentConfig {
  system_prompt: string;
  first_message: string;
  llm_config?: { provider: string; config: { model: string; temperature: number } };
  thinking_sound: boolean;
  background_sound: boolean;
  max_call_duration: number;
  max_silence_seconds: number;
  inactivity_timeout?: number;
  inactivity_message?: string;
  call_event_webhook: { webhook_url: string };
  metadata: { sessionId: string; studentId: string };
}

export function buildAgentConfig(sessionId: string, context: StudentContext): AgentConfig {
  const config: AgentConfig = {
    system_prompt: buildSystemPrompt(context.text),
    first_message: buildFirstMessage(context.firstName, context.isReturning, context.preferredLanguage),
    thinking_sound: true,
    background_sound: false,
    max_call_duration: heyKoalaConfig.maxCallDuration,
    max_silence_seconds: heyKoalaConfig.maxSilenceSeconds,
    call_event_webhook: { webhook_url: webhookUrl('/api/voice/events') },
    metadata: { sessionId, studentId: context.studentId },
  };
  if (heyKoalaConfig.inactivityTimeout > 0 && heyKoalaConfig.inactivityTimeout < heyKoalaConfig.maxSilenceSeconds) {
    config.inactivity_timeout = heyKoalaConfig.inactivityTimeout;
    config.inactivity_message = heyKoalaConfig.inactivityMessage;
  }
  if (heyKoalaConfig.llm) {
    config.llm_config = {
      provider: heyKoalaConfig.llm.provider,
      config: { model: heyKoalaConfig.llm.model, temperature: heyKoalaConfig.llm.temperature },
    };
  }
  return config;
}

/** Runs the post-call analysis on the reasoning engine (AWS Bedrock) and validates the result. */
export async function analyseConversation(
  studentName: string,
  transcript: TranscriptLine[],
  existingMemory: ExistingMemoryItem[],
): Promise<{ analysis: PostCallAnalysis; meta: GenerationResult }> {
  const { data, meta } = await generateJson({
    system: POST_CALL_SYSTEM_PROMPT,
    prompt: buildPostCallPrompt(studentName, transcript, existingMemory),
    maxTokens: 3000,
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
  return { analysis: scrubVolatileFacts(parsed), meta };
}

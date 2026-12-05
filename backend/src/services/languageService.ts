import { env } from '../config/environment';
import { CounsellingSessionModel, SafetyEventModel } from '../models';
import { emitSessionEvent } from '../sockets/sessionSocket';
import { recordSafetyEvent } from './safetyService';

/**
 * Language guardrail. The agent must call switch_language before changing language; this keeps a
 * session to English plus Indian languages, at most SESSION_MAX_LANGUAGES of them, and stops
 * "switch again!" games and translator use.
 */

/** Canonical name → spellings students and the model may use. */
const LANGUAGES: Record<string, string[]> = {
  English: ['english', 'angrezi', 'अंग्रेज़ी', 'अंग्रेजी'],
  Hindi: ['hindi', 'hinglish', 'हिंदी', 'हिन्दी'],
  Kannada: ['kannada', 'ಕನ್ನಡ'],
  Tamil: ['tamil', 'தமிழ்'],
  Telugu: ['telugu', 'తెలుగు'],
  Malayalam: ['malayalam', 'മലയാളം'],
  Marathi: ['marathi', 'मराठी'],
  Bengali: ['bengali', 'bangla', 'বাংলা'],
  Gujarati: ['gujarati', 'ગુજરાતી'],
  Punjabi: ['punjabi', 'ਪੰਜਾਬੀ'],
  Odia: ['odia', 'oriya', 'ଓଡ଼ିଆ'],
  Urdu: ['urdu', 'اردو'],
  Assamese: ['assamese', 'অসমীয়া'],
  Konkani: ['konkani', 'कोंकणी'],
};

export function canonicalLanguage(input: unknown): string | null {
  const v = String(input ?? '').trim().toLowerCase();
  if (!v) return null;
  for (const [name, aliases] of Object.entries(LANGUAGES)) if (aliases.some((a) => v === a || v.startsWith(`${a} `))) return name;
  return null;
}

export const SUPPORTED_LANGUAGES = Object.keys(LANGUAGES);

function startLanguage(preferred?: string | null) {
  return canonicalLanguage(preferred) ?? 'English';
}

/** The agent's switch_language tool. */
export async function requestLanguageSwitch(sessionId: string, body: { language?: unknown; reason?: unknown }) {
  const session = await CounsellingSessionModel.findOne({ sessionId });
  if (!session) return { allowed: false, guidance: 'Continue in the current language.' };
  const max = env.SESSION_MAX_LANGUAGES;
  const used = session.languagesUsed?.length ? [...session.languagesUsed] : [startLanguage(session.studentLanguage)];
  const current = session.currentLanguage ?? used[used.length - 1];
  const wanted = canonicalLanguage(body.language);
  const refuse = async (guidance: string, reasonCode: string) => {
    session.languageRefusals = (session.languageRefusals ?? 0) + 1;
    session.languagesUsed = used;
    session.currentLanguage = current;
    await session.save();
    // A note for the school after repeated attempts (never counted as a strike towards ending the call).
    if (session.languageRefusals === 2 && !(await SafetyEventModel.exists({ sessionId, note: /language/ }))) {
      await recordSafetyEvent({ sessionId, category: 'other', severity: 'low', source: 'agent', note: 'Kept asking to switch languages or use CareerSaathi as a translator.' });
    }
    return { allowed: false, reason: reasonCode, current_language: current, languages_used: used, guidance };
  };

  if (!wanted) {
    return refuse(
      `Do not switch. Kindly say you can talk in English or Indian languages, and that you are a career guide, not a translator. Continue in ${current} and ask a question about their future.`,
      'unsupported_language',
    );
  }
  if (wanted === current) return { allowed: true, current_language: current, languages_used: used, guidance: `Continue in ${current}.` };

  const switches = (session.languageSwitches ?? 0) + 1;
  if (switches > max + 1) {
    return refuse(
      `Do not switch again. Say kindly: "Let's stick to ${current} now so we can focus on you." Then ask a question about their future.`,
      'too_many_switches',
    );
  }
  if (!used.includes(wanted) && used.length >= max) {
    return refuse(
      `Do not switch. Say kindly that we can use up to ${max} languages in one conversation (${used.join(', ')}), so you'll continue in ${current}. Then ask a question about their future.`,
      'too_many_languages',
    );
  }

  if (!used.includes(wanted)) used.push(wanted);
  session.languagesUsed = used;
  session.currentLanguage = wanted;
  session.languageSwitches = switches;
  await session.save();
  emitSessionEvent(sessionId, 'call_status', { status: session.callStatus, language: wanted });
  return {
    allowed: true,
    current_language: wanted,
    languages_used: used,
    guidance: `Continue the conversation in ${wanted}. Keep the same topic; do not translate earlier messages.`,
  };
}

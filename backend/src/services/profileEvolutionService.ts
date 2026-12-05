import type { PostCallAnalysis } from '../agents/profileExtractor';
import { StudentInterestModel, type StudentDoc, type StudentInterest } from '../models';

/**
 * The student's profile as it evolves through calls. The questionnaire answers are never edited:
 * changes the student states in calls are layered on top, so the UI can show what was said at first,
 * what is new, and what no longer applies.
 */
export const PROFILE_FIELDS = ['interests', 'favoriteSubjects', 'difficultSubjects', 'curiousCareers'] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export const FIELD_LABELS: Record<ProfileField, string> = {
  interests: 'Interests',
  favoriteSubjects: 'Favourite subjects',
  difficultSubjects: 'Subjects found hard',
  curiousCareers: 'Careers curious about',
};

export interface EvolutionItem {
  value: string;
  /** Where it first came from. */
  origin: 'questionnaire' | 'conversation';
  status: 'current' | 'removed';
  sessionId?: string;
  changedAt?: string;
  reason?: string;
}

type InterestLike = Partial<StudentInterest> | null | undefined;

const key = (v: string) => v.trim().toLowerCase();

function baseline(doc: InterestLike, field: ProfileField): string[] {
  if (!doc) return [];
  if (field === 'interests') return doc.interests?.length ? doc.interests : doc.hobbies ?? [];
  return (doc[field] as string[] | undefined) ?? [];
}

/** Per field: every item with where it came from and whether it still applies. */
export function buildEvolution(doc: InterestLike): Record<ProfileField, EvolutionItem[]> {
  const out = {} as Record<ProfileField, EvolutionItem[]>;
  const updates = [...((doc?.conversationUpdates as any[]) ?? [])].sort((a, b) => +new Date(a.at) - +new Date(b.at));
  for (const field of PROFILE_FIELDS) {
    const items = new Map<string, EvolutionItem>();
    for (const v of baseline(doc, field)) if (v?.trim()) items.set(key(v), { value: v.trim(), origin: 'questionnaire', status: 'current' });
    for (const u of updates.filter((x) => x.field === field)) {
      const k = key(u.value);
      const at = u.at ? new Date(u.at).toISOString() : undefined;
      const existing = items.get(k);
      if (u.change === 'added') {
        if (existing) Object.assign(existing, { status: 'current', changedAt: at, sessionId: u.sessionId, reason: u.reason ?? existing.reason });
        else items.set(k, { value: u.value, origin: 'conversation', status: 'current', sessionId: u.sessionId, changedAt: at, reason: u.reason });
      } else if (existing) {
        Object.assign(existing, { status: 'removed', changedAt: at, sessionId: u.sessionId, reason: u.reason });
      }
    }
    const list = [...items.values()];
    const rank = (i: EvolutionItem) => (i.status === 'removed' ? 2 : i.origin === 'questionnaire' ? 0 : 1);
    out[field] = list.sort((a, b) => rank(a) - rank(b));
  }
  return out;
}

/** What currently applies, per field (questionnaire answers plus call changes). */
export function currentLists(doc: InterestLike): Record<ProfileField, string[]> {
  const evo = buildEvolution(doc);
  return Object.fromEntries(
    PROFILE_FIELDS.map((f) => [f, evo[f].filter((i) => i.status === 'current').map((i) => i.value)]),
  ) as Record<ProfileField, string[]>;
}

export function serializeFocusAreas(doc: InterestLike) {
  return ((doc?.focusAreas as any[]) ?? []).map((f) => ({
    area: f.area,
    why: f.why ?? undefined,
    sessionId: f.sessionId ?? undefined,
    at: f.at ? new Date(f.at).toISOString() : undefined,
  }));
}

/** Short text block for the post-call analysis prompt. */
export function describeCurrentProfile(doc: InterestLike): string {
  const cur = currentLists(doc);
  const lines = PROFILE_FIELDS.map((f) => `- ${FIELD_LABELS[f]}: ${cur[f].length ? cur[f].join(', ') : '(none)'}`);
  return lines.join('\n');
}

/**
 * Applies the student-stated profile changes from one call. Returns human-readable lines for the
 * live screen's "Profile updates" panel. Removals only apply to values currently in the profile.
 */
export async function applyProfileUpdate(student: StudentDoc, sessionId: string, profile: PostCallAnalysis['profile']) {
  const doc =
    (await StudentInterestModel.findOne({ studentId: student.studentId })) ??
    new StudentInterestModel({
      studentId: student.studentId,
      institutionId: student.institutionId,
      status: student.profileStatus === 'completed' ? 'completed' : student.profileStatus === 'not_started' ? 'not_started' : 'in_progress',
    });
  const pairs: [ProfileField, PostCallAnalysis['profile']['interestsAdded'], PostCallAnalysis['profile']['interestsAdded']][] = [
    ['interests', profile.interestsAdded, profile.interestsRemoved],
    ['favoriteSubjects', profile.favoriteSubjectsAdded, profile.favoriteSubjectsRemoved],
    ['difficultSubjects', profile.difficultSubjectsAdded, profile.difficultSubjectsRemoved],
    ['curiousCareers', profile.careersAdded, profile.careersRemoved],
  ];
  const now = new Date();
  const updates = doc.conversationUpdates as unknown as any[];
  const messages: { text: string; field: ProfileField }[] = [];

  for (const [field, added, removed] of pairs) {
    const current = new Set(currentLists(doc.toObject())[field].map(key));
    for (const r of removed) {
      if (!current.has(key(r.value))) continue;
      // Use the stored spelling of the value.
      const stored = currentLists(doc.toObject())[field].find((v) => key(v) === key(r.value)) ?? r.value;
      updates.push({ field, value: stored, change: 'removed', reason: r.reason, sessionId, at: now });
      current.delete(key(r.value));
      messages.push({ field, text: `${FIELD_LABELS[field]}: no longer ${stored}` });
    }
    const removedKeys = new Set(removed.map((r) => key(r.value)));
    for (const a of added) {
      // Contradictory output (added and removed in the same call): the removal wins.
      if (current.has(key(a.value)) || removedKeys.has(key(a.value))) continue;
      updates.push({ field, value: a.value.trim(), change: 'added', reason: a.reason, sessionId, at: now });
      current.add(key(a.value));
      messages.push({ field, text: `${FIELD_LABELS[field]}: added ${a.value.trim()}` });
    }
  }
  if (profile.focusAreas.length) {
    doc.set('focusAreas', profile.focusAreas.map((f) => ({ area: f.area, why: f.why, sessionId, at: now })));
    for (const f of profile.focusAreas) messages.push({ field: 'interests', text: `Focus on: ${f.area}` });
  }
  doc.markModified('conversationUpdates');
  await doc.save();
  return messages;
}

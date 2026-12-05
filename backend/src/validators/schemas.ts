import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).optional();
const list = z.array(z.string().trim().min(1).max(120)).max(25);
const isoDate = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Must be a date (YYYY-MM-DD or ISO-8601)');
const boolString = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

export const studentIdParam = z.object({ studentId: z.string().regex(/^\d{2,20}$/, 'Invalid student ID') });
export const sessionIdParam = z.object({ sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Invalid session ID') });
export const recordIdParam = z.object({ recordId: z.string().min(1).max(64) });
export const memoryItemParams = studentIdParam.extend({ itemId: z.string().min(1).max(64) });

export const loginBody = z.object({
  identifier: text(200),
  password: z.string().min(1).max(200),
});

const mobile = z
  .string()
  .trim()
  .regex(/^\+?[\d\s()-]{7,24}$/, 'Enter a valid mobile number')
  .refine((v) => {
    const n = v.replace(/\D/g, '').length;
    return n >= 7 && n <= 15;
  }, 'Enter a valid mobile number');

export const createStudentBody = z.object({
  name: text(100),
  class: text(20),
  section: optText(10),
  studentCode: z.string().trim().regex(/^\d{1,10}$/, 'Student code must be digits, e.g. "0024"'),
  registeredMobile: mobile,
  preferredLanguage: optText(40),
  password: z.string().min(8).max(100).optional(),
});

export const updateStudentBody = z
  .object({
    name: text(100),
    class: text(20),
    section: optText(10),
    registeredMobile: mobile,
    preferredLanguage: text(40),
    needsFollowUp: z.boolean(),
  })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');

/** Accepts the frontend field names plus the documented aliases. */
export const interestsBody = z
  .object({
    preferredLanguage: optText(40),
    hobbies: list.optional(),
    interests: list.optional(),
    favoriteSubjects: list.optional(),
    difficultSubjects: list.optional(),
    dislikedSubjects: list.optional(),
    enjoyLearningAbout: optText(2000),
    extracurriculars: optText(2000),
    extracurricularActivities: z.union([optText(2000), list]).optional(),
    projects: optText(2000),
    competitions: optText(2000),
    skills: optText(2000),
    strengths: z.union([optText(2000), list]).optional(),
    practiceExamples: optText(2000),
    curiousCareers: list.optional(),
    careerPreferences: list.optional(),
    wantToExplore: optText(2000),
    aspirations: optText(2000),
    isUncertain: z.boolean().optional(),
    careerValues: list.optional(),
    preferredLearningStyle: optText(500),
    constraintsSharedByStudent: optText(2000),
    status: z.enum(['not_started', 'in_progress', 'completed']).optional(),
    lastCompletedStep: z.number().int().min(0).max(50).optional(),
  })
  .transform((b) => {
    const join = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(', ') : v);
    const {
      dislikedSubjects,
      extracurricularActivities,
      strengths,
      careerPreferences,
      aspirations,
      ...rest
    } = b;
    const out: Record<string, unknown> = { ...rest };
    if (dislikedSubjects && !rest.difficultSubjects) out.difficultSubjects = dislikedSubjects;
    if (extracurricularActivities && !rest.extracurriculars) out.extracurriculars = join(extracurricularActivities);
    if (strengths && !rest.skills) out.skills = join(strengths);
    if (careerPreferences && !rest.curiousCareers) out.curiousCareers = careerPreferences;
    if (aspirations && !rest.wantToExplore) out.wantToExplore = aspirations;
    for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
    return out;
  });

const recordFields = {
  subject: text(80),
  assessmentName: text(120),
  marks: z.number().min(0).max(10000).optional(),
  maxMarks: z.number().positive().max(10000).optional(),
  grade: optText(10),
  date: isoDate,
  source: text(200),
  notes: optText(1000),
};

export const createRecordBody = z
  .object(recordFields)
  .refine((r) => r.marks !== undefined || r.grade, 'Provide marks or a grade');
export const updateRecordBody = z
  .object(recordFields)
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');

export const memoryCorrectionBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('confirm') }),
  z.object({ action: z.literal('reject') }),
  z.object({ action: z.literal('edit'), text: text(400) }),
]);

export const shareBody = z.object({ shared: z.boolean() });

export const shareIdParam = z.object({ shareId: z.string().min(1).max(64) });

export const recordRequestBody = z.object({
  summary: z.boolean(),
  transcript: z.boolean(),
  reason: optText(300),
});

export const recordShareBody = z.object({
  teacherId: z.string().min(1).max(64),
  summary: z.boolean(),
  transcript: z.boolean(),
});

export const respondBody = z.object({ approve: z.boolean() });

export const transcriptSegmentsBody = z.object({
  segments: z
    .array(
      z.object({
        id: z.string().max(200).optional(),
        speaker: z.enum(['student', 'assistant']),
        text: text(4000),
        final: z.boolean().optional(),
        timestamp: isoDate.optional(),
      }),
    )
    .min(1)
    .max(50),
});

export const studentListQuery = z.object({
  search: optText(100),
  class: optText(20),
  profileStatus: z.enum(['not_started', 'in_progress', 'completed']).optional(),
  needsFollowUp: boolString,
});

export const sessionListQuery = z.object({
  status: z.enum(['pending', 'initiated', 'connecting', 'in_progress', 'completed', 'failed', 'cancelled']).optional(),
  studentId: z.string().regex(/^\d{2,20}$/).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const memoryQuery = z.object({ includeInactive: boolString });

export const agentConfigBody = z
  .object({
    room_name: z.string().max(200).optional(),
    phone_number: z.string().max(50).optional(),
    metadata: z.object({ studentId: z.string().max(40).optional(), sessionId: z.string().max(64).optional() }).passthrough().optional(),
  })
  .passthrough();

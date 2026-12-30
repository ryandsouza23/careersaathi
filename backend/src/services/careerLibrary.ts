/**
 * The career knowledge library: curated, India-specific career entries in backend/knowledge/careers/*.json,
 * with official sources kept in one list (backend/knowledge/sources.json).
 *
 * The AI looks entries up here before answering (live career_insight answers and post-call recommendations),
 * so routes, exams and sources come from reviewed text rather than the model's memory.
 *
 * Rules for the content (checked by validateLibrary and `npm run careers:check`):
 * - Stable facts only: no fees, salaries, cut-offs, seat counts, percentages or dates.
 * - Sources only from sources.json (official bodies), referenced by id.
 * - Each entry is a draft until a counsellor marks it reviewed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const KNOWLEDGE_DIR = path.resolve(__dirname, '../../knowledge');

export const STREAMS = ['science_pcm', 'science_pcb', 'commerce', 'humanities', 'any'] as const;
export const CLUSTERS = [
  'science_research',
  'health',
  'engineering_tech',
  'design_arts',
  'media_performing',
  'business_finance',
  'law_public_service',
  'education_communication',
  'sports_fitness',
  'vocational',
  'agriculture_environment',
] as const;

const text = z.string().trim().min(1);
const list = z.array(text);

export const sourceSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: text,
  url: z.string().url().startsWith('https://'),
  covers: text,
});

export const careerSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, 'id: lowercase letters, digits and hyphens'),
    title: text,
    /** Other names students use, including Hindi/Hinglish ("vakil", "doctor"). */
    aliases: list.default([]),
    cluster: z.enum(CLUSTERS),
    /** One or two sentences: what the work is. */
    summary: text,
    /** What a working day can involve. */
    dayToDay: list.min(1),
    /** Interests and traits that often go with enjoying this work (never requirements). */
    goodFitIf: list.min(1),
    /** Class 11-12 streams that open the common routes. */
    streams: z.array(z.enum(STREAMS)).min(1),
    /** School subjects that help, and any that common routes require. */
    subjects: z.object({ helpful: list.default([]), requiredForCommonRoutes: list.default([]) }),
    skills: list.min(1),
    /** Main education routes in India, in general terms. */
    routes: z
      .array(z.object({ name: text, after: text, admission: text.optional(), note: text.optional() }))
      .min(1),
    /** Entrance exams by name (details always on the official source). */
    exams: list.default([]),
    /** Other ways in: diplomas, ITI, apprenticeships, online learning. */
    otherRoutes: list.default([]),
    /** Licence or registration needed to practise, if any. */
    licensing: text.optional(),
    /** Small, safe ways for a school student to try it out this month. */
    tryThisMonth: list.min(1),
    /** Common misconceptions worth correcting gently. */
    goodToKnow: list.default([]),
    /** Words that should find this entry (topics, subjects, activities). */
    keywords: list.default([]),
    related: z.array(z.string()).default([]),
    /** Ids from knowledge/sources.json. */
    sources: z.array(z.string()).min(1),
    review: z.object({
      status: z.enum(['draft', 'reviewed']),
      reviewedBy: text.optional(),
      reviewedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'reviewedOn: YYYY-MM-DD').optional(),
      notes: text.optional(),
    }),
  })
  .strict();

export type CareerSource = z.infer<typeof sourceSchema>;
export type CareerEntry = z.infer<typeof careerSchema>;

export interface CareerLibrary {
  careers: CareerEntry[];
  sources: Map<string, CareerSource>;
}

/** Facts that change every year, or money: never stored in the library. */
const VOLATILE =
  /₹|\brs\.?\s?\d|\binr\b|\blakhs?\b|\bcrores?\b|\bsalar(y|ies)\b|\bLPA\b|\bper annum\b|\bpackage\b|\bstipend of\b|\bfees?\b|\bcut-?offs?\b|\bpercentile\b|\d+\s?%|\bseats?\b.*\d|\b20\d\d\b/i;

function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => stringsIn(v, out));
  else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => k !== 'review' && stringsIn(v, out));
  return out;
}

/** Problems with the library, as readable lines (empty when everything is fine). */
export function validateLibrary(raw: { careerFiles: { file: string; data: unknown }[]; sources: unknown }): {
  problems: string[];
  library: CareerLibrary;
} {
  const problems: string[] = [];
  const sources = new Map<string, CareerSource>();
  const parsedSources = z.object({ sources: z.array(z.unknown()) }).safeParse(raw.sources);
  if (!parsedSources.success) problems.push('sources.json: expected { "sources": [...] }');
  for (const s of parsedSources.success ? parsedSources.data.sources : []) {
    const r = sourceSchema.safeParse(s);
    if (!r.success) problems.push(`sources.json: ${JSON.stringify(s).slice(0, 60)}: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
    else if (sources.has(r.data.id)) problems.push(`sources.json: duplicate id "${r.data.id}"`);
    else sources.set(r.data.id, r.data);
  }

  const careers: CareerEntry[] = [];
  for (const { file, data } of raw.careerFiles) {
    const entries = z.object({ careers: z.array(z.unknown()) }).safeParse(data);
    if (!entries.success) {
      problems.push(`${file}: expected { "careers": [...] }`);
      continue;
    }
    for (const e of entries.data.careers) {
      const r = careerSchema.safeParse(e);
      const label = `${file}: ${(e as { id?: string })?.id ?? '(no id)'}`;
      if (!r.success) {
        problems.push(`${label}: ${r.error.issues.map((i) => `${i.path.join('.') || '(entry)'} ${i.message}`).join('; ')}`);
        continue;
      }
      for (const s of stringsIn(r.data)) if (VOLATILE.test(s)) problems.push(`${label}: money, a year or a changing number in "${s.slice(0, 80)}"`);
      for (const id of r.data.sources) if (!sources.has(id)) problems.push(`${label}: unknown source "${id}"`);
      if (r.data.review.status === 'reviewed' && (!r.data.review.reviewedBy || !r.data.review.reviewedOn)) {
        problems.push(`${label}: a reviewed entry needs reviewedBy and reviewedOn`);
      }
      careers.push(r.data);
    }
  }
  const ids = new Set<string>();
  for (const c of careers) {
    if (ids.has(c.id)) problems.push(`duplicate career id "${c.id}"`);
    ids.add(c.id);
  }
  for (const c of careers) for (const r of c.related) if (!ids.has(r)) problems.push(`${c.id}: related career "${r}" does not exist`);
  return { problems, library: { careers, sources } };
}

/** Reads the files on disk (no validation). */
export function readLibraryFiles(dir = KNOWLEDGE_DIR) {
  const careersDir = path.join(dir, 'careers');
  const careerFiles = fs
    .readdirSync(careersDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => ({ file: `careers/${file}`, data: JSON.parse(fs.readFileSync(path.join(careersDir, file), 'utf8')) as unknown }));
  const sources = JSON.parse(fs.readFileSync(path.join(dir, 'sources.json'), 'utf8')) as unknown;
  return { careerFiles, sources };
}

let cached: CareerLibrary | undefined;

/**
 * The library, loaded once. Invalid entries are left out (the check command lists them), so one bad
 * edit never stops the AI from answering.
 */
export function careerLibrary(): CareerLibrary {
  if (!cached) {
    try {
      cached = validateLibrary(readLibraryFiles()).library;
    } catch {
      cached = { careers: [], sources: new Map() };
    }
  }
  return cached;
}

/** Tests: use a given library. */
export function setCareerLibrary(lib: CareerLibrary | undefined) {
  cached = lib;
}

// ---- Search ----

const STOP = new Set(
  'a an and are as at be but by can do does for from get go have how i in into is it its me my of on or so that the their them they this to want what when where which who why will with would you your like become becoming job jobs career careers course courses about after study studying student people new idea things lot really very much good love enjoy interested interest'.split(' '),
);

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9+ ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

const stem = (t: string) => t.replace(/(ing|ers|er|ists|ist|s)$/, '');

function phraseHit(haystack: string, phrase: string) {
  const p = phrase.toLowerCase().trim();
  return p.length > 1 && new RegExp(`(^|[^a-z0-9])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(haystack);
}

/**
 * Careers that match free text (a question, interests, a transcript), best first.
 * Names and aliases count most, then keywords, then what the work involves.
 */
export function findCareers(query: string, opts: { limit?: number; minScore?: number; library?: CareerLibrary } = {}): CareerEntry[] {
  const lib = opts.library ?? careerLibrary();
  const q = ` ${query.toLowerCase()} `;
  const qStems = new Set(tokens(query).map(stem));
  if (!qStems.size) return [];
  const scored = lib.careers.map((c) => {
    let score = 0;
    for (const name of [c.title, ...c.aliases]) if (phraseHit(q, name)) score += 10;
    for (const k of c.keywords) if (phraseHit(q, k)) score += 4;
    const body = new Set(
      tokens([c.title, ...c.aliases, ...c.keywords, ...c.goodFitIf, ...c.subjects.helpful, ...c.skills].join(' ')).map(stem),
    );
    for (const t of qStems) if (body.has(t)) score += 1;
    return { c, score };
  });
  return scored
    .filter((s) => s.score >= (opts.minScore ?? 3))
    .sort((a, b) => b.score - a.score || a.c.title.localeCompare(b.c.title))
    .slice(0, opts.limit ?? 3)
    .map((s) => s.c);
}

/** The entry whose title or alias matches a pathway title ("Software Engineer", "Doctor (MBBS)"). */
export function careerForTitle(title: string, library: CareerLibrary = careerLibrary()): CareerEntry | undefined {
  const wanted = title.toLowerCase().trim();
  const t = ` ${wanted} `;
  const exact = library.careers.find((c) => [c.title, ...c.aliases].some((n) => n.toLowerCase() === wanted));
  if (exact) return exact;
  // Otherwise the closest name: the longest one that appears in the title, or that contains the title
  // ("Chartered Accountant" → "Chartered Accountant (CA)", not the shorter alias "accountant" elsewhere).
  let best: { c: CareerEntry; len: number } | undefined;
  for (const c of library.careers) {
    for (const n of [c.title, ...c.aliases]) {
      const name = n.toLowerCase();
      const len = phraseHit(t, name) ? name.length : wanted.length > 3 && phraseHit(` ${name} `, wanted) ? wanted.length : 0;
      if (len && (!best || len > best.len)) best = { c, len };
    }
  }
  return best?.c;
}

export function sourcesFor(c: CareerEntry, library: CareerLibrary = careerLibrary()): CareerSource[] {
  return c.sources.map((id) => library.sources.get(id)).filter((s): s is CareerSource => !!s);
}

/** Compact facts for a prompt. URLs are left out on purpose: the voice agent never reads links aloud. */
export function formatCareerFacts(entries: CareerEntry[], library: CareerLibrary = careerLibrary()): string {
  return entries
    .map((c) => {
      const lines = [
        `## ${c.title}${c.review.status === 'reviewed' ? '' : ' (draft entry, not yet reviewed by a counsellor)'}`,
        `What it is: ${c.summary}`,
        `Day to day: ${c.dayToDay.join('; ')}`,
        `Often enjoyed by people who: ${c.goodFitIf.join('; ')}`,
        `Streams: ${c.streams.map((s) => s.replace('_', ' ')).join(', ')}`,
        c.subjects.requiredForCommonRoutes.length ? `Needed for common routes: ${c.subjects.requiredForCommonRoutes.join(', ')}` : '',
        c.subjects.helpful.length ? `Helpful subjects: ${c.subjects.helpful.join(', ')}` : '',
        `Skills: ${c.skills.join(', ')}`,
        `Routes: ${c.routes.map((r) => `${r.name} (after ${r.after}${r.admission ? `; admission: ${r.admission}` : ''}${r.note ? `; ${r.note}` : ''})`).join(' | ')}`,
        c.exams.length ? `Entrance exams: ${c.exams.join(', ')}` : '',
        c.otherRoutes.length ? `Other routes: ${c.otherRoutes.join('; ')}` : '',
        c.licensing ? `To practise: ${c.licensing}` : '',
        `Try this month: ${c.tryThisMonth.join('; ')}`,
        c.goodToKnow.length ? `Good to know: ${c.goodToKnow.join('; ')}` : '',
        `Official sources: ${sourcesFor(c, library).map((s) => s.name).join('; ')}`,
      ];
      return lines.filter(Boolean).join('\n');
    })
    .join('\n\n');
}

/**
 * Gives each recommended pathway the official sources of its library entry. Links the model wrote itself
 * are dropped unless they are on the official list, so a student never sees an invented URL.
 */
export function attachLibrarySources<P extends { title: string; sources: { label: string; url?: string }[] }>(
  pathways: P[],
  library: CareerLibrary = careerLibrary(),
): P[] {
  const official = new Map([...library.sources.values()].map((s) => [s.url.replace(/\/$/, ''), s]));
  return pathways.map((p) => {
    const entry = careerForTitle(p.title, library);
    const sources = entry
      ? sourcesFor(entry, library).map((s) => ({ label: s.name, url: s.url }))
      : p.sources.map((s) => {
          const known = s.url ? official.get(s.url.replace(/\/$/, '')) : undefined;
          return known ? { label: known.name, url: known.url } : { label: s.label };
        });
    return { ...p, sources };
  });
}

/** Library entries that a finished conversation touched (for the post-call analysis). */
export function entriesForTranscript(text: string, library: CareerLibrary = careerLibrary()): CareerEntry[] {
  return findCareers(text, { limit: 6, minScore: 4, library });
}

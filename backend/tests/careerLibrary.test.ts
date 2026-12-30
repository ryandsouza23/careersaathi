import { describe, expect, it } from 'vitest';
import {
  attachLibrarySources,
  careerForTitle,
  careerLibrary,
  findCareers,
  formatCareerFacts,
  readLibraryFiles,
  validateLibrary,
} from '../src/services/careerLibrary';
import { libraryEntriesFor } from '../src/services/careerInsightService';

const entry = (over: Record<string, unknown> = {}) => ({
  id: 'test-career',
  title: 'Test Career',
  cluster: 'health',
  summary: 'A test.',
  dayToDay: ['Testing'],
  goodFitIf: ['like tests'],
  streams: ['any'],
  subjects: { helpful: [], requiredForCommonRoutes: [] },
  skills: ['Testing'],
  routes: [{ name: 'B.Test', after: 'Class 12' }],
  tryThisMonth: ['Write a test'],
  sources: ['ncs'],
  review: { status: 'draft' },
  ...over,
});
const sources = { sources: [{ id: 'ncs', name: 'National Career Service', url: 'https://www.ncs.gov.in', covers: 'Careers' }] };
const check = (...careers: unknown[]) => validateLibrary({ careerFiles: [{ file: 'careers/t.json', data: { careers } }], sources }).problems;

describe('career library content', () => {
  it('the library on disk has no problems', () => {
    const { problems, library } = validateLibrary(readLibraryFiles());
    expect(problems).toEqual([]);
    expect(library.careers.length).toBeGreaterThanOrEqual(215);
  });

  it('refuses money, years, changing numbers, unknown sources and unsigned reviews', () => {
    expect(check(entry())).toEqual([]);
    expect(check(entry({ summary: 'Earns 12 LPA.' })).join()).toMatch(/money, a year or a changing number/);
    expect(check(entry({ goodToKnow: ['Fees are ₹2 lakh'] })).join()).toMatch(/changing number/);
    expect(check(entry({ routes: [{ name: 'B.Test', after: 'Class 12', note: 'Cut-off was 95% in 2025' }] })).join()).toMatch(/changing number/);
    expect(check(entry({ sources: ['made-up'] })).join()).toMatch(/unknown source "made-up"/);
    expect(check(entry({ review: { status: 'reviewed' } })).join()).toMatch(/needs reviewedBy and reviewedOn/);
    expect(check(entry({ related: ['nobody'] })).join()).toMatch(/related career "nobody" does not exist/);
    expect(check(entry(), entry()).join()).toMatch(/duplicate career id/);
    expect(check(entry({ extra: 'field' })).join()).toMatch(/Unrecognized key/);
  });
});

describe('finding careers', () => {
  it('matches how students ask, including Hinglish, and ignores off-topic questions', () => {
    const ids = (q: string) => findCareers(q).map((c) => c.id);
    expect(ids('I want to become a doctor')[0]).toBe('doctor-mbbs');
    expect(ids('mujhe vakil banna hai')).toContain('lawyer');
    expect(ids('how do I become an IAS officer')[0]).toBe('civil-services');
    expect(ids('I love drawing and making posters')[0]).toBe('graphic-designer');
    expect(ids('I want to fly planes')).toContain('pilot');
    expect(ids('I like helping people and listening to my friends problems')).toContain('psychologist');
    expect(ids('I want a sarkari naukri')).toContain('government-jobs');
    expect(ids('mujhe police banna hai')).toContain('police-officer');
    expect(ids('I want to work at ISRO and build rockets').slice(0, 2)).toEqual(['isro-scientist', 'aerospace-engineer']);
    expect(ids('I want to help kids with special needs')[0]).toBe('special-educator');
    expect(ids('I want to repair mobile phones')[0]).toBe('computer-hardware-technician');
    expect(ids('I want to look after old people')[0]).toBe('general-duty-assistant');
    expect(ids('I like coding and games')[0]).toBe('game-developer');
    expect(ids('I want to make artificial legs')[0]).toBe('prosthetist-orthotist');
    expect(ids('I want to edit youtube videos')[0]).toBe('video-editor');
    expect(ids('I want to become a professor')[0]).toBe('professor');
    expect(ids('I love stars and planets')[0]).toBe('astronomer');
    expect(ids('I want to become an electrician')[0]).toBe('electrician');
    expect(ids('I want to help during floods')[0]).toBe('disaster-management-professional');
    expect(ids('I want to make android apps')[0]).toBe('mobile-app-developer');
    expect(ids('I want to fix ACs')[0]).toBe('ac-refrigeration-technician');
    // Worries are for the safety guardrails, never matched to a career.
    expect(ids('I feel anxious and depressed about exams')).toEqual([]);
    expect(ids('I love dinosaurs and fossils')[0]).toBe('paleontologist');
    expect(ids('I want to sell products online')[0]).toBe('ecommerce-professional');
    expect(careerForTitle('IFS Officer')?.id).toBe('diplomat');
    expect(careerForTitle('Indian Forest Service')?.id).toBe('forest-officer');
    expect(ids('I want to work at ISRO')[0]).toBe('isro-scientist');
    expect(ids('I want to drive trains')[0]).toBe('loco-pilot');
    expect(ids('I want to keep factory workers safe')[0]).toBe('industrial-safety-officer');
    expect(ids('what is the capital of France')).toEqual([]);
    expect(ids('I want to build robots')[0]).toBe('robotics-engineer');
    expect(ids('who should I talk to about my career confusion')).toContain('career-counsellor');
  });

  it('maps pathway titles to entries', () => {
    expect(careerForTitle('Software Engineer')?.id).toBe('software-engineer');
    expect(careerForTitle('Doctor (MBBS)')?.id).toBe('doctor-mbbs');
    expect(careerForTitle('Clinical Psychologist')?.id).toBe('psychologist');
    expect(careerForTitle('Chartered Accountant')?.id).toBe('chartered-accountant');
    expect(careerForTitle('Accountant')?.id).toBe('accountant-tax-assistant');
    expect(careerForTitle('Robotics Engineer')?.id).toBe('robotics-engineer');
    expect(careerForTitle('Time-travelling space pirate')).toBeUndefined();
  });

  it('live answers get the named career first, then ones that fit what the student shared', () => {
    const picked = libraryEntriesFor('How do I become an architect?', 'enjoys drawing and making models');
    expect(picked[0].id).toBe('architect');
    expect(picked.length).toBeLessThanOrEqual(3);
    expect(libraryEntriesFor('What is the capital of France?', '')).toEqual([]);
  });

  it('prompt facts carry routes, exams and source names but never links', () => {
    const facts = formatCareerFacts([careerForTitle('Lawyer')!]);
    expect(facts).toMatch(/CLAT/);
    expect(facts).toMatch(/Bar Council of India/);
    expect(facts).toMatch(/draft entry/);
    expect(facts).not.toMatch(/https?:\/\//);
  });
});

describe('sources on recommendations', () => {
  it('uses the library sources for known careers and drops invented links', () => {
    const [known, unknown, officialLink] = attachLibrarySources([
      { title: 'Architect', sources: [{ label: 'Some blog', url: 'https://blog.example/architects' }] },
      { title: 'Time-travelling space pirate', sources: [{ label: 'Random site', url: 'https://random.example' }] },
      { title: 'Something new', sources: [{ label: 'UGC', url: 'https://www.ugc.gov.in/' }] },
    ]);
    expect(known.sources.map((s) => s.url)).toEqual(['https://www.coa.gov.in', 'https://www.nata.in', 'https://nta.ac.in']);
    expect(unknown.sources).toEqual([{ label: 'Random site' }]);
    expect(officialLink.sources).toEqual([{ label: 'University Grants Commission (UGC)', url: 'https://www.ugc.gov.in' }]);
  });

  it('every source link in the library is https and official', () => {
    for (const s of careerLibrary().sources.values()) expect(s.url).toMatch(/^https:\/\/[^/]+(\.gov\.in|\.nic\.in|\.ac\.in|\.edu|\.org|\.in|\.edu\.in|\.aero)(\/|$)/);
  });
});

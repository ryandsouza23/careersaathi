import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app';
import { connectDatabase } from '../src/config/database';
import { setFinalizeDelay } from '../src/services/counsellingService';
import { seedDemoData } from '../scripts/seedDemoData';
import { currentStep, totpAt } from '../src/utils/totp';

export const PASSWORD = 'Demo-pass-123';
export const AISHA = '1230024';
export const RAHUL = '1230031';
export const ADMIN = 'admin@nexus.example';
export const INSTRUCTOR = 'instructor@nexus.example';
export const WEBHOOK_KEY = 'test-webhook-secret';

let mongo: MongoMemoryServer | undefined;

/** Fresh in-memory MongoDB with the demo seed. Set MONGOMS_SYSTEM_BINARY to use a local mongod. */
export async function setupDatabase() {
  mongo = await MongoMemoryServer.create();
  await connectDatabase(mongo.getUri('careersaathi-test'));
  await seedDemoData({ password: PASSWORD, demoMobile: '+919999900024' });
  setFinalizeDelay(0);
}

export async function teardownDatabase() {
  await mongoose.disconnect();
  await mongo?.stop();
}

export const app = createApp();
export const api = () => request(app);

const tokens = new Map<string, string>();

/** Signs in and returns a bearer token (cached per identifier). */
export async function tokenFor(identifier: string, fresh = false): Promise<string> {
  if (!fresh && tokens.has(identifier)) return tokens.get(identifier)!;
  const res = await api().post('/api/auth/login').send({ identifier, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${identifier}: ${res.status} ${JSON.stringify(res.body)}`);
  tokens.set(identifier, res.body.data.token);
  return res.body.data.token;
}

export function clearTokenCache() {
  tokens.clear();
}

export async function as(identifier: string) {
  const token = await tokenFor(identifier);
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);
  return {
    get: (url: string) => auth(api().get(url)),
    post: (url: string, body?: object) => auth(api().post(url)).send(body ?? {}),
    put: (url: string, body?: object) => auth(api().put(url)).send(body ?? {}),
    patch: (url: string, body?: object) => auth(api().patch(url)).send(body ?? {}),
    delete: (url: string) => auth(api().delete(url)),
  };
}

/** A canned, schema-valid post-call analysis for the mock reasoning engine. */
export function cannedAnalysis(existingItemIdToSupersede?: string) {
  return JSON.stringify({
    summary: {
      sessionSummary: 'Aisha talked about enjoying biology practicals and wanting to keep music in her life.',
      topicsDiscussed: ['Biology', 'Music'],
      studentInsights: ['Seems to enjoy hands-on experiments'],
      careerPathsExplored: ['Biotechnology', 'Music therapy'],
      nextSteps: ['Talk to the biology teacher about lab clubs'],
      openQuestions: ['What does a music therapist study?'],
      changesToProfile: ['Added interest: Music therapy'],
    },
    memory: {
      interests: [{ topic: 'Music therapy', reason: 'Likes how music helps people feel better', source: 'student_stated' }],
      goals: ['Find out what music therapists do'],
      newDiscoveries: [{ insight: 'May enjoy careers that combine science and helping people', source: 'exploratory_inference' }],
      openQuestions: ['What does a music therapist study?'],
      changesSinceLastSession: existingItemIdToSupersede
        ? [{ change: 'Now more interested in research than medicine', supersedesItemIds: [existingItemIdToSupersede, 'not-a-real-id'] }]
        : [],
      confirmedItemIds: ['m1'],
      rejectedItemIds: [],
    },
    profile: {
      interestsAdded: [{ value: 'Music therapy', reason: 'Likes how music helps people' }, { value: 'Cricket' }],
      interestsRemoved: [{ value: 'cricket', reason: 'Stopped playing' }, { value: 'Astronomy' }],
      favoriteSubjectsAdded: [{ value: 'Chemistry' }],
      favoriteSubjectsRemoved: [],
      difficultSubjectsAdded: [],
      difficultSubjectsRemoved: [{ value: 'Mathematics', reason: 'Practice is helping' }],
      careersAdded: [{ value: 'Music therapist' }],
      careersRemoved: [{ value: 'Doctor' }],
      focusAreas: [{ area: 'Chemistry practicals', why: 'Needed for biotechnology' }],
    },
    recommendations: {
      pathways: [
        {
          title: 'Music therapy',
          description: 'Using music to support health and wellbeing.',
          rationale: 'Aisha said music helps her and she likes helping people.',
          relevantSubjects: ['Biology', 'Music'],
          educationRoutes: ['Psychology degree followed by music therapy training'],
          requirements: ['Fees are about ₹2 lakh per year'],
          skills: ['Listening'],
          nextSteps: ['Read about music therapy'],
          status: 'worth_researching',
          sources: [{ label: 'Official university websites' }],
        },
      ],
      skillsToDevelop: ['Listening'],
      nextSteps: ['Talk to the biology teacher about lab clubs'],
      openQuestions: ['What does a music therapist study?'],
      interestsExplored: ['Music'],
      subjectsDiscussed: ['Biology'],
    },
  });
}

/** Mocks global fetch for the Hey Koala webCall endpoint and records calls. */
export function heyKoalaFetchMock(response: { status?: number; body?: unknown } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(
      JSON.stringify(
        response.body ?? { token: 'lk-test-token', room_name: `webcall-heykoala-${calls.length}`, agent_name: 'careersaathi-agent' },
      ),
      { status: response.status ?? 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
  return { fn, calls };
}

// ---------------------------------------------------------------- Raahi Ops (company admin panel)

/**
 * Signs a seeded company user in (password → authenticator enrolment with a real TOTP code) and
 * returns a supertest agent holding the rh_ops cookie.
 */
export async function opsAgent(email: string) {
  const agent = request.agent(app);
  const login = await agent.post('/api/platform/auth/login').send({ email, password: PASSWORD });
  if (login.status !== 200) throw new Error(`ops login failed for ${email}: ${JSON.stringify(login.body)}`);
  let code: string;
  if (login.body.data.step === 'enrol') {
    const setup = await agent.post('/api/platform/auth/mfa/setup').send({ challengeId: login.body.data.challengeId });
    code = totpAt(setup.body.data.secret.replace(/\s/g, ''), currentStep());
  } else {
    throw new Error('opsAgent expects a user who has not enrolled yet');
  }
  const verify = await agent.post('/api/platform/auth/mfa/verify').send({ challengeId: login.body.data.challengeId, code });
  if (verify.status !== 200) throw new Error(`ops mfa failed for ${email}: ${JSON.stringify(verify.body)}`);
  return agent;
}

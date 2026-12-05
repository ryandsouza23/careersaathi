import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, AISHA, as, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);

describe('student memory', () => {
  it('returns active memory with sources and confidence', async () => {
    const res = await (await as(AISHA)).get(`/api/students/${AISHA}/memory`);
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(5);
    const m2 = res.body.data.items.find((i: any) => i.id === 'm2');
    expect(m2).toMatchObject({ source: 'exploratory_inference', confidence: 'tentative', type: 'insight' });
  });

  it('lets the student confirm, correct and reject memory', async () => {
    const aisha = await as(AISHA);
    const confirm = await aisha.patch(`/api/students/${AISHA}/memory/m2`, { action: 'confirm' });
    expect(confirm.body.data).toMatchObject({ source: 'student_stated', confidence: 'confirmed', verifiedByStudent: true });

    const edit = await aisha.patch(`/api/students/${AISHA}/memory/m4`, { action: 'edit', text: 'Explore biotechnology and bioinformatics' });
    expect(edit.status).toBe(200);
    expect(edit.body.data.text).toBe('Explore biotechnology and bioinformatics');

    const reject = await aisha.patch(`/api/students/${AISHA}/memory/m5`, { action: 'reject' });
    expect(reject.body.data.status).toBe('rejected');

    const now = await aisha.get(`/api/students/${AISHA}/memory`);
    const ids = now.body.data.items.map((i: any) => i.id);
    expect(ids).not.toContain('m4');
    expect(ids).not.toContain('m5');
    expect(now.body.data.items.some((i: any) => i.text === 'Explore biotechnology and bioinformatics')).toBe(true);

    const all = await aisha.get(`/api/students/${AISHA}/memory?includeInactive=true`);
    expect(all.body.data.items.find((i: any) => i.id === 'm4').status).toBe('superseded');

    const missing = await aisha.patch(`/api/students/${AISHA}/memory/nope`, { action: 'reject' });
    expect(missing.status).toBe(404);
  });

  it('staff cannot edit memory and only see shared, student-stated items', async () => {
    const admin = await as(ADMIN);
    expect((await admin.patch(`/api/students/${AISHA}/memory/m1`, { action: 'reject' })).status).toBe(403);
    const res = await admin.get(`/api/students/${AISHA}/memory`);
    expect(res.body.data.items.every((i: any) => i.sessionId === 'CS-0001' && i.source !== 'exploratory_inference')).toBe(true);
  });
});

describe('sessions and recommendations', () => {
  it('lists session history for the calendar', async () => {
    const res = await (await as(AISHA)).get(`/api/students/${AISHA}/sessions`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((s: any) => s.sessionId)).toEqual(['CS-0002', 'CS-0001']);
    expect(res.body.data[0]).toMatchObject({ duration: 1025, summaryShared: false, transcriptAvailable: true, channel: 'web' });
  });

  it('serves session detail and the seeded transcript', async () => {
    const aisha = await as(AISHA);
    const detail = await aisha.get('/api/sessions/CS-0002');
    expect(detail.body.data).toMatchObject({ sessionId: 'CS-0002', studentName: 'Aisha Sharma' });
    const t = await aisha.get('/api/sessions/CS-0002/transcript');
    expect(t.body.data.messages).toHaveLength(4);
    expect(t.body.data.messages[0]).toMatchObject({ speaker: 'assistant', source: 'seed' });
  });

  it('aggregates recommendations across sessions (latest discussion wins)', async () => {
    const res = await (await as(AISHA)).get(`/api/students/${AISHA}/recommendations`);
    expect(res.body.data.pathways.map((p: any) => p.title)).toEqual([
      'Biotechnology',
      'Scientific illustration & science communication',
      'Medicine',
    ]);
    expect(res.body.data.nextSteps).toContain('Explore introductory biotechnology resources');
    expect(res.body.data.pathways.every((p: any) => p.needsVerification)).toBe(true);
  });

  it('shows staff only recommendations from shared sessions', async () => {
    const admin = await as(ADMIN);
    const res = await admin.get(`/api/students/${AISHA}/recommendations`);
    expect(res.body.data.pathways.map((p: any) => p.sessionId)).toEqual(['CS-0001', 'CS-0001']);
    expect((await admin.get('/api/sessions/CS-0001/recommendations')).status).toBe(200);
    expect((await admin.get('/api/sessions/CS-0002/recommendations')).body.error.code).toBe('SUMMARY_NOT_SHARED');
  });
});

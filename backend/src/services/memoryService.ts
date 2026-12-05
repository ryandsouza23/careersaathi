import crypto from 'node:crypto';
import {
  CounsellingSessionModel,
  StudentMemoryModel,
  type CounsellingSessionDoc,
  type MemoryItem,
  type StudentDoc,
} from '../models';
import type { PostCallAnalysis } from '../agents/profileExtractor';
import { AppError } from '../utils/apiResponse';
import type { AuthContext } from './authService';
import { isStaff } from '../middleware/authorize';

type Item = MemoryItem & { createdAt?: Date; updatedAt?: Date };

/** shared/types/student.ts → MemoryItem */
export function serializeMemoryItem(m: Item) {
  return {
    id: m.itemId,
    type: m.type,
    text: m.text,
    reason: m.reason ?? undefined,
    source: m.sourceType,
    confidence: m.verifiedByStudent ? 'confirmed' : m.confidence,
    verifiedByStudent: !!m.verifiedByStudent,
    status: m.status,
    sessionId: m.sessionId ?? undefined,
    createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : undefined,
    updatedAt: m.updatedAt ? new Date(m.updatedAt).toISOString() : undefined,
  };
}

async function sharedSessionIds(studentId: string) {
  const rows = await CounsellingSessionModel.find({ studentId, summaryShared: true }).select('sessionId').lean();
  return new Set(rows.map((r) => r.sessionId));
}

/**
 * Students see all their active memory. Staff see only items from sessions the student shared,
 * and never AI hypotheses about the student.
 */
export async function getMemoryForViewer(auth: AuthContext, studentId: string, opts: { includeInactive?: boolean } = {}) {
  const doc = await StudentMemoryModel.findOne({ studentId }).lean();
  let items = (doc?.memoryItems ?? []) as Item[];
  if (!opts.includeInactive || isStaff(auth)) items = items.filter((m) => m.status === 'active');
  if (isStaff(auth)) {
    const shared = await sharedSessionIds(studentId);
    items = items.filter((m) => m.sessionId && shared.has(m.sessionId) && m.sourceType !== 'exploratory_inference');
  }
  items = [...items].sort((a, b) => +new Date(b.createdAt ?? 0) - +new Date(a.createdAt ?? 0));
  return {
    studentId,
    items: items.map(serializeMemoryItem),
    updatedAt: doc?.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

type NewItemInput = Pick<MemoryItem, 'type' | 'text' | 'sourceType'> &
  Partial<Pick<MemoryItem, 'reason' | 'confidence' | 'verifiedByStudent' | 'sessionId'>>;

function newItem(partial: NewItemInput): MemoryItem {
  return {
    itemId: `m-${crypto.randomUUID().slice(0, 12)}`,
    status: 'active',
    verifiedByStudent: false,
    ...partial,
  } as MemoryItem;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();

/**
 * Merges the post-call memory extraction into the student's memory.
 * - AI inferences stay tentative 'exploratory_inference'.
 * - Items the student changed their mind about are marked superseded (kept for history).
 * - Duplicates of existing active items are not added again.
 */
export async function applyMemoryUpdate(
  student: Pick<StudentDoc, 'studentId' | 'institutionId'>,
  session: CounsellingSessionDoc,
  memory: PostCallAnalysis['memory'],
) {
  const doc =
    (await StudentMemoryModel.findOne({ studentId: student.studentId })) ??
    new StudentMemoryModel({ studentId: student.studentId, institutionId: student.institutionId, memoryItems: [] });

  const items = doc.memoryItems as unknown as Item[];
  const activeTexts = new Set(items.filter((i) => i.status === 'active').map((i) => norm(i.text)));
  const added: MemoryItem[] = [];
  const changes: { text: string; supersedes: string[] }[] = [];
  const sessionId = session.sessionId;

  const add = (item: MemoryItem) => {
    if (activeTexts.has(norm(item.text))) return;
    activeTexts.add(norm(item.text));
    items.push(item);
    added.push(item);
  };

  for (const id of memory.confirmedItemIds) {
    const it = items.find((i) => i.itemId === id && i.status === 'active');
    if (it && it.sourceType === 'student_stated') {
      it.verifiedByStudent = true;
      it.confidence = 'confirmed';
    }
  }
  for (const id of memory.rejectedItemIds) {
    const it = items.find((i) => i.itemId === id);
    if (it) it.status = 'rejected';
  }
  for (const change of memory.changesSinceLastSession) {
    const item = newItem({ type: 'change', text: change.change, sourceType: 'student_stated', confidence: 'confirmed', sessionId });
    for (const id of change.supersedesItemIds) {
      const old = items.find((i) => i.itemId === id && i.status === 'active');
      if (old) {
        old.status = 'superseded';
        old.supersededBy = item.itemId;
        activeTexts.delete(norm(old.text));
      }
    }
    add(item);
    changes.push({ text: change.change, supersedes: change.supersedesItemIds });
  }
  for (const i of memory.interests) {
    add(
      newItem({
        type: 'interest',
        text: i.reason ? `${i.topic}: ${i.reason}` : i.topic,
        reason: i.reason,
        sourceType: i.source,
        confidence: i.source === 'student_stated' ? 'confirmed' : 'tentative',
        sessionId,
      }),
    );
  }
  for (const g of memory.goals) {
    add(newItem({ type: 'goal', text: g, sourceType: 'student_stated', confidence: 'confirmed', sessionId }));
  }
  for (const d of memory.newDiscoveries) {
    add(
      newItem({
        type: 'insight',
        text: d.insight,
        sourceType: d.source,
        confidence: d.source === 'student_stated' ? 'confirmed' : 'tentative',
        sessionId,
      }),
    );
  }
  for (const q of memory.openQuestions) {
    add(newItem({ type: 'open_question', text: q, sourceType: 'student_stated', confidence: 'tentative', sessionId }));
  }

  doc.markModified('memoryItems');
  await doc.save();
  return { added, changes };
}

export type MemoryCorrection =
  | { action: 'confirm' }
  | { action: 'reject' }
  | { action: 'edit'; text: string };

/** Lets the student confirm, reject or correct something CareerSaathi remembered. */
export async function correctMemoryItem(studentId: string, itemId: string, correction: MemoryCorrection) {
  const doc = await StudentMemoryModel.findOne({ studentId });
  const items = (doc?.memoryItems ?? []) as unknown as Item[];
  const item = items.find((i) => i.itemId === itemId);
  if (!doc || !item) throw new AppError(404, 'MEMORY_ITEM_NOT_FOUND', 'That memory item was not found.');

  if (correction.action === 'confirm') {
    item.verifiedByStudent = true;
    item.confidence = 'confirmed';
    // The student endorsing a hypothesis makes it their own statement.
    item.sourceType = 'student_stated';
  } else if (correction.action === 'reject') {
    item.status = 'rejected';
  } else {
    const replacement = newItem({
      type: item.type,
      text: correction.text,
      sourceType: 'student_stated',
      confidence: 'confirmed',
      verifiedByStudent: true,
      sessionId: item.sessionId ?? undefined,
    });
    item.status = 'superseded';
    item.supersededBy = replacement.itemId;
    items.push(replacement);
  }
  doc.markModified('memoryItems');
  await doc.save();
  const updated = correction.action === 'edit' ? items[items.length - 1] : item;
  return serializeMemoryItem(updated);
}

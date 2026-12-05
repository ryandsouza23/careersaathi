import { Types } from 'mongoose';
import { AcademicRecordModel, type AcademicRecord, type StudentDoc } from '../models';
import { Errors } from '../utils/apiResponse';
import type { AuthContext } from './authService';

type RecordLike = AcademicRecord & { _id: unknown };

/** shared/types/student.ts → AcademicRecord */
export function serializeRecord(r: RecordLike) {
  return {
    _id: String(r._id),
    id: String(r._id),
    studentId: r.studentId,
    subject: r.subject,
    assessmentName: r.assessmentName,
    marks: r.marks ?? undefined,
    maxMarks: r.maximumMarks ?? undefined,
    grade: r.grade ?? undefined,
    date: r.assessmentDate ? new Date(r.assessmentDate).toISOString().slice(0, 10) : undefined,
    source: r.source,
    uploadedBy: r.uploadedBy ?? undefined,
    notes: r.notes ?? undefined,
  };
}

export async function listRecords(studentId: string) {
  const records = await AcademicRecordModel.find({ studentId }).sort({ assessmentDate: -1, subject: 1 }).lean();
  return records.map((r) => serializeRecord(r as RecordLike));
}

export interface RecordInput {
  subject: string;
  assessmentName: string;
  marks?: number;
  maxMarks?: number;
  grade?: string;
  date: string;
  source: string;
  notes?: string;
}

function checkMarks(marks?: number, maxMarks?: number) {
  if (marks !== undefined && maxMarks !== undefined && marks > maxMarks) {
    throw Errors.validation([{ path: 'marks', message: 'Marks cannot be more than the maximum marks.' }]);
  }
}

export async function createRecord(auth: AuthContext, student: StudentDoc, input: RecordInput) {
  checkMarks(input.marks, input.maxMarks);
  const doc = await AcademicRecordModel.create({
    studentId: student.studentId,
    institutionId: student.institutionId,
    subject: input.subject,
    assessmentName: input.assessmentName,
    marks: input.marks,
    maximumMarks: input.maxMarks,
    grade: input.grade,
    assessmentDate: new Date(input.date),
    source: input.source,
    notes: input.notes,
    uploadedBy: auth.name,
    uploadedById: auth.userId,
  });
  return serializeRecord(doc.toObject() as RecordLike);
}

export async function findRecord(recordId: string) {
  if (!Types.ObjectId.isValid(recordId)) throw Errors.recordNotFound();
  const record = await AcademicRecordModel.findById(recordId);
  if (!record) throw Errors.recordNotFound();
  return record;
}

export async function updateRecord(recordId: string, input: Partial<RecordInput>) {
  const record = await findRecord(recordId);
  const marks = input.marks ?? record.marks ?? undefined;
  const maxMarks = input.maxMarks ?? record.maximumMarks ?? undefined;
  checkMarks(marks, maxMarks);
  if (input.subject !== undefined) record.subject = input.subject;
  if (input.assessmentName !== undefined) record.assessmentName = input.assessmentName;
  if (input.marks !== undefined) record.marks = input.marks;
  if (input.maxMarks !== undefined) record.maximumMarks = input.maxMarks;
  if (input.grade !== undefined) record.grade = input.grade;
  if (input.date !== undefined) record.assessmentDate = new Date(input.date);
  if (input.source !== undefined) record.source = input.source;
  if (input.notes !== undefined) record.notes = input.notes;
  await record.save();
  return serializeRecord(record.toObject() as RecordLike);
}

export async function deleteRecord(recordId: string) {
  await AcademicRecordModel.deleteOne({ _id: recordId });
}

import type { Request, Response } from 'express';
import { requireAuth } from '../middleware/authenticate';
import { isStaff, loadAccessibleStudent } from '../middleware/authorize';
import * as academic from '../services/academicService';
import { Errors, sendSuccess } from '../utils/apiResponse';

export async function list(req: Request, res: Response) {
  const student = await loadAccessibleStudent(requireAuth(req), String(req.params.studentId));
  return sendSuccess(res, await academic.listRecords(student.studentId), 'Academic records retrieved');
}

export async function create(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, String(req.params.studentId));
  return sendSuccess(res, await academic.createRecord(auth, student, req.body), 'Academic record added', 201);
}

/** Loads the record and checks the caller may manage that student's records. */
async function loadManageable(req: Request) {
  const auth = requireAuth(req);
  if (!isStaff(auth)) throw Errors.forbidden();
  const record = await academic.findRecord(String(req.params.recordId));
  try {
    await loadAccessibleStudent(auth, record.studentId);
  } catch {
    throw Errors.recordNotFound();
  }
  return record;
}

export async function update(req: Request, res: Response) {
  const record = await loadManageable(req);
  return sendSuccess(res, await academic.updateRecord(String(record._id), req.body), 'Academic record updated');
}

export async function remove(req: Request, res: Response) {
  const record = await loadManageable(req);
  await academic.deleteRecord(String(record._id));
  return sendSuccess(res, { id: String(record._id) }, 'Academic record deleted');
}

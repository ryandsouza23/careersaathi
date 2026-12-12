/**
 * File storage (local disk for now; an S3-compatible adapter can replace LocalDisk later).
 * Uploads use short-lived signed URLs: the API hands out PUT /api/uploads/:id?exp=&sig=, the browser
 * sends the bytes there, and downloads go through GET /api/files/:id?exp=&sig=. URLs are never public.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/environment';
import { StoredFileModel, type StoredFileDoc } from '../models';
import { AppError } from '../utils/apiResponse';
import { hmac, safeEqual } from '../utils/crypto';
import type { AuthContext } from './authService';

export type FilePurpose = 'document' | 'report_card' | 'board_result' | 'logo' | 'sync_drop' | 'export';

const DOC_MIMES = ['application/pdf', 'image/jpeg', 'image/png'];
const ALLOWED: Record<FilePurpose, string[]> = {
  document: DOC_MIMES,
  report_card: DOC_MIMES,
  board_result: DOC_MIMES,
  logo: ['image/png', 'image/jpeg'],
  sync_drop: ['text/csv'],
  export: ['application/zip'],
};
const UPLOAD_TTL_SECONDS = 15 * 60;
const DOWNLOAD_TTL_SECONDS = 5 * 60;

interface StorageBackend {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

class LocalDisk implements StorageBackend {
  private root = path.resolve(env.STORAGE_DIR);
  private full(key: string) {
    const p = path.resolve(this.root, key);
    if (!p.startsWith(this.root + path.sep)) throw new Error('bad storage key');
    return p;
  }
  async put(key: string, data: Buffer) {
    const p = this.full(key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data, { mode: 0o600 });
  }
  get(key: string) {
    return fs.readFile(this.full(key));
  }
  async remove(key: string) {
    await fs.rm(this.full(key), { force: true });
  }
}

const backend: StorageBackend = new LocalDisk();

const sign = (id: string, action: 'put' | 'get', exp: number) => hmac(`${id}:${action}:${exp}`, 'file');

function signedPath(id: string, action: 'put' | 'get', ttl: number) {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const base = action === 'put' ? '/api/uploads' : '/api/files';
  return { url: `${base}/${id}?exp=${exp}&sig=${sign(id, action, exp)}`, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifySignature(id: string, action: 'put' | 'get', exp: unknown, sig: unknown) {
  const e = Number(exp);
  if (!Number.isFinite(e) || e < Date.now() / 1000 || typeof sig !== 'string' || !safeEqual(sig, sign(id, action, e))) {
    throw new AppError(403, 'LINK_EXPIRED', 'This link has expired. Please try again.');
  }
}

const safeName = (n: string) => n.replace(/[^\w.\-]+/g, '_').slice(-80) || 'file';

/** POST /api/admin/uploads { purpose, files: [{ name, sizeKb, mime }] } → one signed upload URL per file. */
export async function createUploads(auth: AuthContext, purpose: FilePurpose, files: { name: string; sizeKb: number; mime: string }[]) {
  const maxKb = env.UPLOAD_MAX_MB * 1024;
  const out = [];
  for (const f of files) {
    if (!ALLOWED[purpose].includes(f.mime)) {
      throw new AppError(400, 'FILE_TYPE_NOT_ALLOWED', `${f.name}: only ${purpose === 'sync_drop' ? 'CSV' : 'PDF, JPG or PNG'} files can be uploaded.`);
    }
    if (f.sizeKb > maxKb) throw new AppError(400, 'FILE_TOO_LARGE', `${f.name} is larger than ${env.UPLOAD_MAX_MB} MB.`);
    const doc = await StoredFileModel.create({
      institutionId: auth.institutionId,
      purpose,
      originalName: f.name,
      mime: f.mime,
      declaredSizeBytes: Math.ceil(f.sizeKb * 1024),
      storageKey: `pending`,
      uploadedById: auth.userId,
      uploadExpiresAt: new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000),
    });
    doc.storageKey = `${auth.institutionId}/${purpose}/${doc.id}-${safeName(f.name)}`;
    await doc.save();
    const { url, expiresAt } = signedPath(doc.id, 'put', UPLOAD_TTL_SECONDS);
    out.push({ uploadId: doc.id, name: f.name, uploadUrl: url, method: 'PUT', expiresAt });
  }
  return out;
}

function sniff(mime: string, data: Buffer) {
  if (mime === 'application/pdf') return data.subarray(0, 5).toString('latin1') === '%PDF-';
  if (mime === 'image/png') return data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (mime === 'image/jpeg') return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (mime === 'text/csv') return !data.subarray(0, 4096).includes(0);
  return false;
}

/** PUT /api/uploads/:id?exp=&sig= with the raw file bytes. */
export async function receiveUpload(id: string, data: Buffer) {
  const doc = await StoredFileModel.findById(id).catch(() => null);
  if (!doc || doc.status !== 'pending' || (doc.uploadExpiresAt && doc.uploadExpiresAt < new Date())) {
    throw new AppError(404, 'UPLOAD_NOT_FOUND', 'This upload link has expired. Please choose the file again.');
  }
  if (!data.length) throw new AppError(400, 'EMPTY_FILE', 'The file is empty.');
  if (data.length > env.UPLOAD_MAX_MB * 1024 * 1024) throw new AppError(400, 'FILE_TOO_LARGE', `The file is larger than ${env.UPLOAD_MAX_MB} MB.`);
  if (!sniff(doc.mime, data)) throw new AppError(400, 'FILE_TYPE_NOT_ALLOWED', `${doc.originalName} is not a valid ${doc.mime === 'text/csv' ? 'CSV' : doc.mime.split('/')[1]?.toUpperCase()} file.`);
  await backend.put(doc.storageKey, data);
  doc.status = 'stored';
  doc.sizeBytes = data.length;
  doc.uploadExpiresAt = undefined;
  await doc.save();
  return { uploadId: doc.id, sizeKb: Math.ceil(data.length / 1024) };
}

/** An uploaded file of this school, ready to attach. */
export async function storedFileFor(auth: AuthContext, uploadId: string | undefined, purpose?: FilePurpose): Promise<StoredFileDoc | null> {
  if (!uploadId) return null;
  const doc = await StoredFileModel.findOne({ _id: uploadId, institutionId: auth.institutionId }).catch(() => null);
  if (!doc || doc.status !== 'stored' || (purpose && doc.purpose !== purpose)) {
    throw new AppError(400, 'UPLOAD_NOT_FINISHED', 'A file has not finished uploading. Please try again.');
  }
  return doc;
}

export async function downloadLink(institutionId: string, fileId: string | undefined | null) {
  if (!fileId) throw new AppError(404, 'FILE_NOT_STORED', 'Only the details of this document were recorded; the file itself was not uploaded.');
  const doc = await StoredFileModel.findOne({ _id: fileId, institutionId, status: 'stored' }).catch(() => null);
  if (!doc) throw new AppError(404, 'FILE_NOT_STORED', 'The file is no longer available.');
  return signedPath(doc.id, 'get', DOWNLOAD_TTL_SECONDS);
}

/** A longer-lived signed link (data exports emailed to a school), as a full URL on the school site. */
export function longDownloadLink(fileId: string, days: number) {
  const base = env.FRONTEND_URL.split(',')[0]!.trim().replace(/\/$/, '');
  return `${base}${signedPath(fileId, 'get', days * 86_400).url}`;
}

/** GET /api/files/:id?exp=&sig= */
export async function readFile(id: string) {
  const doc = await StoredFileModel.findOne({ _id: id, status: 'stored' }).catch(() => null);
  if (!doc) throw new AppError(404, 'FILE_NOT_STORED', 'The file is no longer available.');
  return { data: await backend.get(doc.storageKey), mime: doc.mime, name: doc.originalName };
}

export async function readStoredFile(doc: StoredFileDoc) {
  return backend.get(doc.storageKey);
}

export async function deleteFile(fileId: string | undefined | null) {
  if (!fileId) return;
  const doc = await StoredFileModel.findById(fileId).catch(() => null);
  if (!doc) return;
  await backend.remove(doc.storageKey).catch(() => undefined);
  await doc.deleteOne();
}

/** Stores bytes the server produced itself (file drops fetched by a sync job). */
export async function storeServerFile(institutionId: string, purpose: FilePurpose, name: string, mime: string, data: Buffer) {
  const doc = await StoredFileModel.create({ institutionId, purpose, originalName: name, mime, storageKey: 'pending', status: 'stored', sizeBytes: data.length });
  doc.storageKey = `${institutionId}/${purpose}/${doc.id}-${safeName(name)}`;
  await backend.put(doc.storageKey, data);
  await doc.save();
  return doc;
}

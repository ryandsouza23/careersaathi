/**
 * Raahi School Admin Portal models. Everything school-owned carries institutionId; queries are always
 * scoped by the signed-in user's institution. Records that can come from more than one place carry
 * `source`: "synced" | "imported" | "manual". Shapes returned to the frontend: shared/types/admin.ts.
 */
import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

const DATA_SOURCES = ['synced', 'imported', 'manual'] as const;
const inst = { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true } as const;
const opts = { timestamps: true, minimize: false } as const;

// ---------------------------------------------------------------- School structure

/** A class (grade + section). `key` is the id the frontend uses, e.g. "10-A". */
const schoolClassSchema = new Schema(
  {
    institutionId: inst,
    key: { type: String, required: true },
    grade: { type: String, required: true },
    section: { type: String, required: true },
    stream: { type: String, enum: ['Science', 'Commerce', 'Humanities'] },
    classTeacherId: { type: String },
    source: { type: String, enum: DATA_SOURCES, default: 'manual' },
  },
  opts,
);
schoolClassSchema.index({ institutionId: 1, key: 1 }, { unique: true });
export const SchoolClassModel = model('SchoolClass', schoolClassSchema);
export type SchoolClassDoc = HydratedDocument<InferSchemaType<typeof schoolClassSchema>>;

/** A subject. `key` is the short id the frontend uses, e.g. "mat". */
const subjectSchema = new Schema(
  {
    institutionId: inst,
    key: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    grades: { type: [String], default: [] },
    streams: { type: [String], default: undefined },
    source: { type: String, enum: DATA_SOURCES, default: 'manual' },
  },
  opts,
);
subjectSchema.index({ institutionId: 1, key: 1 }, { unique: true });
export const SubjectModel = model('Subject', subjectSchema);
export type SubjectDoc = HydratedDocument<InferSchemaType<typeof subjectSchema>>;

// ---------------------------------------------------------------- Marks

const examSchema = new Schema(
  {
    institutionId: inst,
    key: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: ['unit_test', 'half_yearly', 'pre_board', 'final'], required: true },
    academicYear: { type: String, required: true },
    grades: { type: [String], default: [] },
    startDate: { type: String, required: true },
    endDate: { type: String },
    maxMarks: { type: Number, required: true },
    passMarks: { type: Number, required: true },
    components: {
      type: [{ _id: false, id: { type: String, required: true }, label: { type: String, required: true }, max: { type: Number, required: true } }],
      default: [],
    },
    source: { type: String, enum: DATA_SOURCES, default: 'manual' },
    externalId: { type: String },
  },
  opts,
);
examSchema.index({ institutionId: 1, key: 1 }, { unique: true });
export const ExamModel = model('Exam', examSchema);
export type ExamDoc = HydratedDocument<InferSchemaType<typeof examSchema>>;

/** One exam + class + subject. `key` = "examId~classId~subjectId". */
const marksSheetSchema = new Schema(
  {
    institutionId: inst,
    key: { type: String, required: true },
    examId: { type: String, required: true },
    classId: { type: String, required: true },
    subjectId: { type: String, required: true },
    status: { type: String, enum: ['not_started', 'in_progress', 'submitted', 'approved', 'locked'], default: 'not_started' },
    /** Students with a mark or a code, refreshed on every save. */
    entered: { type: Number, default: 0 },
    submittedAt: { type: Date },
    approvedAt: { type: Date },
    lockedAt: { type: Date },
    returnReason: { type: String },
    source: { type: String, enum: DATA_SOURCES, default: 'manual' },
    marksUpdatedAt: { type: Date },
  },
  opts,
);
marksSheetSchema.index({ institutionId: 1, key: 1 }, { unique: true });
marksSheetSchema.index({ institutionId: 1, examId: 1, status: 1 });
export const MarksSheetModel = model('MarksSheet', marksSheetSchema);
export type MarksSheetDoc = HydratedDocument<InferSchemaType<typeof marksSheetSchema>>;

/** One student's marks in one subject of one exam. */
const markEntrySchema = new Schema(
  {
    institutionId: inst,
    examId: { type: String, required: true },
    subjectId: { type: String, required: true },
    classId: { type: String, required: true },
    studentId: { type: String, required: true },
    /** Component id → marks (null = not entered). */
    components: { type: Schema.Types.Mixed, default: {} },
    /** AB = absent, EX = exempt, ML = medical. */
    code: { type: String, enum: ['AB', 'EX', 'ML', null], default: null },
    source: { type: String, enum: DATA_SOURCES, default: 'manual' },
    updatedByName: { type: String },
    updatedById: { type: String },
    /** Last values seen from the school system, per component: used to detect sync conflicts. */
    syncedComponents: { type: Schema.Types.Mixed },
    /** When and by whom the marks were last changed in Raahi. */
    raahiEditedAt: { type: Date },
    raahiEditedBy: { type: String },
  },
  opts,
);
markEntrySchema.index({ institutionId: 1, examId: 1, subjectId: 1, studentId: 1 }, { unique: true });
markEntrySchema.index({ institutionId: 1, studentId: 1 });
export const MarkEntryModel = model('MarkEntry', markEntrySchema);
export type MarkEntryDoc = HydratedDocument<InferSchemaType<typeof markEntrySchema>>;

const reportCardImportSchema = new Schema(
  {
    institutionId: inst,
    fileName: { type: String, required: true },
    fileId: { type: String },
    studentId: { type: String },
    matchedBy: { type: String, enum: ['filename', 'document', 'manual'] },
    examId: { type: String, required: true },
    status: { type: String, enum: ['reading', 'needs_review', 'approved', 'unmatched'], default: 'reading' },
    fields: {
      type: [{ _id: false, subject: String, marks: { type: Number, default: null }, max: Number, confidence: Number }],
      default: [],
    },
    uploadedById: { type: String },
    uploadedByName: { type: String },
    approvedAt: { type: Date },
  },
  opts,
);
export const ReportCardImportModel = model('ReportCardImport', reportCardImportSchema);
export type ReportCardImportDoc = HydratedDocument<InferSchemaType<typeof reportCardImportSchema>>;

const boardResultSchema = new Schema(
  {
    institutionId: inst,
    studentId: { type: String, required: true, index: true },
    board: { type: String, required: true },
    year: { type: String, required: true },
    rollNo: { type: String, required: true },
    percentage: { type: Number, required: true },
    fileName: { type: String, default: 'marksheet.pdf' },
    fileId: { type: String },
    source: { type: String, enum: DATA_SOURCES, default: 'manual' },
  },
  opts,
);
export const BoardResultModel = model('BoardResult', boardResultSchema);

/** A report card shared with a student's guardian. */
const publishRecordSchema = new Schema(
  {
    institutionId: inst,
    studentId: { type: String, required: true },
    examId: { type: String, required: true },
    examName: { type: String },
    channel: { type: String, enum: ['link', 'sms', 'whatsapp', 'email'], required: true },
    publishedAt: { type: Date, required: true },
    publishedById: { type: String },
    viewedAt: { type: Date },
  },
  opts,
);
publishRecordSchema.index({ institutionId: 1, examId: 1, studentId: 1 }, { unique: true });
export const PublishRecordModel = model('PublishRecord', publishRecordSchema);

// ---------------------------------------------------------------- Files and documents

/** A file in storage. Uploads start as `pending` until the bytes arrive on the signed upload URL. */
const storedFileSchema = new Schema(
  {
    institutionId: inst,
    purpose: { type: String, enum: ['document', 'report_card', 'board_result', 'logo', 'sync_drop', 'export'], required: true },
    originalName: { type: String, required: true },
    mime: { type: String, required: true },
    declaredSizeBytes: { type: Number },
    sizeBytes: { type: Number },
    storageKey: { type: String, required: true },
    status: { type: String, enum: ['pending', 'stored'], default: 'pending' },
    uploadedById: { type: String },
    /** Pending uploads expire; stored files do not. */
    uploadExpiresAt: { type: Date },
  },
  opts,
);
export const StoredFileModel = model('StoredFile', storedFileSchema);
export type StoredFileDoc = HydratedDocument<InferSchemaType<typeof storedFileSchema>>;

const studentDocumentSchema = new Schema(
  {
    institutionId: inst,
    studentId: { type: String, index: true },
    fileName: { type: String, required: true },
    type: { type: String, enum: ['report_card', 'marksheet', 'id_proof', 'certificate', 'medical', 'other'], default: 'other' },
    year: { type: String, required: true },
    sizeKb: { type: Number, default: 0 },
    mime: { type: String, enum: ['application/pdf', 'image/jpeg', 'image/png'], required: true },
    fileId: { type: String },
    source: { type: String, enum: DATA_SOURCES, default: 'manual' },
    uploadedByName: { type: String },
    uploadedById: { type: String },
  },
  opts,
);
export const StudentDocumentModel = model('StudentDocument', studentDocumentSchema);
export type StudentDocumentDoc = HydratedDocument<InferSchemaType<typeof studentDocumentSchema>>;

// ---------------------------------------------------------------- Consent

/** Parental consent for one student (DPDP Act 2023: verifiable consent for minors). */
const consentRecordSchema = new Schema(
  {
    institutionId: inst,
    studentId: { type: String, required: true },
    status: { type: String, enum: ['not_sent', 'sent', 'accepted', 'declined'], default: 'not_sent' },
    channel: { type: String, enum: ['sms', 'email', 'whatsapp'] },
    sentAt: { type: Date },
    respondedAt: { type: Date },
    reminders: { type: Number, default: 0 },
    /** Who gave or refused consent, how, and which version of the consent text they saw. */
    respondedBy: { type: String },
    method: { type: String },
    textVersion: { type: String },
    /** SHA-256 of the token in the guardian's consent link (the token itself is never stored). */
    tokenHash: { type: String, index: true, sparse: true },
    tokenExpiresAt: { type: Date },
    history: {
      type: [
        {
          _id: false,
          status: String,
          at: Date,
          channel: String,
          byName: String,
          method: String,
          textVersion: String,
        },
      ],
      default: [],
    },
  },
  opts,
);
consentRecordSchema.index({ institutionId: 1, studentId: 1 }, { unique: true });
export const ConsentRecordModel = model('ConsentRecord', consentRecordSchema);

// ---------------------------------------------------------------- Assessments, counselling, communication

const assessmentSchema = new Schema(
  {
    institutionId: inst,
    key: { type: String, required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    durationMin: { type: Number, default: 15 },
    audience: {
      grades: { type: [String], default: [] },
      sections: { type: [String], default: [] },
    },
    dueDate: { type: String },
  },
  opts,
);
assessmentSchema.index({ institutionId: 1, key: 1 }, { unique: true });
export const AssessmentModel = model('Assessment', assessmentSchema);

const assessmentAssignmentSchema = new Schema(
  {
    institutionId: inst,
    assessmentId: { type: String, required: true },
    studentId: { type: String, required: true },
    status: { type: String, enum: ['assigned', 'in_progress', 'completed'], default: 'assigned' },
    dueDate: { type: String },
    assignedAt: { type: Date, default: () => new Date() },
    completedAt: { type: Date },
    remindedAt: { type: Date },
  },
  opts,
);
assessmentAssignmentSchema.index({ institutionId: 1, assessmentId: 1, studentId: 1 }, { unique: true });
export const AssessmentAssignmentModel = model('AssessmentAssignment', assessmentAssignmentSchema);

const counsellingNoteSchema = new Schema(
  {
    institutionId: inst,
    studentId: { type: String, required: true, index: true },
    authorId: { type: String },
    authorName: { type: String, required: true },
    authorRole: { type: String, required: true },
    text: { type: String, required: true },
    followUp: { due: { type: String }, done: { type: Boolean } },
  },
  opts,
);
export const CounsellingNoteModel = model('CounsellingNote', counsellingNoteSchema);

const counsellingBookingSchema = new Schema(
  {
    institutionId: inst,
    studentId: { type: String, required: true },
    at: { type: Date, required: true },
    mode: { type: String, enum: ['in_person', 'phone', 'voice_ai'], required: true },
    withId: { type: String },
    withName: { type: String, required: true },
    purpose: { type: String, default: 'Follow-up' },
    status: { type: String, enum: ['scheduled', 'done', 'cancelled'], default: 'scheduled' },
  },
  opts,
);
export const CounsellingBookingModel = model('CounsellingBooking', counsellingBookingSchema);

const announcementSchema = new Schema(
  {
    institutionId: inst,
    title: { type: String, required: true },
    body: { type: String, required: true },
    audience: { grades: { type: [String], default: [] }, sections: { type: [String], default: [] } },
    channels: { type: [String], default: ['portal'] },
    sentAt: { type: Date, required: true },
    sentByName: { type: String, required: true },
    recipients: { type: Number, default: 0 },
  },
  opts,
);
export const AnnouncementModel = model('Announcement', announcementSchema);

const messageTemplateSchema = new Schema(
  {
    institutionId: inst,
    name: { type: String, required: true },
    channel: { type: String, enum: ['sms', 'email', 'whatsapp'], required: true },
    body: { type: String, required: true },
  },
  opts,
);
export const MessageTemplateModel = model('MessageTemplate', messageTemplateSchema);

/** In-app notification. `audience` decides who sees it; read state is per user. */
const notificationSchema = new Schema(
  {
    institutionId: inst,
    title: { type: String, required: true },
    body: { type: String, required: true },
    link: { type: String },
    audience: { type: String, enum: ['admins', 'staff', 'user'], default: 'admins' },
    userId: { type: String },
    readBy: { type: [String], default: [] },
    at: { type: Date, default: () => new Date() },
  },
  opts,
);
notificationSchema.index({ institutionId: 1, at: -1 });
export const NotificationModel = model('Notification', notificationSchema);

/** Append-only log of every write: who, what, which record, reason, and whether a user or a sync did it. */
const activityEntrySchema = new Schema(
  {
    institutionId: inst,
    at: { type: Date, default: () => new Date(), index: true },
    actorId: { type: String },
    actorName: { type: String, required: true },
    actorRole: { type: String, required: true },
    category: {
      type: String,
      enum: ['sync', 'marks', 'students', 'consent', 'documents', 'settings', 'auth', 'integrations'],
      required: true,
    },
    action: { type: String, required: true },
    target: { type: String },
    studentId: { type: String, index: true },
    reason: { type: String },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    source: { type: String, enum: ['user', 'sync'], default: 'user' },
  },
  { timestamps: false },
);
activityEntrySchema.index({ institutionId: 1, at: -1 });
export const ActivityEntryModel = model('ActivityEntry', activityEntrySchema);

const columnMappingSchema = new Schema(
  {
    institutionId: inst,
    type: { type: String, required: true },
    mapping: { type: Schema.Types.Mixed, default: {} },
  },
  opts,
);
columnMappingSchema.index({ institutionId: 1, type: 1 }, { unique: true });
export const ColumnMappingModel = model('ColumnMapping', columnMappingSchema);

const dataRequestSchema = new Schema(
  {
    institutionId: inst,
    type: { type: String, enum: ['export', 'deletion'], required: true },
    status: { type: String, enum: ['open', 'in_progress', 'completed', 'rejected', 'scheduled'], default: 'open' },
    requestedById: { type: String },
    requestedByName: { type: String },
    // Handled by the Raahi company (company admin panel)
    assigneeName: { type: String },
    deleteAfter: { type: Date },
    deletedAt: { type: Date },
    exportFileId: { type: String },
    downloadExpiresAt: { type: Date },
    rejectReason: { type: String },
  },
  opts,
);
export const DataRequestModel = model('DataRequest', dataRequestSchema);

const invoiceSchema = new Schema(
  {
    institutionId: inst,
    number: { type: String, required: true },
    date: { type: String, required: true },
    amount: { type: Number, required: true },
    status: { type: String, enum: ['paid', 'due'], default: 'due' },
  },
  opts,
);
export const InvoiceModel = model('Invoice', invoiceSchema);

// ---------------------------------------------------------------- Staff sign-in and invites

const inviteSchema = new Schema(
  {
    institutionId: inst,
    /** SHA-256 of the token in the link; the token itself is never stored. */
    tokenHash: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    email: { type: String, required: true, lowercase: true },
    name: { type: String },
    role: { type: String, required: true },
    assignments: { type: [{ _id: false, classId: String, subjectId: String }], default: [] },
    invitedById: { type: String },
    invitedByName: { type: String },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date },
  },
  opts,
);
export const InviteModel = model('Invite', inviteSchema);

/** A one-time sign-in code sent by email. Expired challenges are removed by a TTL index. */
const otpChallengeSchema = new Schema(
  {
    challengeId: { type: String, required: true, unique: true },
    /** Empty when the email matched no staff account: the challenge then always fails. */
    userId: { type: Schema.Types.ObjectId, ref: 'User' },
    purpose: { type: String, enum: ['sign_in', 'second_factor'], required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    consumedAt: { type: Date },
    expiresAt: { type: Date, required: true },
  },
  opts,
);
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
export const OtpChallengeModel = model('OtpChallenge', otpChallengeSchema);

// ---------------------------------------------------------------- Integrations

const integrationConnectionSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, unique: true },
    providerId: { type: String, required: true },
    /** Which adapter reads the data: mock (demo), rest or file. */
    adapter: { type: String, enum: ['mock', 'rest', 'file'], required: true },
    displayName: { type: String, required: true },
    status: { type: String, enum: ['connected', 'error', 'paused'], default: 'connected' },
    connectedAt: { type: Date, required: true },
    connectedById: { type: String },
    connectedByName: { type: String },
    entities: { type: [String], default: [] },
    frequency: { type: String, enum: ['realtime', 'hourly', 'daily', 'manual'], default: 'daily' },
    lastSyncAt: { type: Date },
    lastSyncStatus: { type: String, enum: ['ok', 'partial', 'failed'] },
    nextSyncAt: { type: Date },
    classMap: { type: Schema.Types.Mixed, default: {} },
    fieldMap: { type: Schema.Types.Mixed, default: {} },
    handlesPromotion: { type: Boolean, default: false },
    /** AES-256-GCM encrypted JSON ({ apiUrl, apiKey }). Never returned in any response. */
    credentials: { type: String, select: false },
  },
  opts,
);
export const IntegrationConnectionModel = model('IntegrationConnection', integrationConnectionSchema);
export type IntegrationConnectionDoc = HydratedDocument<InferSchemaType<typeof integrationConnectionSchema>>;

/** Credentials from a successful "test connection", kept (encrypted) until the admin connects. */
const pendingCredentialSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, unique: true },
    providerId: { type: String, required: true },
    adapter: { type: String, enum: ['mock', 'rest', 'file'], required: true },
    credentials: { type: String },
    expiresAt: { type: Date, required: true },
  },
  opts,
);
pendingCredentialSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const PendingCredentialModel = model('PendingCredential', pendingCredentialSchema);

const syncRunSchema = new Schema(
  {
    institutionId: inst,
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date },
    trigger: { type: String, enum: ['scheduled', 'manual', 'file_drop'], required: true },
    added: { type: Number, default: 0 },
    updated: { type: Number, default: 0 },
    skipped: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    conflicts: { type: Number, default: 0 },
    errors: { type: [{ _id: false, record: String, message: String }], default: [] },
  },
  { ...opts, suppressReservedKeysWarning: true },
);
syncRunSchema.index({ institutionId: 1, startedAt: -1 });
export const SyncRunModel = model('SyncRun', syncRunSchema);

const syncConflictSchema = new Schema(
  {
    institutionId: inst,
    studentId: { type: String, required: true },
    studentName: { type: String },
    classId: { type: String },
    type: { type: String, enum: ['marks', 'contact', 'profile'], required: true },
    /** Student field name, or "marks.<componentId>". */
    field: { type: String, required: true },
    label: { type: String, required: true },
    subjectId: { type: String },
    examId: { type: String },
    raahiValue: { type: String, default: '' },
    raahiChangedBy: { type: String },
    raahiChangedAt: { type: Date },
    schoolValue: { type: String, default: '' },
    schoolChangedBy: { type: String },
    schoolChangedAt: { type: Date },
    status: { type: String, enum: ['open', 'resolved'], default: 'open' },
    resolution: {
      choice: { type: String, enum: ['raahi', 'school', 'custom'] },
      value: String,
      note: String,
      by: String,
      at: Date,
    },
  },
  opts,
);
syncConflictSchema.index({ institutionId: 1, status: 1 });
export const SyncConflictModel = model('SyncConflict', syncConflictSchema);
export type SyncConflictDoc = HydratedDocument<InferSchemaType<typeof syncConflictSchema>>;

import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const institutionSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    /** Numeric-looking code kept as a string, e.g. "123". */
    institutionCode: { type: String, required: true, unique: true, trim: true },
    address: { type: String, trim: true },
    contactEmail: { type: String, trim: true, lowercase: true },
    settings: {
      /** Whether instructors may read student questionnaires. */
      instructorsCanViewInterests: { type: Boolean, default: true },
    },

    // ---- Raahi school profile (shared/types/admin.ts → SchoolProfile) ----
    board: { type: String, enum: ['CBSE', 'ICSE', 'State', 'IB', 'IGCSE', 'Other'], default: 'CBSE' },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    principalName: { type: String, trim: true },
    /** Full number, only ever returned masked. */
    phone: { type: String, trim: true },
    academicYear: { type: String, default: '2026-27' },
    grades: { type: [String], default: [] },
    brandColor: { type: String },
    logoFileId: { type: String },
    reportCard: {
      showRank: { type: Boolean, default: false },
      showAttendance: { type: Boolean, default: true },
      showRemarks: { type: Boolean, default: true },
      signatureName: { type: String, default: '' },
    },
    plan: {
      name: { type: String, default: 'Trial' },
      seats: { type: Number, default: 100 },
      renewsOn: { type: String },
    },
    onboardingComplete: { type: Boolean, default: false },
    onboarding: { type: Schema.Types.Mixed },
    /** Set by the Raahi company admin panel: suspended schools' staff cannot sign in. */
    status: { type: String, enum: ['pending_approval', 'active', 'suspended', 'offboarding', 'offboarded'], default: 'active' },
    /** Why the school was suspended: an overdue payment is lifted automatically once paid. */
    suspendedReason: { type: String },
    suspendedForPayment: { type: Boolean, default: false },
    offboarding: {
      requestedAt: Date,
      deleteAfter: Date,
      exportFirst: Boolean,
      reason: String,
    },
    // Contact and billing (company admin panel)
    contactName: { type: String, trim: true },
    /** Full number, only ever returned masked to schools. */
    contactPhone: { type: String, trim: true },
    billingName: { type: String, trim: true },
    gstin: { type: String, trim: true, uppercase: true },
    /** Per-school feature switches over the plan: { key: { enabled, reason, expiresAt?, by, at } }. */
    featureOverrides: { type: Schema.Types.Mixed, default: {} },
    /** Voice-minute warnings already sent this month ("2026-12:80"). */
    usageWarnings: { type: [String], default: [] },
    gradingScale: { type: Schema.Types.Mixed },
    /** The exam the dashboard and marks screens open on. */
    currentExamId: { type: String },
    /** Version of the parental consent text guardians are shown. */
    consentTextVersion: { type: String, default: 'v1-2026-11' },
    hasDemoData: { type: Boolean, default: false },
    lastActiveAt: { type: Date },
  },
  { timestamps: true },
);

export type Institution = InferSchemaType<typeof institutionSchema>;
export type InstitutionDoc = HydratedDocument<Institution>;
export const InstitutionModel = model('Institution', institutionSchema);

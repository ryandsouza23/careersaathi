/**
 * Raahi Ops (company admin panel) models. Company staff are NOT school users: they live in their own
 * collection, sign in separately, and every write they make goes to the platform audit log.
 * Money is always integer paise (INR). Shapes returned to the panel: company-admin/src/types.
 */
import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

const opts = { timestamps: true, minimize: false } as const;
const schoolRef = { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true } as const;

export const COMPANY_ROLES = ['owner', 'admin', 'finance', 'support', 'viewer'] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];

// ---------------------------------------------------------------- Company staff

const platformUserSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    role: { type: String, enum: COMPANY_ROLES, required: true },
    status: { type: String, enum: ['invited', 'active', 'disabled'], default: 'invited' },
    passwordHash: { type: String, select: false },
    /** AES-256-GCM encrypted base32 TOTP secret. */
    totpSecret: { type: String, select: false },
    mfaEnabled: { type: Boolean, default: false },
    /** Last TOTP time step used, so a code can't be replayed. */
    lastTotpStep: { type: Number, select: false },
    /** SHA-256 of each unused recovery code. */
    recoveryCodeHashes: { type: [String], select: false, default: [] },
    failedAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },
    invitedByName: { type: String },
    lastActiveAt: { type: Date },
  },
  opts,
);
export const PlatformUserModel = model('PlatformUser', platformUserSchema);
export type PlatformUserDoc = HydratedDocument<InferSchemaType<typeof platformUserSchema>>;

/** A signed-in browser session. The JWT carries the session id; revoking it signs the browser out. */
const platformSessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'PlatformUser', required: true, index: true },
    lastSeenAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
    ip: { type: String },
  },
  opts,
);
platformSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 86_400 });
export const PlatformSessionModel = model('PlatformSession', platformSessionSchema);

/** The step between the password and the authenticator code. Not a session. */
const platformChallengeSchema = new Schema(
  {
    challengeId: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'PlatformUser', required: true },
    step: { type: String, enum: ['mfa', 'enrol'], required: true },
    /** Enrolment only: the new secret (encrypted) until the first code proves it works. */
    pendingSecret: { type: String },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  opts,
);
platformChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
export const PlatformChallengeModel = model('PlatformChallenge', platformChallengeSchema);

const platformInviteSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'PlatformUser', required: true },
    invitedByName: { type: String },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date },
  },
  opts,
);
export const PlatformInviteModel = model('PlatformInvite', platformInviteSchema);

// ---------------------------------------------------------------- Plans and subscriptions

export const FEATURE_KEYS = ['voice_calls', 'phone_calls', 'integrations', 'report_card_reading', 'whatsapp', 'sms', 'assessments', 'analytics'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

const planSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    description: { type: String, default: '' },
    /** Paise per period (per seat when per_student). */
    price: { type: Number, required: true, min: 0 },
    period: { type: String, enum: ['yearly', 'monthly'], required: true },
    pricingModel: { type: String, enum: ['per_student', 'flat'], required: true },
    includedSeats: { type: Number, default: 0 },
    limits: {
      voiceMinutes: { type: Number, default: 0 },
      staffAccounts: { type: Number, default: 0 },
      storageGb: { type: Number, default: 0 },
    },
    features: { type: [String], enum: FEATURE_KEYS, default: [] },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    isTrial: { type: Boolean, default: false },
  },
  opts,
);
export const PlanModel = model('Plan', planSchema);
export type PlanDoc = HydratedDocument<InferSchemaType<typeof planSchema>>;

const subscriptionSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, unique: true },
    planId: { type: Schema.Types.ObjectId, ref: 'Plan', required: true },
    planName: { type: String, required: true },
    seats: { type: Number, required: true, min: 0 },
    /** Price for one period after any discount (paise). */
    price: { type: Number, required: true },
    listPrice: { type: Number, required: true },
    discountReason: { type: String },
    period: { type: String, enum: ['yearly', 'monthly'], required: true },
    startedAt: { type: Date, required: true },
    currentPeriodEnd: { type: Date, required: true },
    trialEndsAt: { type: Date },
    status: { type: String, enum: ['trial', 'active', 'past_due', 'suspended', 'cancelled', 'expired'], required: true },
    pastDueSince: { type: Date },
    autoRenew: { type: Boolean, default: true },
    cancelAt: { type: Date },
    pendingChange: {
      planId: { type: Schema.Types.ObjectId, ref: 'Plan' },
      planName: String,
      seats: Number,
      price: Number,
      listPrice: Number,
      discountReason: String,
      at: Date,
    },
    trialReminderSentAt: { type: Date },
    history: { type: [{ _id: false, at: Date, by: String, action: String, detail: String }], default: [] },
  },
  opts,
);
export const SubscriptionModel = model('Subscription', subscriptionSchema);
export type SubscriptionDoc = HydratedDocument<InferSchemaType<typeof subscriptionSchema>>;

// ---------------------------------------------------------------- Invoices

const invoiceLineSchema = new Schema({ description: { type: String, required: true }, quantity: { type: Number, required: true }, unitPrice: { type: Number, required: true }, amount: { type: Number, default: 0 } });

const platformInvoiceSchema = new Schema(
  {
    institutionId: schoolRef,
    subscriptionId: { type: Schema.Types.ObjectId, ref: 'Subscription' },
    kind: { type: String, enum: ['subscription', 'adjustment', 'renewal', 'manual'], default: 'manual' },
    number: { type: String, unique: true, sparse: true },
    status: { type: String, enum: ['draft', 'issued', 'paid', 'overdue', 'void'], default: 'draft', index: true },
    issueDate: { type: Date },
    dueDate: { type: Date },
    seller: { legalName: String, address: String, gstin: String, state: String },
    billingName: { type: String },
    billingAddress: { type: String },
    gstin: { type: String },
    placeOfSupply: { type: String },
    sacCode: { type: String },
    intraState: { type: Boolean, default: true },
    lines: { type: [invoiceLineSchema], default: [] },
    subtotal: { type: Number, default: 0 },
    cgst: { type: Number, default: 0 },
    sgst: { type: Number, default: 0 },
    igst: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    paid: { type: Number, default: 0 },
    balance: { type: Number, default: 0 },
    payments: {
      type: [{ amount: Number, date: Date, method: { type: String, enum: ['bank_transfer', 'upi', 'cheque', 'card', 'other'] }, reference: String, recordedBy: String }],
      default: [],
    },
    voidReason: { type: String },
    sentAt: { type: Date },
    notes: { type: String },
  },
  opts,
);
export const PlatformInvoiceModel = model('PlatformInvoice', platformInvoiceSchema);
export type PlatformInvoiceDoc = HydratedDocument<InferSchemaType<typeof platformInvoiceSchema>>;

// ---------------------------------------------------------------- Support, notes, announcements, settings, audit

const supportSessionSchema = new Schema(
  {
    institutionId: schoolRef,
    staffId: { type: Schema.Types.ObjectId, ref: 'PlatformUser', required: true },
    staffName: { type: String, required: true },
    reason: { type: String, required: true },
    startedAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    endedAt: { type: Date },
    /** SHA-256 of the one-time link token; cleared once used. */
    tokenHash: { type: String, index: true, sparse: true },
    tokenUsedAt: { type: Date },
  },
  opts,
);
export const SupportSessionModel = model('SupportSession', supportSessionSchema);
export type SupportSessionDoc = HydratedDocument<InferSchemaType<typeof supportSessionSchema>>;

const schoolNoteSchema = new Schema(
  { institutionId: schoolRef, text: { type: String, required: true }, byId: { type: String }, byName: { type: String, required: true } },
  opts,
);
export const SchoolNoteModel = model('SchoolNote', schoolNoteSchema);

const platformAnnouncementSchema = new Schema(
  {
    title: { type: String, required: true },
    message: { type: String, required: true },
    audience: { type: { type: String, enum: ['all', 'schools', 'plans'], required: true }, ids: { type: [String], default: [] } },
    channels: { type: [String], enum: ['notification', 'banner'], default: ['banner'] },
    level: { type: String, enum: ['info', 'warning', 'maintenance'], default: 'info' },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    createdByName: { type: String },
    /** When the in-app notifications were sent (once, when the announcement goes live). */
    notifiedAt: { type: Date },
  },
  opts,
);
export const PlatformAnnouncementModel = model('PlatformAnnouncement', platformAnnouncementSchema);

/** One document: Raahi's legal and billing settings. */
const companySettingsSchema = new Schema(
  {
    key: { type: String, default: 'company', unique: true },
    legalName: { type: String, default: 'Raahi Education Private Limited' },
    address: { type: String, default: '' },
    gstin: { type: String, default: '' },
    state: { type: String, default: 'Karnataka' },
    sacCode: { type: String, default: '999293' },
    invoicePrefix: { type: String, default: 'RH' },
    paymentTermsDays: { type: Number, default: 15 },
    defaultTrialDays: { type: Number, default: 30 },
    supportEmail: { type: String, default: '' },
    supportPhone: { type: String, default: '' },
    consentVersions: { type: [{ _id: false, version: String, publishedAt: Date, current: Boolean }], default: [] },
  },
  opts,
);
export const CompanySettingsModel = model('CompanySettings', companySettingsSchema);

/** Append-only log of everything company staff (and platform jobs) do. */
const platformAuditSchema = new Schema(
  {
    at: { type: Date, default: () => new Date(), index: true },
    actorId: { type: String },
    actorName: { type: String, required: true },
    actorRole: { type: String, required: true },
    action: { type: String, required: true },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', index: true },
    schoolName: { type: String },
    reason: { type: String },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    ip: { type: String },
  },
  { timestamps: false },
);
export const PlatformAuditModel = model('PlatformAudit', platformAuditSchema);

/** Messages sent per school per month (usage page). */
const usageCounterSchema = new Schema(
  { institutionId: schoolRef, month: { type: String, required: true }, messages: { type: Number, default: 0 } },
  opts,
);
usageCounterSchema.index({ institutionId: 1, month: 1 }, { unique: true });
export const UsageCounterModel = model('UsageCounter', usageCounterSchema);

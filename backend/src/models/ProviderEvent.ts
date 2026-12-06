import { Schema, model, type InferSchemaType } from 'mongoose';

/** Raw webhook deliveries from Hey Koala, kept 30 days for debugging the integration. */
const providerEventSchema = new Schema({
  provider: { type: String, default: 'heykoala' },
  endpoint: { type: String, enum: ['config', 'events', 'artifacts', 'outbound'], required: true },
  sessionId: { type: String, index: true },
  eventType: { type: String },
  accepted: { type: Boolean, default: true },
  note: { type: String },
  payload: { type: Schema.Types.Mixed },
  receivedAt: { type: Date, default: () => new Date(), expires: 60 * 60 * 24 * 30 },
});

export type ProviderEvent = InferSchemaType<typeof providerEventSchema>;
export const ProviderEventModel = model('ProviderEvent', providerEventSchema);

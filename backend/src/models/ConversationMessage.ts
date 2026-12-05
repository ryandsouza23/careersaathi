import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const conversationMessageSchema = new Schema(
  {
    sessionId: { type: String, required: true, index: true },
    studentId: { type: String, required: true, index: true },
    speaker: { type: String, enum: ['student', 'assistant', 'system'], required: true },
    text: { type: String, required: true },
    timestamp: { type: Date, required: true },
    /** e.g. "heykoala_webhook", "livekit_transcription", "seed". */
    source: { type: String, required: true },
    /** Provider's own ID for the turn/segment, used for de-duplication. */
    providerEventId: { type: String },
    kind: { type: String, enum: ['live', 'post_call'], default: 'live' },
  },
  { timestamps: true },
);

conversationMessageSchema.index({ sessionId: 1, timestamp: 1 });
conversationMessageSchema.index(
  { sessionId: 1, providerEventId: 1 },
  { unique: true, partialFilterExpression: { providerEventId: { $type: 'string' } } },
);

export type ConversationMessage = InferSchemaType<typeof conversationMessageSchema>;
export type ConversationMessageDoc = HydratedDocument<ConversationMessage>;
export const ConversationMessageModel = model('ConversationMessage', conversationMessageSchema);

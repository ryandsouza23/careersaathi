import mongoose, { Schema } from 'mongoose';

interface CounterDoc {
  _id: string;
  seq: number;
}

const Counter =
  (mongoose.models.Counter as mongoose.Model<CounterDoc>) ||
  mongoose.model<CounterDoc>('Counter', new Schema<CounterDoc>({ _id: String, seq: { type: Number, default: 0 } }));

export async function nextCounter(name: string): Promise<number> {
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return doc.seq;
}

/** Make sure the counter is at least `value` (used by the seed so new IDs never collide). */
export async function ensureCounterAtLeast(name: string, value: number) {
  await Counter.updateOne({ _id: name }, { $max: { seq: value } }, { upsert: true });
}

/** Human-readable, sequential counselling session ID: CS-0001, CS-0002, … */
export async function nextSessionId(): Promise<string> {
  const n = await nextCounter('session');
  return `CS-${String(n).padStart(4, '0')}`;
}

export { Counter };

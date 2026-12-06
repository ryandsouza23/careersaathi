/**
 * What happened on a call, step by step (no transcript, no keys, no full phone numbers).
 *   npm run check:call -- CS-0013
 */
import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/database';
import { CounsellingSessionModel, ProviderEventModel } from '../src/models';

async function main() {
  const sessionId = process.argv[2];
  if (!sessionId) {
    console.error('Usage: npm run check:call -- CS-0013');
    process.exit(1);
  }
  await connectDatabase();
  const s = await CounsellingSessionModel.findOne({ sessionId }).lean();
  if (!s) {
    console.error(`No session ${sessionId}.`);
  } else {
    console.log(`\n${sessionId}: ${s.channel ?? 'web'} ${s.direction ?? ''} call for student ${s.studentId}`);
    console.log(`  status ${s.status}, callStatus ${s.callStatus}${s.endReason ? `, endReason ${s.endReason}` : ''}`);
    console.log(`  room ${s.roomName ?? '(none)'}, agent joined: ${s.agentJoinedAt ? new Date(s.agentJoinedAt).toLocaleTimeString() : 'no'}`);
    const events = await ProviderEventModel.find({ $or: [{ sessionId }, ...(s.roomName ? [{ 'payload.room_name': s.roomName }] : [])] })
      .sort({ createdAt: 1 })
      .lean();
    console.log(`\nWhat Hey Koala and the backend exchanged (${events.length}):`);
    if (!events.length) console.log('  nothing: Hey Koala never reached the backend for this call.');
    for (const e of events as Record<string, any>[]) {
      const t = new Date(e.createdAt).toLocaleTimeString();
      const keys = e.payload && typeof e.payload === 'object' ? Object.keys(e.payload).join(', ') : '';
      console.log(`  ${t}  ${e.endpoint.padEnd(8)} ${String(e.eventType ?? '').padEnd(18)} ${e.accepted ? 'accepted' : 'REFUSED '} ${e.note ?? ''}${keys ? `  [fields: ${keys}]` : ''}`);
    }
  }
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});

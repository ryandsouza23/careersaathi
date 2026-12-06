/**
 * What happened on a call, step by step (no transcript, no keys, no full phone numbers).
 *   npm run check:call -- CS-0013
 *   npm run check:call -- CS-0013 --transcript   (also prints what was said; it is private, don't share it)
 */
import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/database';
import { ConversationMessageModel, CounsellingSessionModel, ProviderEventModel } from '../src/models';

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
    console.log(`  identity confirmed: ${s.identityVerified ? 'yes' : 'no'}, summary: ${s.pipelineStatus ?? 'not_started'}`);
    console.log(`  room ${s.roomName ?? '(none)'}, agent joined: ${s.agentJoinedAt ? new Date(s.agentJoinedAt).toLocaleTimeString() : 'no'}`);
    const events = await ProviderEventModel.find({ $or: [{ sessionId }, ...(s.roomName ? [{ 'payload.room_name': s.roomName }] : [])] })
      .sort({ receivedAt: 1 })
      .lean();
    console.log(`\nWhat Hey Koala and the backend exchanged (${events.length}):`);
    if (!events.some((e) => e.endpoint !== 'outbound')) {
      console.log('  Hey Koala never reached the backend for this call (no config request, no call events).');
    }
    for (const e of events as Record<string, any>[]) {
      const t = new Date(e.receivedAt).toLocaleTimeString();
      const keys = e.payload && typeof e.payload === 'object' ? Object.keys(e.payload).join(', ') : '';
      console.log(`  ${t}  ${e.endpoint.padEnd(8)} ${String(e.eventType ?? '').padEnd(18)} ${e.accepted ? 'accepted' : 'REFUSED '} ${e.note ?? ''}${keys ? `  [fields: ${keys}]` : ''}`);
      if (e.endpoint === 'outbound' && e.payload?.response !== undefined) {
        console.log(`           Hey Koala replied to /call: ${JSON.stringify(e.payload.response)}`);
      }
    }
  }
  if (s && process.argv.includes('--transcript')) {
    const lines = await ConversationMessageModel.find({ sessionId }).sort({ timestamp: 1, _id: 1 }).lean();
    console.log(`\nTranscript (${lines.length} lines):`);
    if (!lines.length) console.log('  (none stored)');
    for (const l of lines as Record<string, any>[]) console.log(`  ${String(l.speaker).toUpperCase().padEnd(8)} ${l.text}`);
  }
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});

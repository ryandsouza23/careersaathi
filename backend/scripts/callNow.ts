/**
 * Ring a student now, as a follow-up call would (for testing and the demo).
 *   npm run call:now -- <studentId>
 * Uses the student's registered mobile only. Needs PUBLIC_BACKEND_URL (ngrok) and the backend running,
 * because Hey Koala fetches the agent settings from it when the student answers.
 */
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { env } from '../src/config/environment';
import { heyKoalaConfig } from '../src/config/heykoala';
import { StudentModel } from '../src/models';
import { startOutboundPhoneSession } from '../src/services/counsellingService';
import { outboundConfigured, toE164India } from '../src/services/heykoalaService';
import { AppError } from '../src/utils/apiResponse';
import { maskMobile } from '../src/utils/ids';

async function main() {
  const studentId = process.argv[2];
  if (!studentId) {
    console.error('Usage: npm run call:now -- <studentId>   (e.g. npm run call:now -- 1230001)');
    process.exit(1);
  }
  if (!outboundConfigured()) {
    console.error('Outbound calls are not configured. Set HEYKOALA_FROM_NUMBER (or HEYKOALA_PHONE_NUMBER) and HEYKOALA_OUTBOUND_SIP_TRUNK_ID (or HEYKOALA_SIP_TRUNK_ID).');
    process.exit(1);
  }
  if (!env.PUBLIC_BACKEND_URL) console.warn('Warning: PUBLIC_BACKEND_URL is not set, so Hey Koala cannot reach the backend.');
  await connectDatabase();
  try {
    const student = await StudentModel.findOne({ studentId });
    if (!student) throw new Error(`No student ${studentId}`);
    if (!toE164India(student.registeredMobile ?? '')) {
      throw new Error(
        `${student.name}'s registered mobile (${maskMobile(student.registeredMobile)}) is not a real Indian mobile, e.g. the seed placeholder. ` +
          `Set it with: npm run set:mobile -- ${studentId}   (uses DEMO_STUDENT_MOBILE from .env)`,
      );
    }
    console.log(`Calling ${student.name} on ${maskMobile(student.registeredMobile)} (${heyKoalaConfig.provider})…`);
    const r = await startOutboundPhoneSession(student);
    console.log(`Call placed. Session ${r.sessionId}${r.roomName ? `, room ${r.roomName}` : ''}${r.isMock ? ' (MOCK: no phone rings)' : ''}.`);
  } catch (err) {
    console.error(err instanceof AppError ? `${err.code}: ${err.message}` : (err as Error).message);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

void main();

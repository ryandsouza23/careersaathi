/**
 * Set a student's registered mobile without re-seeding (keeps all calls and history).
 *   npm run set:mobile -- <studentId>            uses DEMO_STUDENT_MOBILE from .env
 *   npm run set:mobile -- <studentId> <mobile>   uses the number given
 */
import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/database';
import { env } from '../src/config/environment';
import { StudentModel } from '../src/models';
import { toE164India } from '../src/services/heykoalaService';
import { maskMobile } from '../src/utils/ids';

async function main() {
  const [studentId, given] = process.argv.slice(2);
  const raw = given ?? env.DEMO_STUDENT_MOBILE;
  if (!studentId || !raw) {
    console.error('Usage: npm run set:mobile -- <studentId> [mobile]   (without a mobile, DEMO_STUDENT_MOBILE from .env is used)');
    process.exit(1);
  }
  const mobile = toE164India(raw);
  if (!mobile) {
    console.error(
      `"${maskMobile(raw)}" is not an Indian mobile number. Use 10 digits starting with 6, 7, 8 or 9 (e.g. 98765 43210 or +91 98765 43210). Landlines cannot be used.`,
    );
    process.exit(1);
  }
  await connectDatabase();
  const res = await StudentModel.updateOne({ studentId }, { registeredMobile: mobile });
  console.log(res.matchedCount ? `Student ${studentId}: registered mobile is now ${maskMobile(mobile)}.` : `No student ${studentId}.`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});

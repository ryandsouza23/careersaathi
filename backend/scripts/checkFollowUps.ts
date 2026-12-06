/**
 * Why was (or wasn't) a follow-up rung?   npm run check:followups -- 1230024
 * Shows the student's follow-ups, anything that would block a call, and what the next check would do.
 */
import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/database';
import { followUpConfig } from '../src/config/followUp';
import { heyKoalaConfig } from '../src/config/heykoala';
import { ACTIVE_SESSION_STATUSES, CounsellingSessionModel, FollowUpModel, ProviderEventModel, StudentModel } from '../src/models';
import { outboundConfigured, toE164India } from '../src/services/heykoalaService';
import { misuseCooldownUntil } from '../src/services/safetyService';
import { maskMobile } from '../src/utils/ids';

const ist = (d?: Date | null) =>
  d ? new Intl.DateTimeFormat('en-IN', { timeZone: followUpConfig.timeZone, dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(d)) : '-';

async function main() {
  const studentId = process.argv[2];
  if (!studentId) {
    console.error('Usage: npm run check:followups -- <studentId>');
    process.exit(1);
  }
  await connectDatabase();
  const now = new Date();
  console.log(`\nNow: ${ist(now)} (India time)`);
  console.log(`FOLLOWUP_AUTO_CALL: ${followUpConfig.autoCall ? 'on' : 'OFF (no calls are placed)'}`);
  console.log(`Outbound phone set up: ${outboundConfigured() ? 'yes' : 'NO (need from-number and SIP trunk id)'}; provider ${heyKoalaConfig.provider}`);
  console.log(`Tries per follow-up: ${followUpConfig.autoCallRetries + 1}, ${followUpConfig.autoCallRetryMinutes} min apart`);

  const student = await StudentModel.findOne({ studentId }).lean();
  if (!student) {
    console.log(`No student ${studentId}.`);
    return mongoose.disconnect();
  }
  const mobileOk = !!toE164India(student.registeredMobile ?? '');
  console.log(`\n${student.name}: mobile ${maskMobile(student.registeredMobile)} ${mobileOk ? '(ok)' : '(NOT a real Indian mobile: run npm run set:mobile)'}`);
  const cooldown = await misuseCooldownUntil(studentId);
  if (cooldown) console.log(`Misuse cool-down until ${ist(cooldown)}: no calls until then.`);
  const active = await CounsellingSessionModel.find({ studentId, status: { $in: ACTIVE_SESSION_STATUSES } }).lean();
  for (const a of active) {
    console.log(`Open call ${a.sessionId} (${a.channel ?? 'web'} ${a.direction ?? ''}, ${a.status}, requested ${ist(a.requestedAt)}): blocks a new call until it ends.`);
  }

  const items = await FollowUpModel.find({ studentId }).sort({ scheduledFor: -1 }).limit(5).lean();
  console.log(`\nLatest follow-ups (${items.length}):`);
  for (const f of items as Record<string, any>[]) {
    console.log(`  ${String(f._id)}  ${f.status.padEnd(9)} for ${ist(f.scheduledFor)}  channel ${f.channel}  tries ${f.autoCallAttempts ?? 0}, last ${ist(f.lastAutoCallAt)}  booked in ${f.sessionId ?? '-'}`);
    // Every call placed for this follow-up, and what happened to it.
    const placed = await ProviderEventModel.find({ endpoint: 'outbound', note: `follow-up ${String(f._id)}` }).sort({ receivedAt: 1 }).lean();
    for (const p of placed as Record<string, any>[]) {
      const sess = await CounsellingSessionModel.findOne({ sessionId: p.sessionId }).lean();
      const ev = await ProviderEventModel.find({ sessionId: p.sessionId, endpoint: { $in: ['config', 'events'] } }).sort({ receivedAt: 1 }).lean();
      const steps = (ev as Record<string, any>[]).map((e) => `${e.eventType}${e.accepted ? '' : ' REFUSED'}${e.accepted || !e.note ? '' : ` (${e.note})`}`).join(' > ');
      console.log(
        `    call ${p.sessionId} ${p.eventType === 'call_failed' ? `FAILED (${p.payload?.code}: ${p.payload?.message})` : 'placed'} ${ist(p.receivedAt)}: ${sess?.status ?? '?'}${sess?.endReason ? ` (${sess.endReason})` : ''}, ` +
          `student confirmed: ${sess?.identityVerified ? 'yes' : 'no'}; Hey Koala: ${steps || 'never contacted the backend'}`,
      );
    }
    if (f.status !== 'scheduled') continue;
    const reasons: string[] = [];
    if (+new Date(f.scheduledFor) > +now) reasons.push('not due yet');
    if (+new Date(f.scheduledFor) < +now - 60 * 60_000) reasons.push('more than an hour late: no longer rung');
    if ((f.autoCallAttempts ?? 0) >= followUpConfig.autoCallRetries + 1) reasons.push('all tries used');
    else if (f.lastAutoCallAt && +now - +new Date(f.lastAutoCallAt) < followUpConfig.autoCallRetryMinutes * 60_000) {
      reasons.push(`next try at ${ist(new Date(+new Date(f.lastAutoCallAt) + followUpConfig.autoCallRetryMinutes * 60_000))}`);
    }
    if (!followUpConfig.autoCall) reasons.push('FOLLOWUP_AUTO_CALL is off');
    if (!outboundConfigured()) reasons.push('outbound phone not set up');
    if (!mobileOk) reasons.push('no valid mobile');
    if (cooldown) reasons.push('misuse cool-down');
    if (active.length) reasons.push(`open call ${active.map((a) => a.sessionId).join(', ')}`);
    console.log(`    -> ${reasons.length ? `would NOT ring: ${reasons.join('; ')}` : 'would ring at the next check (within a minute, if the backend is running)'}`);
  }
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});

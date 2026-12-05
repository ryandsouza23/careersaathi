/**
 * Shows what Hey Koala returns for one call's recording + transcript, without printing signed links.
 *   npm run check:recording -- CS-0010
 */
import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/database';
import { heyKoalaConfig } from '../src/config/heykoala';
import { CounsellingSessionModel, ConversationMessageModel } from '../src/models';
import { parseTranscriptFile, pickArtifactUrls } from '../src/services/callArtifactsService';

const hide = (v: unknown): unknown =>
  typeof v === 'string' && /^https?:/.test(v)
    ? '[link]'
    : Array.isArray(v)
      ? v.map(hide)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hide(x)]))
        : v;

async function main() {
  const sessionId = process.argv[2];
  if (!sessionId) throw new Error('Usage: npm run check:recording -- CS-0010');
  await connectDatabase();
  const s = await CounsellingSessionModel.findOne({ sessionId }).lean();
  if (!s) throw new Error(`No session ${sessionId}`);
  const stored = await ConversationMessageModel.countDocuments({ sessionId, speaker: { $ne: 'system' } });
  console.log(`\nSession ${sessionId}: channel=${s.channel} status=${s.status} pipeline=${s.pipelineStatus}`);
  console.log(`  room_name: ${s.roomName ?? '(none — the call was never linked to a room)'}`);
  console.log(`  transcript lines stored: ${stored}, fetch attempts: ${s.transcriptFetchAttempts ?? 0}`);
  if (s.pipelineError) console.log(`  last pipeline error: ${s.pipelineError}`);
  if (!s.roomName) return;

  const url = `${heyKoalaConfig.baseUrl}${heyKoalaConfig.artifactsPath}?room_name=${encodeURIComponent(s.roomName)}`;
  console.log(`\nGET ${heyKoalaConfig.baseUrl}${heyKoalaConfig.artifactsPath}?room_name=…`);
  const res = await fetch(url, { headers: { 'X-API-Key': heyKoalaConfig.apiKey ?? '', Accept: 'application/json' } });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  console.log(`  HTTP ${res.status}`);
  console.log('  reply (links hidden):', JSON.stringify(hide(body), null, 2).slice(0, 1500));
  const found = pickArtifactUrls(body);
  console.log(`  recording link found: ${!!found.recordingUrl}, transcript link found: ${!!found.transcriptUrl}`);
  if (!found.transcriptUrl) return;

  const t = await fetch(found.transcriptUrl);
  const file = await t.text();
  console.log(`\nTranscript file: HTTP ${t.status}, ${file.length} characters`);
  console.log('  starts with:', JSON.stringify(file.slice(0, 300)));
  const turns = parseTranscriptFile(file, 'check');
  console.log(`  readable turns: ${turns.length} (${turns.filter((x) => x.speaker === 'assistant').length} CareerSaathi, ${turns.filter((x) => x.speaker === 'student').length} student)`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());

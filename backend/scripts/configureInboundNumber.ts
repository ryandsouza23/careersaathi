/**
 * Connects the event phone number to this backend (Hey Koala "Configure a new inbound phone number").
 *   npm run phone:inbound
 * Uses HEYKOALA_PHONE_NUMBER, PUBLIC_BACKEND_URL and HEYKOALA_WEBHOOK_SECRET from .env.
 * Prints the sip_trunk_id and dispatch_rule_id to keep (needed to update or delete it later).
 */
import { env } from '../src/config/environment';
import { heyKoalaConfig, webhookUrl } from '../src/config/heykoala';

/** Path of the endpoint, from https://worker.heykoala.ai/docs (filled in once confirmed). */
export const INBOUND_CONFIGURE_PATH: string | undefined = undefined;

export function buildInboundBody() {
  return {
    phone_number: heyKoalaConfig.phoneNumber,
    webhook_url: webhookUrl('/api/voice/config'),
    provider: env.HEYKOALA_PHONE_PROVIDER,
    noise_cancellation: heyKoalaConfig.noiseCancellation.enabled === 'true',
    noise_cancellation_provider: heyKoalaConfig.noiseCancellation.provider,
    noise_cancellation_level: Number(heyKoalaConfig.noiseCancellation.level),
    recording_disclosure: env.HEYKOALA_RECORDING_DISCLOSURE,
  };
}

async function main() {
  const problems: string[] = [];
  if (!INBOUND_CONFIGURE_PATH) problems.push('The endpoint path is not filled in yet (scripts/configureInboundNumber.ts).');
  if (!heyKoalaConfig.apiKey) problems.push('HEYKOALA_API_KEY is empty in .env');
  if (!heyKoalaConfig.baseUrl) problems.push('HEYKOALA_BASE_URL is empty in .env');
  if (!heyKoalaConfig.phoneNumber) problems.push('HEYKOALA_PHONE_NUMBER is empty in .env');
  if (!env.PUBLIC_BACKEND_URL?.startsWith('https://')) problems.push('PUBLIC_BACKEND_URL must be your https:// ngrok (or hosted) address');
  if (!heyKoalaConfig.webhookSecret) problems.push('HEYKOALA_WEBHOOK_SECRET is empty in .env');
  if (problems.length) {
    console.error(`Cannot configure the phone number yet:\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }

  const body = buildInboundBody();
  console.log(`Connecting ${body.phone_number} to ${env.PUBLIC_BACKEND_URL}/api/voice/config …`);
  const res = await fetch(`${heyKoalaConfig.baseUrl}${INBOUND_CONFIGURE_PATH}`, {
    method: 'POST',
    headers: { 'X-API-Key': heyKoalaConfig.apiKey!, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    console.error(`Hey Koala refused (HTTP ${res.status}):`, JSON.stringify(data?.detail ?? data?.message ?? data));
    process.exit(1);
  }
  console.log('\nDone. Calls to this number now reach CareerSaathi.');
  console.log(`  sip_trunk_id:     ${data?.sip_trunk_id}`);
  console.log(`  dispatch_rule_id: ${data?.dispatch_rule_id}`);
  console.log('Add both to backend/.env (HEYKOALA_SIP_TRUNK_ID, HEYKOALA_DISPATCH_RULE_ID) and keep them private.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

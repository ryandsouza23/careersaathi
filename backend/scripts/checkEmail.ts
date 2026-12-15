/**
 * Sends one test email through Brevo:  npm run check:email -- you@example.com
 * Uses BREVO_API_KEY, EMAIL_FROM and EMAIL_FROM_NAME from .env (EMAIL_PROVIDER does not need to be set).
 */
import { env } from '../src/config/environment';
import { BrevoEmailSender } from '../src/services/messagingService';

async function main() {
  const to = process.argv[2];
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new Error('Give the address to send to: npm run check:email -- you@example.com');
  if (!env.BREVO_API_KEY || !env.EMAIL_FROM) throw new Error('Set BREVO_API_KEY and EMAIL_FROM in backend/.env first.');
  const sender = new BrevoEmailSender(env.BREVO_API_KEY, { email: env.EMAIL_FROM, name: env.EMAIL_FROM_NAME });
  const result = await sender.send({ channel: 'email', to, subject: 'Raahi test email', text: 'This is a test email from the Raahi backend. Email sending works.', template: 'check_email' });
  if (!result.queued) throw new Error('Brevo did not accept the email. Check the API key and that EMAIL_FROM is a verified sender in Brevo.');
  console.log('Brevo accepted the email. Check the inbox (and the spam folder).');
}

main().catch((err) => {
  console.error('Email check failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});

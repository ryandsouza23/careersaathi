/**
 * Interactive helper that writes backend/.env for people who are not developers.
 *   npm run setup
 * Generates the secrets itself; asks only for things it cannot know.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const ENV_PATH = path.resolve(__dirname, '../.env');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const lines: string[] = [];
let waiting: ((l: string) => void) | null = null;
rl.on('line', (l) => (waiting ? (waiting(l), (waiting = null)) : lines.push(l)));

function ask(question: string, opts: { secret?: boolean } = {}): Promise<string> {
  process.stdout.write(question);
  const out = process.stdout as NodeJS.WriteStream & { _origWrite?: typeof process.stdout.write };
  if (opts.secret && process.stdin.isTTY) {
    // Hide what is typed: print nothing until Enter.
    out._origWrite = out.write;
    (out as any).write = (chunk: string) => (chunk.includes('\n') ? out._origWrite!.call(out, '\n') : true);
  }
  return new Promise((resolve) => {
    const done = (l: string) => {
      if (out._origWrite) {
        out.write = out._origWrite;
        delete out._origWrite;
      }
      resolve(l.trim());
    };
    if (lines.length) done(lines.shift()!);
    else waiting = done;
  });
}

const random = (bytes: number) => crypto.randomBytes(bytes).toString('hex');

function withDatabaseName(uri: string) {
  // mongodb+srv://user:pass@cluster.x.mongodb.net/?appName=… → …mongodb.net/careersaathi?appName=…
  const m = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(\/[^?]*)?(\?.*)?$/.exec(uri);
  if (!m) return uri;
  const dbPath = m[2] && m[2] !== '/' ? m[2] : '/careersaathi';
  return `${m[1]}${dbPath}${m[3] ?? ''}`;
}

async function main() {
  console.log('\nCareerSaathi setup: this writes the settings file backend/.env\n');

  if (fs.existsSync(ENV_PATH)) {
    const again = await ask('A settings file already exists. Replace it? (yes/no): ');
    if (!/^y/i.test(again)) {
      console.log('Nothing changed.');
      return;
    }
    fs.copyFileSync(ENV_PATH, `${ENV_PATH}.backup`);
    console.log('Old file saved as .env.backup\n');
  }

  let mongo = '';
  while (!/^mongodb(\+srv)?:\/\//.test(mongo)) {
    mongo = await ask('1) Paste your MongoDB connection string (starts with mongodb+srv://): ');
    if (mongo && !/^mongodb(\+srv)?:\/\//.test(mongo)) console.log('   That does not look like a MongoDB connection string. Try again.');
  }
  // Fill in Atlas placeholders for the user, URL-encoding so special characters cannot break the address.
  if (/<db_username>|<username>/.test(mongo)) {
    const user = await ask('   Database username (from Atlas > Database Access): ');
    mongo = mongo.replace(/<db_username>|<username>/, encodeURIComponent(user));
  }
  if (/<db_password>|<password>/.test(mongo)) {
    const pw = await ask('   Database user password (it will not be shown): ', { secret: true });
    mongo = mongo.replace(/<db_password>|<password>/, encodeURIComponent(pw));
  }
  mongo = withDatabaseName(mongo);

  const real = /^y/i.test(await ask('2) Use the real AI (OpenRouter key from the ForgeX email)? (yes/no): '));
  const openRouterKey = real ? await ask('   Paste the OpenRouter key (it will not be shown): ', { secret: true }) : '';

  const voice = /^y/i.test(await ask('3) Use real Hey Koala voice calls? Needs ngrok, see the guide (yes/no): '));
  let heyKoalaKey = '';
  let livekitUrl = '';
  let publicUrl = '';
  if (voice) {
    heyKoalaKey = await ask('   Paste the Hey Koala API key (it will not be shown): ', { secret: true });
    publicUrl = (await ask('   Paste your ngrok https address (or press Enter to add it later): ')).replace(/\/$/, '');
    livekitUrl = await ask('   LiveKit URL starting with wss:// (press Enter if you do not have it yet): ');
  }

  const password = `Demo-${random(4)}`;
  const env = `# Written by "npm run setup" on ${new Date().toISOString().slice(0, 10)}. Never share or commit this file.
NODE_ENV=development
PORT=5000
LOG_LEVEL=info
FRONTEND_URL=http://localhost:5173
PUBLIC_BACKEND_URL=${publicUrl}
COOKIE_SAMESITE=lax
COOKIE_SECURE=false

MONGODB_URI=${mongo}
JWT_SECRET=${random(32)}

VOICE_PROVIDER=${voice ? 'heykoala' : 'mock'}
HEYKOALA_API_KEY=${heyKoalaKey}
HEYKOALA_BASE_URL=https://worker.heykoala.ai
HEYKOALA_WEBHOOK_SECRET=${random(24)}
HEYKOALA_LIVEKIT_URL=${livekitUrl}
HEYKOALA_LLM_PROVIDER=
HEYKOALA_LLM_MODEL=

AI_PROVIDER=${real ? 'openrouter' : 'mock'}
OPENROUTER_API_KEY=${openRouterKey}
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
OPENROUTER_MODEL=anthropic/claude-haiku-5.5
OPENROUTER_PROVIDER=amazon-bedrock

SEED_DEMO_PASSWORD=${password}
DEMO_STUDENT_MOBILE=
`;
  fs.writeFileSync(ENV_PATH, env, { mode: 0o600 });

  console.log('\nDone. Settings saved.');
  console.log(`\n  Demo password for every account:  ${password}`);
  console.log('  (write it down; it is also in backend/.env as SEED_DEMO_PASSWORD)\n');
  console.log(`  AI:     ${real ? 'real (OpenRouter -> AWS Bedrock)' : 'demo mode (placeholder summaries)'}`);
  console.log(`  Voice:  ${voice ? 'real Hey Koala calls' : 'demo mode (no agent joins the call)'}`);
  console.log('\nNext: npm run seed\n');
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => rl.close());

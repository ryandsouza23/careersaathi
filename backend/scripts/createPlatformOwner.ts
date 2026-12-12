/**
 * Creates the first Raahi Ops owner and prints a one-time setup link (no default passwords).
 *   npm run platform:create-owner -- --email you@company.com --name "Your Name"
 * The link opens the panel's invite page: set a password, then set up the authenticator app.
 */
import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/database';
import { PlatformUserModel } from '../src/models';
import { createPlatformInvite, platformInviteLink } from '../src/services/platform/platformAuth';
import { platformAudit } from '../src/services/platform/platformAudit';

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg('email')?.trim().toLowerCase();
  const name = arg('name')?.trim();
  if (!email || !/^\S+@\S+\.\S+$/.test(email) || !name) {
    console.error('Usage: npm run platform:create-owner -- --email you@company.com --name "Your Name"');
    process.exit(1);
  }
  await connectDatabase();
  let user = await PlatformUserModel.findOne({ email });
  if (user?.status === 'active') {
    console.error(`${email} is already an active Raahi Ops user. Use the panel's Team page to change roles.`);
    process.exitCode = 1;
  } else {
    user ??= await PlatformUserModel.create({ name, email, role: 'owner', status: 'invited', invitedByName: 'Setup script' });
    user.role = 'owner';
    await user.save();
    const token = await createPlatformInvite(user._id, 'Setup script');
    await platformAudit({ system: 'Setup script' }, { action: `Created owner invite for ${email}` });
    console.log(`\nOwner invite for ${name} <${email}> (valid 7 days, one use):\n\n  ${platformInviteLink(token)}\n`);
  }
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});

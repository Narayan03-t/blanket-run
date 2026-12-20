import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { User, USER_ROLES } from '../models/User.js';
import { normalizeEmail } from '../validators/authValidators.js';

function getArgValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1 || index + 1 >= process.argv.length) {
    return '';
  }
  return process.argv[index + 1];
}

async function main() {
  const email = normalizeEmail(getArgValue('--email'));
  const role = getArgValue('--role').trim().toLowerCase();

  if (!email || !USER_ROLES.includes(role)) {
    console.error(
      `Usage: node src/scripts/setUserRole.js --email <existing-user@example.com> --role <${USER_ROLES.join('|')}>`
    );
    process.exitCode = 1;
    return;
  }

  if (!env.mongoUri) {
    console.error('MONGODB_URI is not configured in backend/.env.');
    process.exitCode = 1;
    return;
  }

  const dbResult = await connectDatabase();
  if (!dbResult.connected) {
    console.error(dbResult.message);
    process.exitCode = 1;
    return;
  }

  try {
    const user = await User.findOneAndUpdate(
      { email },
      { $set: { role } },
      { returnDocument: 'after' }
    );

    if (!user) {
      console.error(`No user found with email: ${email}`);
      process.exitCode = 1;
      return;
    }

    console.log(`Updated role for ${user.email} -> ${user.role}`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error) => {
  console.error('Failed to update user role:', error.message);
  process.exit(1);
});

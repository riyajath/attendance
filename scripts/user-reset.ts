import { deriveClientDigest, hashServerDigest, randomHex } from '../shared/crypto';
import { PBKDF2_ITERATIONS } from '../shared/constants';
import { normalizeUsername, validatePassword } from '../shared/validation';
import { executeD1Sql, parseCliArgs, queryD1Json, sqlQuote } from './d1-cli';

/**
 * FR-013: Reset a USER account password and revoke all active sessions.
 * Usage: npm run user:reset -- --username alice --password "new-strong-pass" [--remote]
 */
async function main() {
  const { flags } = parseCliArgs(process.argv.slice(2));
  const remote = Boolean(flags.remote);
  const rawUsername = typeof flags.username === 'string' ? flags.username : '';
  const password = typeof flags.password === 'string' ? flags.password : '';

  if (!rawUsername.trim()) {
    console.error('Error: --username is required.');
    process.exit(1);
  }
  const pErr = validatePassword(password);
  if (pErr) {
    console.error(`Error: ${pErr}`);
    process.exit(1);
  }

  const username = normalizeUsername(rawUsername);
  const existing = queryD1Json<{ id: number }>(
    `SELECT id FROM users WHERE username = ${sqlQuote(username)};`,
    { remote },
  );
  if (existing.length === 0) {
    console.error(`Error: Username "${username}" not found. Nothing changed.`);
    process.exit(1);
  }

  const userId = existing[0].id;
  const passwordSalt = randomHex(16);
  const serverSalt = randomHex(16);
  const clientDigest = await deriveClientDigest(password, passwordSalt, PBKDF2_ITERATIONS);
  const passwordHash = await hashServerDigest(serverSalt, clientDigest);
  const now = new Date().toISOString();

  executeD1Sql(
    `UPDATE users SET password_salt = ${sqlQuote(passwordSalt)}, server_salt = ${sqlQuote(serverSalt)}, ` +
      `password_hash = ${sqlQuote(passwordHash)}, failed_attempts = 0, locked_until = NULL, updated_at = ${sqlQuote(now)} ` +
      `WHERE id = ${sqlQuote(userId)};\n` +
      `DELETE FROM sessions WHERE user_id = ${sqlQuote(userId)};`,
    { remote },
  );
  console.log(`Password reset and sessions cleared for "${username}".`);
}

main();

import { deriveClientDigest, hashServerDigest, randomHex } from '../shared/crypto';
import { PBKDF2_ITERATIONS } from '../shared/constants';
import { normalizeUsername, validatePassword, validateUsername } from '../shared/validation';
import { executeD1Sql, parseCliArgs, queryD1Json, sqlQuote } from './d1-cli';

/**
 * FR-013: Create a USER account.
 * Usage: npm run user:add -- --username alice --password "strong-pass" [--remote]
 */
async function main() {
  const { flags } = parseCliArgs(process.argv.slice(2));
  const remote = Boolean(flags.remote);
  const rawUsername = typeof flags.username === 'string' ? flags.username : '';
  const password = typeof flags.password === 'string' ? flags.password : '';

  const uErr = validateUsername(rawUsername);
  if (uErr) {
    console.error(`Error: ${uErr}`);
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
  if (existing.length > 0) {
    console.error(`Error: Username "${username}" already exists. Nothing changed.`);
    process.exit(1);
  }

  const passwordSalt = randomHex(16);
  const serverSalt = randomHex(16);
  const clientDigest = await deriveClientDigest(password, passwordSalt, PBKDF2_ITERATIONS);
  const passwordHash = await hashServerDigest(serverSalt, clientDigest);
  const now = new Date().toISOString();

  executeD1Sql(
    `INSERT INTO users (username, password_salt, server_salt, password_hash, enabled, failed_attempts, locked_until, created_at, updated_at) ` +
      `VALUES (${sqlQuote(username)}, ${sqlQuote(passwordSalt)}, ${sqlQuote(serverSalt)}, ${sqlQuote(passwordHash)}, 1, 0, NULL, ${sqlQuote(now)}, ${sqlQuote(now)});`,
    { remote },
  );
  console.log(`Created USER account "${username}".`);
}

main();

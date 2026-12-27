import { normalizeUsername } from '../shared/validation';
import { executeD1Sql, parseCliArgs, queryD1Json, sqlQuote } from './d1-cli';

/**
 * FR-013: Disable a USER account and revoke all active sessions.
 * Usage: npm run user:disable -- --username alice [--remote]
 */
function main() {
  const { flags } = parseCliArgs(process.argv.slice(2));
  const remote = Boolean(flags.remote);
  const rawUsername = typeof flags.username === 'string' ? flags.username : '';

  if (!rawUsername.trim()) {
    console.error('Error: --username is required.');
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
  const now = new Date().toISOString();
  executeD1Sql(
    `UPDATE users SET enabled = 0, updated_at = ${sqlQuote(now)} WHERE id = ${sqlQuote(userId)};\n` +
      `DELETE FROM sessions WHERE user_id = ${sqlQuote(userId)};`,
    { remote },
  );
  console.log(`Disabled account and cleared sessions for "${username}".`);
}

main();

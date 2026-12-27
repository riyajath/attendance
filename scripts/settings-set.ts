import { isValidDateStr, isValidTimeStr, isValidTimeZone } from '../shared/date';
import { executeD1Sql, parseCliArgs, sqlQuote } from './d1-cli';

/**
 * FR-013: Update forward-only settings (timezone, cutoff_time, go_live_date).
 * Usage: npm run settings:set -- --key cutoff_time --value 10:00 [--remote]
 */
function main() {
  const { flags } = parseCliArgs(process.argv.slice(2));
  const remote = Boolean(flags.remote);
  const key = typeof flags.key === 'string' ? flags.key.trim() : '';
  const value = typeof flags.value === 'string' ? flags.value.trim() : '';

  if (key === 'timezone') {
    if (!isValidTimeZone(value)) {
      console.error(`Error: Invalid IANA time zone "${value}".`);
      process.exit(1);
    }
  } else if (key === 'cutoff_time') {
    if (!isValidTimeStr(value)) {
      console.error(`Error: Invalid cutoff_time "${value}". Use HH:MM (24-hour).`);
      process.exit(1);
    }
  } else if (key === 'go_live_date') {
    if (!isValidDateStr(value)) {
      console.error(`Error: Invalid go_live_date "${value}". Use YYYY-MM-DD.`);
      process.exit(1);
    }
  } else {
    console.error('Error: --key must be one of: timezone, cutoff_time, go_live_date.');
    process.exit(1);
  }

  const now = new Date().toISOString();
  executeD1Sql(
    `INSERT INTO settings (key, value, updated_at) VALUES (${sqlQuote(key)}, ${sqlQuote(value)}, ${sqlQuote(now)}) ` +
      `ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
    { remote },
  );
  console.log(`Updated setting "${key}" = "${value}" (applies forward only).`);
}

main();

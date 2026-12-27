import { executeD1Sql, parseCliArgs, queryD1Json, sqlQuote } from './d1-cli';

/**
 * FR-013: Hide a status type from new selection (never deletes existing history).
 * Usage: npm run status:hide -- --code SP [--remote]
 */
function main() {
  const { flags } = parseCliArgs(process.argv.slice(2));
  const remote = Boolean(flags.remote);
  const code = typeof flags.code === 'string' ? flags.code.trim().toUpperCase() : '';

  if (!code) {
    console.error('Error: --code is required.');
    process.exit(1);
  }
  if (code === 'HOLIDAY' || code === 'V') {
    console.error(`Error: System status "${code}" cannot be hidden.`);
    process.exit(1);
  }

  const existing = queryD1Json<{ code: string }>(
    `SELECT code FROM status_types WHERE code = ${sqlQuote(code)};`,
    { remote },
  );
  if (existing.length === 0) {
    console.error(`Error: Status code "${code}" not found. Nothing changed.`);
    process.exit(1);
  }

  executeD1Sql(
    `UPDATE status_types SET is_hidden = 1, is_selectable = 0 WHERE code = ${sqlQuote(code)};`,
    { remote },
  );
  console.log(`Hidden status type "${code}". Existing entries continue to display it.`);
}

main();

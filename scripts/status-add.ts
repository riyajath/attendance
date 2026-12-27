import { executeD1Sql, parseCliArgs, queryD1Json, sqlQuote } from './d1-cli';

/**
 * FR-013: Add a new status type.
 * Usage: npm run status:add -- --code OD --name "Official Duty" [--carry-forward] [--remote]
 */
function main() {
  const { flags } = parseCliArgs(process.argv.slice(2));
  const remote = Boolean(flags.remote);
  const code = typeof flags.code === 'string' ? flags.code.trim().toUpperCase() : '';
  const name = typeof flags.name === 'string' ? flags.name.trim() : '';
  const carry = flags['carry-forward'] ? 1 : 0;

  if (!/^[A-Z0-9_]{1,12}$/.test(code)) {
    console.error('Error: --code must be 1–12 uppercase letters/digits/underscore.');
    process.exit(1);
  }
  if (!name) {
    console.error('Error: --name is required.');
    process.exit(1);
  }

  const existing = queryD1Json<{ code: string }>(
    `SELECT code FROM status_types WHERE code = ${sqlQuote(code)};`,
    { remote },
  );
  if (existing.length > 0) {
    console.error(`Error: Status code "${code}" already exists. Nothing changed.`);
    process.exit(1);
  }

  const maxOrder = queryD1Json<{ m: number }>(
    'SELECT COALESCE(MAX(sort_order), 0) AS m FROM status_types;',
    { remote },
  );
  const sortOrder = (maxOrder[0]?.m ?? 0) + 1;

  executeD1Sql(
    `INSERT INTO status_types (code, full_name, is_selectable, auto_carry_forward, is_hidden, sort_order) ` +
      `VALUES (${sqlQuote(code)}, ${sqlQuote(name)}, 1, ${carry}, 0, ${sqlQuote(sortOrder)});`,
    { remote },
  );
  console.log(`Added status type "${code}" (${name}).`);
}

main();

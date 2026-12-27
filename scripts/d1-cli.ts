import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WRANGLER_BIN = fileURLToPath(
  new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url),
);

export function sqlQuote(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Invalid numeric SQL value');
    return String(value);
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

export function parseCliArgs(argv: string[]): {
  flags: Record<string, string | boolean>;
  positionals: string[];
} {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { flags, positionals };
}

export interface D1ExecOptions {
  remote?: boolean;
  dbName?: string;
}

export function executeD1Sql(sql: string, opts: D1ExecOptions = {}): string {
  const dbName = opts.dbName ?? 'attendance-db';
  const dir = mkdtempSync(join(tmpdir(), 'att-d1-'));
  const file = join(dir, 'query.sql');
  writeFileSync(file, sql, 'utf8');
  try {
    const args = [
      WRANGLER_BIN,
      'd1',
      'execute',
      dbName,
      opts.remote ? '--remote' : '--local',
      `--file=${file}`,
      '--json',
    ];
    return execFileSync(process.execPath, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err: unknown) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    throw new Error(e.stderr || e.stdout || e.message || 'D1 command failed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function queryD1Json<T = Record<string, unknown>>(
  sql: string,
  opts: D1ExecOptions = {},
): T[] {
  const dbName = opts.dbName ?? 'attendance-db';
  const args = [
    WRANGLER_BIN,
    'd1',
    'execute',
    dbName,
    opts.remote ? '--remote' : '--local',
    `--command=${sql}`,
    '--json',
  ];
  let raw: string;
  try {
    raw = execFileSync(process.execPath, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (err: unknown) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    throw new Error(e.stderr || e.stdout || e.message || 'D1 command failed');
  }
  const jsonStart = raw.search(/^\s*\[/m);
  const payload = jsonStart >= 0 ? raw.slice(jsonStart) : raw;
  const parsed = JSON.parse(payload) as Array<{ results?: T[]; success?: boolean }>;
  if (!Array.isArray(parsed) || parsed.length === 0) return [];
  return parsed[0].results ?? [];
}

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const scriptPath = path.resolve(import.meta.dirname, './baseline-status.ts');

const runWithTTY = (args: string[], noColor?: string) => {
  const env = { ...process.env };
  if (noColor !== undefined) env.NO_COLOR = noColor;
  else delete env.NO_COLOR;

  return spawnSync(process.execPath, [
    '--input-type=module',
    '--eval',
    "import { pathToFileURL } from 'node:url'; Object.defineProperty(process.stdout, 'isTTY', { value: true }); await import(pathToFileURL(process.argv[1]).href);",
    scriptPath,
    ...args
  ], { encoding: 'utf8', env });
};

describe('baseline-status CLI', () => {
  const runCLI = (args: string[]) => {
    const result = spawnSync('node', [scriptPath, ...args], {
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' } // Ensure no colors in tests
    });
    return result;
  };

  it('prints usage when no arguments provided', () => {
    const { stdout } = runCLI([]);
    assert.ok(stdout.includes('Usage: pnpm baselinestatus'));
  });

  it('filters by query and outputs markdown table', () => {
    const { stdout } = runCLI(['overflow']);
    assert.ok(stdout.includes('| web-feature-id'));
    assert.ok(stdout.includes('| overflow '));
    assert.ok(stdout.includes('| overflow-clip '));
  });

  it('outputs JSON when --json flag is provided', () => {
    const { stdout } = runCLI(['overflow', '--json']);
    const data = JSON.parse(stdout);
    assert.ok(Array.isArray(data));
    assert.ok(data.length > 0);
    assert.ok('featureId' in data[0]);
    assert.ok('baseline' in data[0]);
  });

  it('outputs empty array for no matches in JSON mode', () => {
    const { stdout } = runCLI(['nonexistentfeaturexyz', '--json']);
    assert.strictEqual(stdout.trim(), '[]');
  });

  it('omits Safari iOS column when versions match', () => {
    const { stdout } = runCLI(['overflow-clip']);
    assert.ok(stdout.includes('Safari'));
    assert.ok(!stdout.includes('Safari iOS'));
  });

  it('includes Safari iOS column when versions differ', () => {
    const { stdout } = runCLI(['async-clipboard']);
    assert.ok(stdout.includes('Safari'));
    assert.ok(stdout.includes('Safari iOS'));
  });

  it('colors each Baseline status in a terminal', () => {
    const result = runWithTTY(['overflow']);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes('\x1b[34mNewly available\x1b[0m'), result.stdout);
    assert.ok(result.stdout.includes('\x1b[32mWidely available\x1b[0m'), result.stdout);
    assert.ok(result.stdout.includes('\x1b[38;5;208mLimited availability\x1b[0m'), result.stdout);
  });

  it('keeps a terminal plain when NO_COLOR is set', () => {
    const result = runWithTTY(['overflow'], '1');
    assert.strictEqual(result.status, 0, result.stderr);
    assert.match(result.stdout, /Newly available/);
    assert.ok(!result.stdout.includes('\x1b['), result.stdout);
  });

  it('colors a terminal when NO_COLOR is empty', () => {
    const result = runWithTTY(['overflow-anchor'], '');
    assert.strictEqual(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes('\x1b[34mNewly available\x1b[0m'), result.stdout);
  });
});


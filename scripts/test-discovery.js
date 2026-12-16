/**
 * Deterministic test-file discovery and execution helpers for unit and
 * PostgreSQL integration suites (BE-10).
 *
 * Ensures newly added `*.test.js` files are automatically discovered and
 * explicitly logged with their file count so a new suite can never silently
 * go unrun in local checks or GitHub CI.
 */
import { existsSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = fileURLToPath(new URL('../', import.meta.url));

/**
 * Recursively discover all `*.test.js` files under the supplied directories,
 * returned as sorted POSIX-style relative paths from `rootDir`.
 *
 * @param {string[]} directories Relative or absolute directories to scan.
 * @param {{ rootDir?: string }} [options={}] Discovery options.
 * @returns {string[]} Sorted unique relative test file paths.
 */
export function discoverTestFiles(directories, { rootDir = DEFAULT_ROOT } = {}) {
  const discovered = new Set();

  function walk(dirPath) {
    const entries = readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') {
        continue;
      }
      const fullPath = resolve(dirPath, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.test.js')) {
        discovered.add(relative(rootDir, fullPath).replace(/\\/g, '/'));
      }
    }
  }

  for (const directory of directories) {
    const absoluteDir = resolve(rootDir, directory);
    if (existsSync(absoluteDir)) {
      walk(absoluteDir);
    }
  }

  return [...discovered].sort((a, b) => a.localeCompare(b));
}

/**
 * Format a clear execution manifest naming every discovered test file and
 * total file count before running Node's built-in test runner.
 *
 * @param {string} label Suite label (e.g. `'unit'` or `'integration'`).
 * @param {string[]} files Sorted relative test file paths.
 * @returns {string} Human-readable manifest banner.
 */
export function formatDiscoveryReport(label, files) {
  const lines = [
    `[test-discovery] ${label}: discovered ${files.length} test file${files.length === 1 ? '' : 's'}`,
    ...files.map((file, index) => `  ${index + 1}. ${file}`),
  ];
  return lines.join('\n');
}

/**
 * Discover and run test files under `directories` with Node's built-in runner.
 * Fails immediately if zero test files are discovered so misconfigured paths
 * cannot report a false green run.
 *
 * @param {object} options Runner configuration.
 * @param {string} options.label Suite label (`'unit'` or `'integration'`).
 * @param {string[]} options.directories Directories to scan for `*.test.js`.
 * @param {string[]} [options.nodeArgs=[]] Additional flags passed to `node --test`.
 * @param {string} [options.rootDir] Repository root directory.
 * @param {NodeJS.ProcessEnv} [options.env] Environment variables for child process.
 * @param {boolean} [options.silent=false] Suppress stdout manifest banner in unit tests.
 * @returns {{ status: number, files: string[] }} Exit status and discovered file list.
 */
export function runDiscoveredTests({
  label,
  directories,
  nodeArgs = [],
  rootDir = DEFAULT_ROOT,
  env = process.env,
  silent = false,
}) {
  const files = discoverTestFiles(directories, { rootDir });
  if (files.length === 0) {
    throw new Error(
      `No test files discovered for ${label} suite in: ${directories.join(', ')}`,
    );
  }

  if (!silent) {
    console.log(formatDiscoveryReport(label, files));
  }

  const result = spawnSync(
    process.execPath,
    ['--test', ...nodeArgs, ...files],
    {
      cwd: rootDir,
      env,
      stdio: silent ? 'pipe' : 'inherit',
    },
  );

  if (result.error) {
    throw result.error;
  }

  return {
    status: result.status ?? 1,
    files,
  };
}

// CLI entrypoint: `node scripts/test-discovery.js unit`
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const suite = process.argv[2] || 'unit';
  if (suite !== 'unit') {
    throw new Error('Only "unit" is supported directly; use "node scripts/database.js test" for integration');
  }

  const { status } = runDiscoveredTests({
    label: 'unit',
    directories: ['server/tests/unit', 'client/tests/unit'],
  });
  process.exit(status);
}

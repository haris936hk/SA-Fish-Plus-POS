// Portable cross-platform node:test discovery runner (Linux/macOS/Windows, Node & Electron ABI).

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const testsDir = path.join(__dirname, '..', 'tests');

function collectTestFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTestFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.js')) {
      files.push(full);
    }
  }
  return files.sort();
}

const args = process.argv.slice(2);
const wantCoverage = args.includes('--coverage');
const unitOnly = args.includes('--unit');
const filterArgs = args.filter((a) => !a.startsWith('--'));

let testFiles = collectTestFiles(testsDir);
if (unitOnly) {
  testFiles = testFiles.filter(
    (file) =>
      !path.basename(file).includes('integration') &&
      !path.basename(file).includes('reconciliation')
  );
}
if (filterArgs.length > 0) {
  testFiles = testFiles.filter((file) =>
    filterArgs.some((pattern) => path.basename(file).includes(pattern) || file.includes(pattern))
  );
}

if (testFiles.length === 0) {
  console.error('No test files found matching criteria.');
  process.exit(1);
}

const nodeArgs = ['--test'];
if (wantCoverage) {
  nodeArgs.push('--experimental-test-coverage');
}
nodeArgs.push(...testFiles);

const result = spawnSync(process.execPath, nodeArgs, {
  stdio: 'inherit',
  env: process.env
});

if (result.error) {
  console.error('Failed to run tests:', result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);

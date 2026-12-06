const { spawnSync } = require('node:child_process');
const path = require('node:path');

const projectDir = path.resolve(__dirname, '..');
const builderArgs = process.argv.slice(2);
const env = { ...process.env };

if (process.platform === 'win32') {
  env.ELECTRON_BUILDER_CACHE ||= path.join(projectDir, 'dist-electron', 'tool-cache');
}

if (builderArgs.length === 0) {
  builderArgs.push('--publish', 'never');
}

if (process.platform === 'win32' && process.argv.length === 2) {
  const electron = require('electron');
  const probe = spawnSync(
    electron,
    [
      '-e',
      `if (process.arch !== ${JSON.stringify(process.arch)}) process.exit(1);
       const Database = require('better-sqlite3');
       const db = new Database(':memory:');
       db.prepare('SELECT 1').get();
       db.close();`
    ],
    {
      cwd: projectDir,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: 'ignore',
      timeout: 10000,
      windowsHide: true
    }
  );

  if (probe.status === 0) {
    // Use the installed Electron and SQLite pair only after checking the native ABI.
    builderArgs.push(
      '--config.npmRebuild=false',
      `--config.electronDist=${path.dirname(electron)}`
    );
  }
}

const result = spawnSync(
  process.execPath,
  [require.resolve('electron-builder/cli.js'), ...builderArgs],
  {
    cwd: projectDir,
    env,
    stdio: 'inherit'
  }
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

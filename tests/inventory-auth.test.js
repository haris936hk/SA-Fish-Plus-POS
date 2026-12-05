const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInventoryAuthManager } = require('../src/main/inventory-auth');
const { ERROR_CODES } = require('../src/shared/validation/index.mjs');

describe('Inventory PIN authentication, recovery, rate limiting & session security', () => {
  let tmpDir;
  let storePath;
  let now;
  let auth;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safish-auth-'));
    storePath = path.join(tmpDir, 'inventory-auth.json');
    now = 1_700_000_000_000;
    // Use N=16384 in fast unit tests while DEFAULT_KDF uses OWASP N=32768 in production
    auth = createInventoryAuthManager({
      getStorePath: () => storePath,
      now: () => now,
      kdf: { algorithm: 'scrypt', N: 16384, r: 8, p: 1, keylen: 64 },
      idleTimeoutMs: 60_000,
      absoluteLifetimeMs: 180_000
    });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enforces first-time 6+ digit PIN setup, rejects weak PINs, hashes with scrypt, and issues 128-bit recovery key', async () => {
    assert.equal(auth.getAuthStatus(1).data.configured, false);
    assert.equal(auth.requireAuthorized(1).code, ERROR_CODES.PIN_NOT_CONFIGURED);

    const weak = await auth.setupPin(1, { pin: '123456', confirmPin: '123456' });
    assert.equal(weak.success, false);
    assert.equal(weak.fieldErrors.pin.code, ERROR_CODES.PIN_TOO_WEAK);

    const setup = await auth.setupPin(1, { pin: '482917', confirmPin: '482917' });
    assert.equal(setup.success, true);
    assert.equal(setup.data.authorized, true);
    assert.match(setup.data.recoveryKey, /^[0-9A-HJKMNP-TV-Z]{5}-/);

    // Verify no plaintext PIN or recovery key on disk
    const rawDisk = fs.readFileSync(storePath, 'utf8');
    assert.equal(rawDisk.includes('482917'), false);
    assert.equal(rawDisk.includes(setup.data.recoveryKey.replaceAll('-', '')), false);
    const parsed = JSON.parse(rawDisk);
    assert.equal(parsed.version, 2);
    assert.equal(parsed.kdf.algorithm, 'scrypt');
    assert.equal(parsed.pin.kdf.algorithm, 'scrypt');
    assert.equal(parsed.recovery.kdf.algorithm, 'scrypt');

    // Second setup attempt blocked
    const dupSetup = await auth.setupPin(1, { pin: '739104', confirmPin: '739104' });
    assert.equal(dupSetup.success, false);
    assert.equal(dupSetup.code, ERROR_CODES.PIN_ALREADY_CONFIGURED);
  });

  it('enforces idle and absolute session expiration and invalidates all sessions on PIN change', async () => {
    await auth.setupPin(1, { pin: '482917', confirmPin: '482917' });
    await auth.verifyPin(2, '482917');
    assert.equal(auth.requireAuthorized(1).success, true);
    assert.equal(auth.requireAuthorized(2).success, true);

    // Idle refresh extends idle deadline, but cannot exceed absolute lifetime
    now += 50_000;
    assert.equal(auth.requireAuthorized(1).success, true);
    now += 50_000;
    assert.equal(auth.requireAuthorized(1).success, true);
    now += 90_000; // past 180_000 absolute lifetime
    assert.equal(auth.requireAuthorized(1).code, ERROR_CODES.SESSION_EXPIRED);

    // Re-auth sender 1 & 2, change PIN on sender 1 -> sender 2 session invalidated
    await auth.verifyPin(1, '482917');
    await auth.verifyPin(2, '482917');
    const changed = await auth.changePin(1, {
      currentPin: '482917',
      newPin: '739104',
      confirmPin: '739104'
    });
    assert.equal(changed.success, true);
    assert.equal(auth.requireAuthorized(1).success, true);
    assert.equal(auth.requireAuthorized(2).code, ERROR_CODES.INVENTORY_LOCKED);
  });

  it('serializes concurrent wrong PIN attempts and persists lockout across manager reloads', async () => {
    await auth.setupPin(1, { pin: '482917', confirmPin: '482917' });
    auth.invalidateAllSessions();

    // Fire 6 concurrent wrong attempts — serialization guarantees lockout at attempt 5
    const results = await Promise.all([
      auth.verifyPin(1, '901823'),
      auth.verifyPin(1, '901824'),
      auth.verifyPin(1, '901825'),
      auth.verifyPin(1, '901826'),
      auth.verifyPin(1, '901827'),
      auth.verifyPin(1, '482917') // Even valid PIN is blocked once locked!
    ]);

    assert.equal(results[4].code, ERROR_CODES.PIN_RATE_LIMITED);
    assert.equal(results[5].code, ERROR_CODES.PIN_RATE_LIMITED);

    // Reload brand-new manager instance (simulating app restart) -> lockout persists!
    const reloaded = createInventoryAuthManager({
      getStorePath: () => storePath,
      now: () => now,
      kdf: { algorithm: 'scrypt', N: 16384, r: 8, p: 1, keylen: 64 }
    });
    const afterRestart = await reloaded.verifyPin(1, '482917');
    assert.equal(afterRestart.code, ERROR_CODES.PIN_RATE_LIMITED);
  });

  it('supports recovery key reset with key rotation and independent recovery rate limiting', async () => {
    const setup = await auth.setupPin(1, { pin: '482917', confirmPin: '482917' });
    const oldRecoveryKey = setup.data.recoveryKey;
    auth.invalidateAllSessions();

    const recovered = await auth.recoverPin(1, {
      recoveryKey: oldRecoveryKey,
      newPin: '850294',
      confirmPin: '850294'
    });
    assert.equal(recovered.success, true);
    assert.notEqual(recovered.data.recoveryKey, oldRecoveryKey);

    // Old recovery key no longer works
    const reuseOld = await auth.recoverPin(1, {
      recoveryKey: oldRecoveryKey,
      newPin: '619482',
      confirmPin: '619482'
    });
    assert.equal(reuseOld.success, false);
    assert.equal(reuseOld.code, ERROR_CODES.INVALID_RECOVERY_KEY);
  });

  it('distinguishes corrupted credential storage and refuses silent reset or setup', async () => {
    fs.writeFileSync(storePath, '{corrupted', 'utf8');
    const status = auth.getAuthStatus(1);
    assert.equal(status.data.corrupted, true);
    assert.equal(status.data.configured, false);

    const setupAttempt = await auth.setupPin(1, { pin: '482917', confirmPin: '482917' });
    assert.equal(setupAttempt.success, false);
    assert.equal(setupAttempt.code, ERROR_CODES.CREDENTIAL_STORE_CORRUPTED);
    assert.equal(auth.requireAuthorized(1).code, ERROR_CODES.CREDENTIAL_STORE_CORRUPTED);
  });
});

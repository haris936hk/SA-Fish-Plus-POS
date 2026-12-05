// Main-process Inventory PIN authentication, recovery key, rate-limiting & session manager.
//
// SECURITY BOUNDARY NOTE:
// Local Inventory PIN authentication is an application-level access-control mechanism designed
// for shared point-of-sale terminals. It does NOT defend against an attacker with unrestricted
// operating-system administrator privileges or physical disk access to the host computer.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { logInfo, logWarning, logError } = require('./logger');
const {
  ERROR_CODES,
  ERROR_CATEGORIES,
  createFailure,
  createValidationFailure,
  createIssue,
  validatePinFormat,
  validateRecoveryKeyFormat
} = require('../shared/validation/index.mjs');

const CREDENTIAL_VERSION = 2;

// OWASP Password Storage Cheat Sheet recommended scrypt configuration:
// N = 2^15 (32768), r = 8, p = 3 (~32 MiB RAM, ~540 ms benchmarked on host hardware)
// Explicit maxmem configured well above 128 * N * r * 2 to prevent OpenSSL memory-limit errors.
const DEFAULT_KDF = Object.freeze({
  algorithm: 'scrypt',
  N: 32768,
  r: 8,
  p: 3,
  keylen: 64,
  maxmem: 256 * 1024 * 1024
});

const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCKOUT_STEPS_MS = [5 * 60 * 1000, 15 * 60 * 1000, 30 * 60 * 1000];
const RECOVERY_MAX_ATTEMPTS = 5;
const RECOVERY_LOCKOUT_STEPS_MS = [15 * 60 * 1000, 60 * 60 * 1000, 24 * 60 * 60 * 1000];

const DEFAULT_IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes idle
const DEFAULT_ABSOLUTE_LIFETIME_MS = 2 * 60 * 60 * 1000; // 2 hours absolute
const MAX_QUEUED_AUTH_OPS = 10;

function computeRequiredMaxmem(kdf) {
  const configured = Number.isSafeInteger(kdf.maxmem) ? kdf.maxmem : 0;
  const formula = 256 * kdf.N * kdf.r;
  return Math.max(configured, formula, 256 * 1024 * 1024);
}

function isValidKdfSpec(kdf) {
  return Boolean(
    kdf &&
    typeof kdf === 'object' &&
    kdf.algorithm === 'scrypt' &&
    Number.isSafeInteger(kdf.N) &&
    kdf.N >= 16384 &&
    Number.isSafeInteger(kdf.r) &&
    kdf.r >= 1 &&
    Number.isSafeInteger(kdf.p) &&
    kdf.p >= 1 &&
    Number.isSafeInteger(kdf.keylen) &&
    kdf.keylen >= 32
  );
}

function kdfNeedsRehash(storedKdf, targetKdf) {
  if (!storedKdf) return true;
  if (storedKdf.algorithm !== targetKdf.algorithm) return true;
  if (storedKdf.N < targetKdf.N) return true;
  if (storedKdf.N === targetKdf.N && storedKdf.r < targetKdf.r) return true;
  if (storedKdf.N === targetKdf.N && storedKdf.r === targetKdf.r && storedKdf.p < targetKdf.p) {
    return true;
  }
  if (storedKdf.keylen < targetKdf.keylen) return true;
  return false;
}

function scryptAsync(secret, saltHex, kdf) {
  return new Promise((resolve, reject) => {
    const salt = Buffer.from(saltHex, 'hex');
    const maxmem = computeRequiredMaxmem(kdf);
    crypto.scrypt(
      secret,
      salt,
      kdf.keylen,
      { N: kdf.N, r: kdf.r, p: kdf.p, maxmem },
      (err, derivedKey) => {
        if (err) reject(err);
        else resolve(derivedKey);
      }
    );
  });
}

async function hashSecret(secret, kdf = DEFAULT_KDF) {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const normalizedKdf = {
    algorithm: kdf.algorithm,
    N: kdf.N,
    r: kdf.r,
    p: kdf.p,
    keylen: kdf.keylen,
    maxmem: computeRequiredMaxmem(kdf)
  };
  const derived = await scryptAsync(secret, saltHex, normalizedKdf);
  return {
    salt: saltHex,
    hash: derived.toString('hex'),
    kdf: normalizedKdf
  };
}

async function verifySecret(secret, stored, fallbackKdf) {
  const kdf = stored?.kdf || fallbackKdf;
  if (
    !stored ||
    typeof stored.salt !== 'string' ||
    typeof stored.hash !== 'string' ||
    !isValidKdfSpec(kdf)
  ) {
    return false;
  }
  const expected = Buffer.from(stored.hash, 'hex');
  const actual = await scryptAsync(secret, stored.salt, kdf);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Generates a 128-bit cryptographically secure recovery key formatted in Crockford Base32
 * (26 chars, grouped for readability: XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX).
 */
function generateRecoveryKey() {
  const bytes = crypto.randomBytes(16); // 128 bits
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += CROCKFORD_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += CROCKFORD_ALPHABET[(value << (5 - bits)) & 31];
  }
  const compact = output.slice(0, 26);
  const display = `${compact.slice(0, 5)}-${compact.slice(5, 10)}-${compact.slice(10, 15)}-${compact.slice(15, 20)}-${compact.slice(20, 26)}`;
  return { compact, display };
}

function isValidCredentialRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  // Support both version 1 (top-level kdf) and version 2 (per-secret kdf metadata)
  if (record.version !== 1 && record.version !== CREDENTIAL_VERSION) return false;

  const hasTopKdf = isValidKdfSpec(record.kdf);
  const validPair = (pair) =>
    Boolean(
      pair &&
      typeof pair.salt === 'string' &&
      /^[a-f0-9]{32,}$/.test(pair.salt) &&
      typeof pair.hash === 'string' &&
      /^[a-f0-9]{64,}$/.test(pair.hash) &&
      (isValidKdfSpec(pair.kdf) || hasTopKdf)
    );
  if (!validPair(record.pin) || !validPair(record.recovery)) return false;

  const rl = record.rateLimit;
  const validBucket = (b) =>
    Boolean(
      b &&
      Number.isSafeInteger(b.failedAttempts) &&
      b.failedAttempts >= 0 &&
      Number.isSafeInteger(b.lockouts) &&
      b.lockouts >= 0 &&
      (b.lockedUntil === null || Number.isSafeInteger(b.lockedUntil))
    );
  if (!rl || !validBucket(rl.pin) || !validBucket(rl.recovery)) return false;
  return true;
}

function defaultStorePath() {
  if (process.env.NODE_ENV === 'development') {
    return path.join(__dirname, '../../inventory-auth.json');
  }
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'inventory-auth.json');
}

function createInventoryAuthManager(options = {}) {
  const getStorePath = options.getStorePath || defaultStorePath;
  const nowFn = options.now || (() => Date.now());
  const kdfConfig = options.kdf
    ? { ...options.kdf, maxmem: computeRequiredMaxmem(options.kdf) }
    : DEFAULT_KDF;
  const idleTimeoutMs = options.idleTimeoutMs || DEFAULT_IDLE_TIMEOUT_MS;
  const absoluteLifetimeMs = options.absoluteLifetimeMs || DEFAULT_ABSOLUTE_LIFETIME_MS;
  const maxQueueDepth = options.maxQueueDepth || MAX_QUEUED_AUTH_OPS;

  const sessions = new Map();
  let pendingQueueCount = 0;
  let queueTail = Promise.resolve();

  function serialize(task, rateLimitCode = ERROR_CODES.PIN_RATE_LIMITED) {
    if (pendingQueueCount >= maxQueueDepth) {
      return Promise.resolve(
        createFailure(rateLimitCode, {
          category: ERROR_CATEGORIES.AUTH,
          params: { seconds: 5 }
        })
      );
    }
    pendingQueueCount += 1;
    const run = queueTail.then(task, task).finally(() => {
      pendingQueueCount = Math.max(0, pendingQueueCount - 1);
    });
    queueTail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  function readCredentialStore() {
    const filePath = getStorePath();
    if (!fs.existsSync(filePath)) {
      return { state: 'unconfigured', record: null };
    }
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (!isValidCredentialRecord(parsed)) {
        logError('Inventory credential store failed structural integrity validation');
        return { state: 'corrupted', record: null };
      }
      return { state: 'configured', record: parsed };
    } catch (err) {
      logError('Inventory credential store could not be read or parsed', err);
      return { state: 'corrupted', record: null };
    }
  }

  function writeCredentialStore(record) {
    const filePath = getStorePath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
      try {
        fs.chmodSync(tmpPath, 0o600);
      } catch {
        // Windows NTFS relies on per-user %APPDATA% ACLs
      }
      fs.renameSync(tmpPath, filePath);
      try {
        fs.chmodSync(filePath, 0o600);
      } catch {
        // Ignore on Windows
      }
    } catch (err) {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {
        // Keep original write error
      }
      throw err;
    }
  }

  function createSession(senderId) {
    const now = nowFn();
    const session = {
      createdAt: now,
      lastActivityAt: now,
      expiresAt: now + idleTimeoutMs,
      absoluteExpiresAt: now + absoluteLifetimeMs
    };
    sessions.set(senderId, session);
    return session;
  }

  function invalidateSession(senderId) {
    sessions.delete(senderId);
  }

  function invalidateAllSessions() {
    sessions.clear();
  }

  function checkSession(senderId, { touch = true } = {}) {
    if (senderId === undefined || senderId === null) {
      return { authorized: false, expired: false };
    }
    const session = sessions.get(senderId);
    if (!session) {
      return { authorized: false, expired: false };
    }
    const now = nowFn();
    if (now >= session.expiresAt || now >= session.absoluteExpiresAt) {
      sessions.delete(senderId);
      return { authorized: false, expired: true };
    }
    if (touch) {
      session.lastActivityAt = now;
      session.expiresAt = Math.min(now + idleTimeoutMs, session.absoluteExpiresAt);
    }
    return {
      authorized: true,
      expired: false,
      expiresAt: session.expiresAt,
      absoluteExpiresAt: session.absoluteExpiresAt
    };
  }

  function requireAuthorized(senderId) {
    const store = readCredentialStore();
    if (store.state === 'corrupted') {
      return createFailure(ERROR_CODES.CREDENTIAL_STORE_CORRUPTED, {
        category: ERROR_CATEGORIES.AUTH
      });
    }
    if (store.state === 'unconfigured') {
      return createFailure(ERROR_CODES.PIN_NOT_CONFIGURED, {
        category: ERROR_CATEGORIES.AUTH
      });
    }
    const status = checkSession(senderId, { touch: true });
    if (!status.authorized) {
      return createFailure(
        status.expired ? ERROR_CODES.SESSION_EXPIRED : ERROR_CODES.INVENTORY_LOCKED,
        { category: ERROR_CATEGORIES.AUTH }
      );
    }
    return { success: true };
  }

  function getAuthStatus(senderId) {
    const store = readCredentialStore();
    const now = nowFn();
    if (store.state === 'corrupted') {
      return {
        success: true,
        data: {
          configured: false,
          corrupted: true,
          authorized: false,
          lockedUntil: null,
          remainingAttempts: 0,
          expiresAt: null
        }
      };
    }
    if (store.state === 'unconfigured') {
      return {
        success: true,
        data: {
          configured: false,
          corrupted: false,
          authorized: false,
          lockedUntil: null,
          remainingAttempts: PIN_MAX_ATTEMPTS,
          expiresAt: null
        }
      };
    }

    const session = checkSession(senderId, { touch: false });
    const pinBucket = store.record.rateLimit.pin;
    const activeLock =
      pinBucket.lockedUntil && pinBucket.lockedUntil > now ? pinBucket.lockedUntil : null;
    const remainingAttempts = activeLock
      ? 0
      : Math.max(0, PIN_MAX_ATTEMPTS - pinBucket.failedAttempts);

    return {
      success: true,
      data: {
        configured: true,
        corrupted: false,
        authorized: session.authorized,
        lockedUntil: activeLock,
        remainingAttempts,
        expiresAt: session.authorized ? session.expiresAt : null
      }
    };
  }

  function setupPin(senderId, payload) {
    return serialize(async () => {
      const store = readCredentialStore();
      if (store.state === 'corrupted') {
        return createFailure(ERROR_CODES.CREDENTIAL_STORE_CORRUPTED, {
          category: ERROR_CATEGORIES.AUTH
        });
      }
      if (store.state === 'configured') {
        return createFailure(ERROR_CODES.PIN_ALREADY_CONFIGURED, {
          category: ERROR_CATEGORIES.AUTH
        });
      }

      const fieldErrors = {};
      const pinRes = validatePinFormat(payload?.pin, { checkStrength: true, field: 'PIN' });
      if (!pinRes.ok) fieldErrors.pin = pinRes.issue;

      const confirmRes = validatePinFormat(payload?.confirmPin, {
        checkStrength: false,
        field: 'Confirm PIN'
      });
      if (!confirmRes.ok) {
        fieldErrors.confirmPin = confirmRes.issue;
      } else if (pinRes.ok && pinRes.value !== confirmRes.value) {
        fieldErrors.confirmPin = createIssue(ERROR_CODES.PIN_MISMATCH);
      }

      if (Object.keys(fieldErrors).length > 0) {
        return createValidationFailure(fieldErrors);
      }

      // Hash sequentially to cap peak scrypt memory usage on resource-constrained POS hardware
      const recovery = generateRecoveryKey();
      const pinHash = await hashSecret(pinRes.value, kdfConfig);
      const recoveryHash = await hashSecret(recovery.compact, kdfConfig);

      const record = {
        version: CREDENTIAL_VERSION,
        kdf: { ...kdfConfig },
        pin: pinHash,
        recovery: recoveryHash,
        rateLimit: {
          pin: { failedAttempts: 0, lockedUntil: null, lockouts: 0 },
          recovery: { failedAttempts: 0, lockedUntil: null, lockouts: 0 }
        },
        updatedAt: new Date(nowFn()).toISOString()
      };

      writeCredentialStore(record);
      const session = createSession(senderId);
      logInfo('Inventory PIN configured for first time');

      return {
        success: true,
        data: {
          configured: true,
          authorized: true,
          recoveryKey: recovery.display,
          expiresAt: session.expiresAt
        }
      };
    });
  }

  function verifyPin(senderId, rawPin) {
    return serialize(async () => {
      const store = readCredentialStore();
      if (store.state === 'corrupted') {
        return createFailure(ERROR_CODES.CREDENTIAL_STORE_CORRUPTED, {
          category: ERROR_CATEGORIES.AUTH
        });
      }
      if (store.state === 'unconfigured') {
        return createFailure(ERROR_CODES.PIN_NOT_CONFIGURED, {
          category: ERROR_CATEGORIES.AUTH
        });
      }

      const record = store.record;
      const bucket = record.rateLimit.pin;
      const now = nowFn();

      if (bucket.lockedUntil && bucket.lockedUntil > now) {
        const seconds = Math.max(1, Math.ceil((bucket.lockedUntil - now) / 1000));
        return createFailure(ERROR_CODES.PIN_RATE_LIMITED, {
          category: ERROR_CATEGORIES.AUTH,
          params: { seconds }
        });
      }

      if (bucket.lockedUntil && bucket.lockedUntil <= now) {
        bucket.lockedUntil = null;
        bucket.failedAttempts = 0;
      }

      const pinRes = validatePinFormat(rawPin, { checkStrength: false, field: 'PIN' });
      const matched = pinRes.ok ? await verifySecret(pinRes.value, record.pin, record.kdf) : false;

      if (!matched) {
        bucket.failedAttempts += 1;
        if (bucket.failedAttempts >= PIN_MAX_ATTEMPTS) {
          const stepIndex = Math.min(bucket.lockouts, PIN_LOCKOUT_STEPS_MS.length - 1);
          const lockDuration = PIN_LOCKOUT_STEPS_MS[stepIndex];
          bucket.lockedUntil = now + lockDuration;
          bucket.lockouts += 1;
          bucket.failedAttempts = 0;
          record.updatedAt = new Date(now).toISOString();
          writeCredentialStore(record);
          logWarning('Inventory PIN temporarily locked after repeated failures');
          return createFailure(ERROR_CODES.PIN_RATE_LIMITED, {
            category: ERROR_CATEGORIES.AUTH,
            params: { seconds: Math.ceil(lockDuration / 1000) }
          });
        }
        record.updatedAt = new Date(now).toISOString();
        writeCredentialStore(record);
        return createFailure(ERROR_CODES.INVALID_PIN, {
          category: ERROR_CATEGORIES.AUTH,
          params: { remainingAttempts: PIN_MAX_ATTEMPTS - bucket.failedAttempts }
        });
      }

      // Transparent credential upgrade: rehash PIN with current OWASP KDF while preserving
      // recovery key's own KDF metadata so recovery remains intact!
      const currentPinKdf = record.pin.kdf || record.kdf;
      if (kdfNeedsRehash(currentPinKdf, kdfConfig) || record.version < CREDENTIAL_VERSION) {
        if (!record.recovery.kdf && record.kdf) {
          record.recovery = { ...record.recovery, kdf: { ...record.kdf } };
        }
        record.pin = await hashSecret(pinRes.value, kdfConfig);
        record.version = CREDENTIAL_VERSION;
        record.kdf = { ...kdfConfig };
        logInfo('Upgraded stored Inventory PIN credential to current OWASP scrypt parameters');
      }

      bucket.failedAttempts = 0;
      bucket.lockedUntil = null;
      bucket.lockouts = 0;
      record.updatedAt = new Date(now).toISOString();
      writeCredentialStore(record);

      const session = createSession(senderId);
      return {
        success: true,
        data: {
          authorized: true,
          expiresAt: session.expiresAt
        }
      };
    });
  }

  function changePin(senderId, payload) {
    return serialize(async () => {
      const authCheck = requireAuthorized(senderId);
      if (!authCheck.success) return authCheck;

      const store = readCredentialStore();
      if (store.state !== 'configured') {
        return createFailure(ERROR_CODES.CREDENTIAL_STORE_CORRUPTED, {
          category: ERROR_CATEGORIES.AUTH
        });
      }

      const record = store.record;
      const bucket = record.rateLimit.pin;
      const now = nowFn();

      if (bucket.lockedUntil && bucket.lockedUntil > now) {
        const seconds = Math.max(1, Math.ceil((bucket.lockedUntil - now) / 1000));
        return createFailure(ERROR_CODES.PIN_RATE_LIMITED, {
          category: ERROR_CATEGORIES.AUTH,
          params: { seconds }
        });
      }

      const fieldErrors = {};
      const currRes = validatePinFormat(payload?.currentPin, {
        checkStrength: false,
        field: 'Current PIN'
      });
      if (!currRes.ok) fieldErrors.currentPin = currRes.issue;

      const newRes = validatePinFormat(payload?.newPin, { checkStrength: true, field: 'New PIN' });
      if (!newRes.ok) fieldErrors.newPin = newRes.issue;

      const confRes = validatePinFormat(payload?.confirmPin, {
        checkStrength: false,
        field: 'Confirm PIN'
      });
      if (!confRes.ok) {
        fieldErrors.confirmPin = confRes.issue;
      } else if (newRes.ok && newRes.value !== confRes.value) {
        fieldErrors.confirmPin = createIssue(ERROR_CODES.PIN_MISMATCH);
      }

      if (Object.keys(fieldErrors).length > 0) {
        return createValidationFailure(fieldErrors);
      }

      const currentOk = await verifySecret(currRes.value, record.pin, record.kdf);
      if (!currentOk) {
        bucket.failedAttempts += 1;
        if (bucket.failedAttempts >= PIN_MAX_ATTEMPTS) {
          const stepIndex = Math.min(bucket.lockouts, PIN_LOCKOUT_STEPS_MS.length - 1);
          const lockDuration = PIN_LOCKOUT_STEPS_MS[stepIndex];
          bucket.lockedUntil = now + lockDuration;
          bucket.lockouts += 1;
          bucket.failedAttempts = 0;
          record.updatedAt = new Date(now).toISOString();
          writeCredentialStore(record);
          invalidateAllSessions();
          return createFailure(ERROR_CODES.PIN_RATE_LIMITED, {
            category: ERROR_CATEGORIES.AUTH,
            params: { seconds: Math.ceil(lockDuration / 1000) }
          });
        }
        record.updatedAt = new Date(now).toISOString();
        writeCredentialStore(record);
        return createFailure(ERROR_CODES.INVALID_PIN, {
          category: ERROR_CATEGORIES.AUTH,
          fieldErrors: { currentPin: createIssue(ERROR_CODES.INVALID_PIN) }
        });
      }

      // Preserve recovery key's KDF metadata before updating top-level version/kdf
      if (!record.recovery.kdf && record.kdf) {
        record.recovery = { ...record.recovery, kdf: { ...record.kdf } };
      }
      record.version = CREDENTIAL_VERSION;
      record.kdf = { ...kdfConfig };
      record.pin = await hashSecret(newRes.value, kdfConfig);
      record.rateLimit.pin = { failedAttempts: 0, lockedUntil: null, lockouts: 0 };
      record.updatedAt = new Date(now).toISOString();
      writeCredentialStore(record);

      invalidateAllSessions();
      const session = createSession(senderId);
      logInfo('Inventory PIN changed successfully');

      return {
        success: true,
        data: { authorized: true, expiresAt: session.expiresAt }
      };
    });
  }

  function recoverPin(senderId, payload) {
    return serialize(async () => {
      const store = readCredentialStore();
      if (store.state === 'corrupted') {
        return createFailure(ERROR_CODES.CREDENTIAL_STORE_CORRUPTED, {
          category: ERROR_CATEGORIES.AUTH
        });
      }
      if (store.state === 'unconfigured') {
        return createFailure(ERROR_CODES.PIN_NOT_CONFIGURED, {
          category: ERROR_CATEGORIES.AUTH
        });
      }

      const record = store.record;
      const bucket = record.rateLimit.recovery;
      const now = nowFn();

      if (bucket.lockedUntil && bucket.lockedUntil > now) {
        const seconds = Math.max(1, Math.ceil((bucket.lockedUntil - now) / 1000));
        return createFailure(ERROR_CODES.RECOVERY_RATE_LIMITED, {
          category: ERROR_CATEGORIES.AUTH,
          params: { seconds }
        });
      }
      if (bucket.lockedUntil && bucket.lockedUntil <= now) {
        bucket.lockedUntil = null;
        bucket.failedAttempts = 0;
      }

      const fieldErrors = {};
      const keyRes = validateRecoveryKeyFormat(payload?.recoveryKey, 'Recovery Key');
      if (!keyRes.ok) fieldErrors.recoveryKey = keyRes.issue;

      const newRes = validatePinFormat(payload?.newPin, { checkStrength: true, field: 'New PIN' });
      if (!newRes.ok) fieldErrors.newPin = newRes.issue;

      const confRes = validatePinFormat(payload?.confirmPin, {
        checkStrength: false,
        field: 'Confirm PIN'
      });
      if (!confRes.ok) {
        fieldErrors.confirmPin = confRes.issue;
      } else if (newRes.ok && newRes.value !== confRes.value) {
        fieldErrors.confirmPin = createIssue(ERROR_CODES.PIN_MISMATCH);
      }

      if (Object.keys(fieldErrors).length > 0) {
        return createValidationFailure(fieldErrors);
      }

      const keyOk = await verifySecret(keyRes.value, record.recovery, record.kdf);
      if (!keyOk) {
        bucket.failedAttempts += 1;
        if (bucket.failedAttempts >= RECOVERY_MAX_ATTEMPTS) {
          const stepIndex = Math.min(bucket.lockouts, RECOVERY_LOCKOUT_STEPS_MS.length - 1);
          const lockDuration = RECOVERY_LOCKOUT_STEPS_MS[stepIndex];
          bucket.lockedUntil = now + lockDuration;
          bucket.lockouts += 1;
          bucket.failedAttempts = 0;
          record.updatedAt = new Date(now).toISOString();
          writeCredentialStore(record);
          logWarning('Inventory recovery key verification temporarily locked after failures');
          return createFailure(ERROR_CODES.RECOVERY_RATE_LIMITED, {
            category: ERROR_CATEGORIES.AUTH,
            params: { seconds: Math.ceil(lockDuration / 1000) }
          });
        }
        record.updatedAt = new Date(now).toISOString();
        writeCredentialStore(record);
        return createFailure(ERROR_CODES.INVALID_RECOVERY_KEY, {
          category: ERROR_CATEGORIES.AUTH,
          fieldErrors: { recoveryKey: createIssue(ERROR_CODES.INVALID_RECOVERY_KEY) }
        });
      }

      const nextRecovery = generateRecoveryKey();
      const pinHash = await hashSecret(newRes.value, kdfConfig);
      const recoveryHash = await hashSecret(nextRecovery.compact, kdfConfig);

      record.version = CREDENTIAL_VERSION;
      record.kdf = { ...kdfConfig };
      record.pin = pinHash;
      record.recovery = recoveryHash;
      record.rateLimit.pin = { failedAttempts: 0, lockedUntil: null, lockouts: 0 };
      record.rateLimit.recovery = { failedAttempts: 0, lockedUntil: null, lockouts: 0 };
      record.updatedAt = new Date(now).toISOString();
      writeCredentialStore(record);

      invalidateAllSessions();
      const session = createSession(senderId);
      logInfo('Inventory PIN recovered and recovery key rotated');

      return {
        success: true,
        data: {
          authorized: true,
          recoveryKey: nextRecovery.display,
          expiresAt: session.expiresAt
        }
      };
    }, ERROR_CODES.RECOVERY_RATE_LIMITED);
  }

  return {
    getAuthStatus,
    setupPin,
    verifyPin,
    changePin,
    recoverPin,
    requireAuthorized,
    invalidateSession,
    invalidateAllSessions
  };
}

const defaultAuthManager = createInventoryAuthManager();

module.exports = {
  createInventoryAuthManager,
  generateRecoveryKey,
  DEFAULT_KDF,
  CREDENTIAL_VERSION,
  kdfNeedsRehash,
  getAuthStatus: defaultAuthManager.getAuthStatus,
  setupPin: defaultAuthManager.setupPin,
  verifyPin: defaultAuthManager.verifyPin,
  changePin: defaultAuthManager.changePin,
  recoverPin: defaultAuthManager.recoverPin,
  requireAuthorized: defaultAuthManager.requireAuthorized,
  invalidateSession: defaultAuthManager.invalidateSession,
  invalidateAllSessions: defaultAuthManager.invalidateAllSessions
};

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const configMod = require('../src/main/config');
const mainVal = require('../src/main/validation');
const logger = require('../src/main/logger');
const { ERROR_CODES } = require('../src/shared/validation/index.mjs');

describe('Config lifecycle, security & logger redaction', () => {
  let tmpDir;
  let cfgFile;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safish-cfg-'));
    cfgFile = path.join(tmpDir, 'config.json');
    configMod._setConfigPathForTesting(cfgFile);
    logger._resetLoggerForTesting(path.join(tmpDir, 'test.log'));
  });

  afterEach(() => {
    configMod._setConfigPathForTesting(null);
    logger._resetLoggerForTesting(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('loads legacy config missing optional shop/receiptPrinter sections without corrupting disk', () => {
    const legacy = {
      validation: {
        minPrice: 1,
        maxPrice: 50000,
        minQuantity: 0.25,
        maxQuantity: 500,
        maxNameLength: 30
      },
      stock: { warningThreshold: 12, criticalThreshold: 4 },
      window: { defaultWidth: 1600, defaultHeight: 900, minWidth: 1280, minHeight: 720 },
      unitTypes: ['kg'],
      backup: { intervalDays: 7, lastBackup: null },
      salesRetention: { days: 90 },
      dateFormat: 'YYYY-MM-DD'
    };
    fs.writeFileSync(cfgFile, JSON.stringify(legacy, null, 2), 'utf8');

    const loaded = configMod.loadConfig();
    assert.equal(configMod.getStartupWarning(), null);
    assert.equal(loaded.validation.maxNameLength, 30);
    assert.equal(loaded.shop.name, 'SA FISH PLUS');

    // Verify src/main/validation.js now honors live config.json bounds (fixes configData.data bug!)
    const tooLong = mainVal.validateFishData({ name: 'A'.repeat(31) });
    assert.equal(tooLong.success, false);
    assert.equal(tooLong.code, ERROR_CODES.MAX_LENGTH);
  });

  it('preserves malformed config.json as .bak without silently overwriting and loads safe defaults', () => {
    fs.writeFileSync(cfgFile, '{ invalid json !!!', 'utf8');
    const loaded = configMod.loadConfig();
    assert.equal(loaded.validation.minPrice, 0.01);
    assert.ok(configMod.getStartupWarning());

    // Original corrupt file was preserved untouched AND backed up
    const files = fs.readdirSync(tmpDir);
    assert.equal(
      files.some((f) => f.startsWith('config.json.corrupt-') && f.endsWith('.bak')),
      true
    );
    assert.equal(fs.readFileSync(cfgFile, 'utf8'), '{ invalid json !!!');
  });

  it('rejects prototype pollution, unknown properties, system-managed keys, and invariant violations', () => {
    configMod.loadConfig();

    const protoRes = configMod.updateConfigSafe(JSON.parse('{"__proto__":{"x":1}}'), {
      rendererEditableOnly: true
    });
    assert.equal(protoRes.success, false);
    assert.equal(protoRes.code, ERROR_CODES.PROTOTYPE_POLLUTION);

    const sysRes = configMod.updateConfigSafe(
      { backup: { intervalDays: 99, lastBackup: null } },
      { rendererEditableOnly: true }
    );
    assert.equal(sysRes.success, false);
    assert.equal(sysRes.code, ERROR_CODES.CONFIG_READONLY_KEY);

    const invRes = configMod.updateConfigSafe(
      { stock: { warningThreshold: 5, criticalThreshold: 20 } },
      { rendererEditableOnly: true }
    );
    assert.equal(invRes.success, false);
    assert.equal(invRes.code, ERROR_CODES.CONFIG_INVALID);

    // Valid renderer-editable update succeeds and supports non-phone IBAN/bank account numbers
    const okRes = configMod.updateConfigSafe(
      {
        shop: {
          accountNumber: 'PK36 SCBL 0000 0011 2345 6702'
        }
      },
      { rendererEditableOnly: true }
    );
    assert.equal(okRes.success, true);
    assert.equal(okRes.data.shop.accountNumber, 'PK36 SCBL 0000 0011 2345 6702');
    assert.equal(Object.hasOwn(okRes.data, 'window'), false);
  });

  it('redacts sensitive secrets and neutralizes newlines in logs', () => {
    logger.logInfo('User\r\n[FAKE] action', {
      pin: '482917',
      recoveryKey: 'ABCDE-FGHIJ',
      nested: { hash: 'deadbeef', name: 'Rohu' }
    });
    const raw = fs.readFileSync(path.join(tmpDir, 'test.log'), 'utf8').trim();
    const parsed = JSON.parse(raw);
    assert.equal(parsed.message, 'User [FAKE] action');
    assert.equal(parsed.data.pin, '[REDACTED]');
    assert.equal(parsed.data.recoveryKey, '[REDACTED]');
    assert.equal(parsed.data.nested.hash, '[REDACTED]');
    assert.equal(parsed.data.nested.name, 'Rohu');
  });
});

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateFishPayload,
  validateSupplierPayload,
  validateRestockInput,
  validateTransactionPayload,
  validatePagination,
  validateSearchQuery,
  validateReportFilter,
  validateTrendsPeriod,
  validateExportCsvArgs,
  validateReceiptPrinterSettings,
  validateConfigPatch,
  validateStartupConfig,
  validatePinFormat,
  validateRecoveryKeyFormat,
  DEFAULT_CONFIG,
  ERROR_CODES
} = require('../src/shared/validation/index.mjs');

describe('Domain validation schemas', () => {
  it('validates fish payload using configured maxNameLength and rejects unknown properties', () => {
    const ok = validateFishPayload({ name: '  Rohu  (روہو)  ' }, { maxNameLength: 20 });
    assert.equal(ok.success, true);
    assert.equal(ok.data.name, 'Rohu (روہو)');

    const tooLong = validateFishPayload({ name: 'A'.repeat(21) }, { maxNameLength: 20 });
    assert.equal(tooLong.success, false);
    assert.equal(tooLong.code, ERROR_CODES.MAX_LENGTH);

    const extra = validateFishPayload({ name: 'Rohu', evil: true });
    assert.equal(extra.success, false);
    assert.equal(extra.code, ERROR_CODES.UNKNOWN_PROPERTY);
  });

  it('validates supplier payload and returns simultaneous fieldErrors', () => {
    const bad = validateSupplierPayload({
      name: '   ',
      mobile: 'abc123',
      shop_name: 'S'.repeat(101),
      address: 'A'.repeat(256)
    });
    assert.equal(bad.success, false);
    assert.ok(bad.fieldErrors.name);
    assert.ok(bad.fieldErrors.mobile);
    assert.ok(bad.fieldErrors.shop_name);
    assert.ok(bad.fieldErrors.address);
  });

  it('validates restock input requiring positive integer supplierId and unit precision', () => {
    const missingSupplier = validateRestockInput({
      fishId: 1,
      supplierId: null,
      amount: 10,
      purchasePrice: 500
    });
    assert.equal(missingSupplier.success, false);
    assert.ok(missingSupplier.fieldErrors.supplierId);

    const fracPiece = validateRestockInput(
      { fishId: 1, supplierId: 2, amount: 1.5, purchasePrice: 500 },
      DEFAULT_CONFIG.validation,
      { unitType: 'piece' }
    );
    assert.equal(fracPiece.success, false);
    assert.equal(fracPiece.fieldErrors.amount.code, ERROR_CODES.INTEGER_REQUIRED);

    const validKg = validateRestockInput({
      fishId: 1,
      supplierId: 2,
      amount: 12.25,
      purchasePrice: 550.5,
      requestId: 'req-12345678'
    });
    assert.equal(validKg.success, true);
    assert.equal(validKg.data.amountUnits, 12250);
    assert.equal(validKg.data.purchasePricePaisa, 55050);
  });

  it('rejects duplicate fish_id, excessive discount, and bad precision in sales transactions while allowing 100% discount', () => {
    const dup = validateTransactionPayload({
      items: [
        { fish_id: 1, quantity: 2, selling_price: 500 },
        { fish_id: 1, quantity: 3, selling_price: 500 }
      ]
    });
    assert.equal(dup.success, false);
    assert.equal(dup.fieldErrors['items[1].fish_id'].code, ERROR_CODES.DUPLICATE_ITEM);

    const overDiscount = validateTransactionPayload({
      items: [{ fish_id: 1, quantity: 2, selling_price: 500 }],
      discount: 1000.01
    });
    assert.equal(overDiscount.success, false);
    assert.equal(overDiscount.code, ERROR_CODES.DISCOUNT_EXCEEDS_SUBTOTAL);

    const fullDiscount = validateTransactionPayload({
      items: [{ fish_id: 1, quantity: 2, selling_price: 500 }],
      discount: 1000,
      isOnlinePayment: true
    });
    assert.equal(fullDiscount.success, true);
    assert.equal(fullDiscount.data.totalPaisa, 0);
  });

  it('applies defaults only when omitted and rejects explicit invalid read/report/export args', () => {
    assert.deepEqual(validatePagination(undefined, undefined), {
      success: true,
      data: { page: 1, pageSize: 50 }
    });
    assert.equal(validatePagination(0, 50).success, false);
    assert.equal(validatePagination(1, 201).success, false);
    assert.equal(validatePagination(1.5, 50).success, false);
    assert.equal(validatePagination('1', 50).success, false);

    assert.equal(validateReportFilter(undefined).data, 'all');
    assert.equal(validateReportFilter('invalid').success, false);
    assert.equal(validateTrendsPeriod(undefined).data, '30');
    assert.equal(validateTrendsPeriod('15').success, false);
    assert.equal(validateSearchQuery('   ').success, false);

    assert.equal(validateExportCsvArgs('daily', '2026-02-30', null).success, false);
    assert.equal(validateExportCsvArgs('lifetime', null, 'hacked/../../etc').success, false);
    assert.equal(validateExportCsvArgs('lifetime', null, 'month').success, true);
  });

  it('rejects prototype pollution, unknown keys, and system-managed keys in config updates', () => {
    const protoPayload = JSON.parse('{"__proto__":{"polluted":true}}');
    const protoRes = validateConfigPatch(DEFAULT_CONFIG, protoPayload);
    assert.equal(protoRes.success, false);
    assert.equal(protoRes.code, ERROR_CODES.PROTOTYPE_POLLUTION);

    const readonlyRes = validateConfigPatch(DEFAULT_CONFIG, { window: { defaultWidth: 1200 } });
    assert.equal(readonlyRes.success, false);
    assert.equal(readonlyRes.code, ERROR_CODES.CONFIG_READONLY_KEY);

    const invRes = validateConfigPatch(DEFAULT_CONFIG, {
      validation: { minPrice: 500, maxPrice: 100 }
    });
    assert.equal(invRes.success, false);
    assert.equal(invRes.code, ERROR_CODES.CONFIG_INVALID);

    // Startup config missing optional shop/receiptPrinter sections succeeds cleanly
    const legacyDiskConfig = {
      validation: DEFAULT_CONFIG.validation,
      stock: DEFAULT_CONFIG.stock,
      window: DEFAULT_CONFIG.window,
      unitTypes: ['kg'],
      backup: DEFAULT_CONFIG.backup,
      salesRetention: DEFAULT_CONFIG.salesRetention,
      dateFormat: 'YYYY-MM-DD'
    };
    const startupRes = validateStartupConfig(legacyDiskConfig);
    assert.equal(startupRes.success, true);
    assert.equal(startupRes.data.shop.name, DEFAULT_CONFIG.shop.name);
  });

  it('validates 6-12 digit PINs, rejects trivially weak PINs, and validates 128-bit recovery keys', () => {
    assert.equal(
      validatePinFormat('1234', { checkStrength: true }).issue.code,
      ERROR_CODES.PIN_FORMAT_INVALID
    );
    for (const weak of ['111111', '000000', '123456', '654321', '121212', '456456', '786786']) {
      assert.equal(
        validatePinFormat(weak, { checkStrength: true }).issue.code,
        ERROR_CODES.PIN_TOO_WEAK,
        `expected ${weak} to be weak`
      );
    }
    assert.equal(validatePinFormat('482917', { checkStrength: true }).ok, true);
    assert.equal(validatePinFormat('۴۸۲۹۱۷', { checkStrength: true }).value, '482917');

    assert.equal(validateRecoveryKeyFormat('ABCDEF-GHJKMN-PQRSTV-WXYZ01-23').ok, true);
    assert.equal(validateRecoveryKeyFormat('short-key').ok, false);
  });

  it('validates receipt printer settings strictly', () => {
    assert.equal(
      validateReceiptPrinterSettings({ deviceName: 'XP-80', paperWidth: 80, printableWidth: 70 })
        .success,
      true
    );
    // Preserves consecutive/edge spaces in OS printer names so exact matching works
    const spaced = validateReceiptPrinterSettings({
      deviceName: 'POS-80  Series ',
      paperWidth: 80,
      printableWidth: 70
    });
    assert.equal(spaced.success, true);
    assert.equal(spaced.data.deviceName, 'POS-80  Series ');

    const cfgSpaced = validateConfigPatch(DEFAULT_CONFIG, {
      receiptPrinter: { deviceName: 'POS-80  Series ', paperWidth: 80, printableWidth: 70 }
    });
    assert.equal(cfgSpaced.success, true);
    assert.equal(cfgSpaced.data.receiptPrinter.deviceName, 'POS-80  Series ');

    assert.equal(
      validateReceiptPrinterSettings({
        deviceName: 'Bad\u0000Printer',
        paperWidth: 80,
        printableWidth: 70
      }).success,
      false
    );
    assert.equal(
      validateReceiptPrinterSettings({
        deviceName: 'XP-80',
        paperWidth: 80,
        printableWidth: 70,
        extra: 1
      }).success,
      false
    );
  });
});

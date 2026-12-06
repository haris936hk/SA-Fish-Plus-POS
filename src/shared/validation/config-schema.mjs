// Centralized configuration schema, hard invariants, and editable vs system-managed split.

import { ERROR_CODES, ERROR_CATEGORIES } from './error-codes.mjs';
import { createIssue, createFailure, addFieldError } from './errors.mjs';
import { normalizePhone, normalizeText, codePointLength } from './normalize.mjs';
import { parseStrictDecimal } from './precision.mjs';
import {
  isPlainObject,
  assertSafePayloadStructure,
  rejectUnknownKeys,
  validateNormalizedString,
  validatePrinterDeviceName,
  validateCalendarDate
} from './primitives.mjs';

export const ALLOWED_UNIT_TYPES = Object.freeze(['kg', 'piece', 'dozen', 'gram']);
export const ALLOWED_DATE_FORMATS = Object.freeze(['YYYY-MM-DD', 'DD-MM-YYYY', 'MM-DD-YYYY']);
export const ALLOWED_PAPER_WIDTHS = Object.freeze([58, 80]);
export const DEFAULT_PRINTABLE_WIDTH = Object.freeze({ 58: 48, 80: 70 });

// Hard safety invariants that user configuration can never violate
export const HARD_BOUNDS = Object.freeze({
  MIN_PRICE_FLOOR: 0.01,
  MAX_PRICE_CEILING: 10_000_000,
  MIN_QTY_FLOOR: 0.001,
  MAX_QTY_CEILING: 1_000_000,
  NAME_LENGTH_MIN: 10,
  NAME_LENGTH_MAX: 200,
  STOCK_THRESHOLD_MAX: 100_000,
  WINDOW_MIN_WIDTH: 800,
  WINDOW_MAX_WIDTH: 7680,
  WINDOW_MIN_HEIGHT: 600,
  WINDOW_MAX_HEIGHT: 4320,
  MAX_PAYMENT_METHODS: 20
});

export const RENDERER_EDITABLE_CONFIG_KEYS = Object.freeze([
  'shop',
  'validation',
  'stock',
  'receiptPrinter',
  'unitTypes',
  'dateFormat'
]);

export const SYSTEM_MANAGED_CONFIG_KEYS = Object.freeze(['window', 'backup', 'salesRetention']);
export const ALL_CONFIG_KEYS = Object.freeze([
  ...RENDERER_EDITABLE_CONFIG_KEYS,
  ...SYSTEM_MANAGED_CONFIG_KEYS
]);

export const DEFAULT_CONFIG = Object.freeze({
  shop: {
    name: 'SA FISH PLUS',
    address: 'Shop No. W-644 Gunj Mandi Rawalpindi',
    phone: '+92-3008501724, 051-5534607',
    accountNumber: '03437701724',
    paymentMethods: [
      { service: 'Easypaisa', name: 'Sheikh Asif' },
      { service: 'Jazzcash', name: 'Fish Plus' }
    ]
  },
  validation: {
    minPrice: 0.01,
    maxPrice: 100000,
    minQuantity: 0.01,
    maxQuantity: 10000,
    maxNameLength: 50
  },
  stock: {
    warningThreshold: 10,
    criticalThreshold: 5
  },
  receiptPrinter: {
    deviceName: '',
    paperWidth: 80,
    printableWidth: 70
  },
  window: {
    defaultWidth: 1920,
    defaultHeight: 1080,
    minWidth: 1280,
    minHeight: 720
  },
  unitTypes: ['kg', 'piece', 'dozen', 'gram'],
  backup: {
    intervalDays: 7,
    lastBackup: null
  },
  salesRetention: {
    days: 90
  },
  dateFormat: 'YYYY-MM-DD'
});

export function cloneConfig(cfg) {
  return JSON.parse(JSON.stringify(cfg));
}

export function getPublicConfigSubset(fullConfig) {
  const src = fullConfig || DEFAULT_CONFIG;
  return cloneConfig({
    shop: src.shop,
    validation: src.validation,
    stock: src.stock,
    receiptPrinter: src.receiptPrinter,
    unitTypes: src.unitTypes,
    dateFormat: src.dateFormat
  });
}

function validatePaymentAccountNumber(value, field = 'Account Number') {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: '' };
  }
  const textRes = normalizeText(value, { multiline: false, collapseSpaces: true, field });
  if (!textRes.ok) return textRes;
  const trimmed = textRes.value;
  if (trimmed === '') return { ok: true, value: '' };
  const len = codePointLength(trimmed);
  if (len < 6 || len > 34 || !/^[A-Za-z0-9\s-]+$/.test(trimmed)) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_ACCOUNT_NUMBER, { field }) };
  }
  return { ok: true, value: trimmed };
}

function validateShopPhoneList(value, field = 'Shop Phone') {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: '' };
  }
  const textRes = normalizeText(value, { multiline: false, collapseSpaces: true, field });
  if (!textRes.ok) return textRes;
  if (textRes.value === '') return { ok: true, value: '' };
  if (codePointLength(textRes.value) > 100) {
    return { ok: false, issue: createIssue(ERROR_CODES.MAX_LENGTH, { field, max: 100 }) };
  }

  const parts = textRes.value
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0 || parts.length > 3) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_PHONE, { field }) };
  }
  for (const part of parts) {
    const phoneRes = normalizePhone(part, { required: true, field });
    if (!phoneRes.ok) {
      return { ok: false, issue: phoneRes.issue };
    }
  }
  return { ok: true, value: parts.join(', ') };
}

function validateShopSection(shop, fieldErrors) {
  if (!isPlainObject(shop)) {
    addFieldError(fieldErrors, 'shop', createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Shop' }));
    return null;
  }
  const allowed = ['name', 'address', 'phone', 'accountNumber', 'paymentMethods'];
  const unk = rejectUnknownKeys(shop, allowed);
  if (!unk.ok) {
    addFieldError(fieldErrors, 'shop', unk.issue);
    return null;
  }

  const out = {};
  const nameRes = validateNormalizedString(shop.name, {
    field: 'Shop Name',
    required: true,
    maxLength: 100
  });
  if (!nameRes.ok) addFieldError(fieldErrors, 'shop.name', nameRes.issue);
  else out.name = nameRes.value;

  const addrRes = validateNormalizedString(shop.address ?? '', {
    field: 'Shop Address',
    required: false,
    maxLength: 255,
    multiline: true
  });
  if (!addrRes.ok) addFieldError(fieldErrors, 'shop.address', addrRes.issue);
  else out.address = addrRes.value ?? '';

  const phoneRes = validateShopPhoneList(shop.phone ?? '');
  if (!phoneRes.ok) addFieldError(fieldErrors, 'shop.phone', phoneRes.issue);
  else out.phone = phoneRes.value;

  const acctRes = validatePaymentAccountNumber(shop.accountNumber ?? '');
  if (!acctRes.ok) addFieldError(fieldErrors, 'shop.accountNumber', acctRes.issue);
  else out.accountNumber = acctRes.value;

  if (!Array.isArray(shop.paymentMethods)) {
    addFieldError(
      fieldErrors,
      'shop.paymentMethods',
      createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Payment Methods' })
    );
  } else if (shop.paymentMethods.length > HARD_BOUNDS.MAX_PAYMENT_METHODS) {
    addFieldError(
      fieldErrors,
      'shop.paymentMethods',
      createIssue(ERROR_CODES.TOO_MANY_ITEMS, { max: HARD_BOUNDS.MAX_PAYMENT_METHODS })
    );
  } else {
    out.paymentMethods = [];
    shop.paymentMethods.forEach((method, idx) => {
      const prefix = `shop.paymentMethods[${idx}]`;
      if (!isPlainObject(method)) {
        addFieldError(
          fieldErrors,
          prefix,
          createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Payment Method' })
        );
        return;
      }
      const mUnk = rejectUnknownKeys(method, ['service', 'name']);
      if (!mUnk.ok) {
        addFieldError(fieldErrors, prefix, mUnk.issue);
        return;
      }
      const svc = validateNormalizedString(method.service, {
        field: 'Payment Service',
        required: true,
        maxLength: 50
      });
      const accName = validateNormalizedString(method.name, {
        field: 'Account Holder Name',
        required: true,
        maxLength: 100
      });
      if (!svc.ok) addFieldError(fieldErrors, `${prefix}.service`, svc.issue);
      if (!accName.ok) addFieldError(fieldErrors, `${prefix}.name`, accName.issue);
      if (svc.ok && accName.ok) {
        out.paymentMethods.push({ service: svc.value, name: accName.value });
      }
    });
  }

  return out;
}

function validateValidationSection(section, fieldErrors) {
  if (!isPlainObject(section)) {
    addFieldError(
      fieldErrors,
      'validation',
      createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Validation Settings' })
    );
    return null;
  }
  const unk = rejectUnknownKeys(section, [
    'minPrice',
    'maxPrice',
    'minQuantity',
    'maxQuantity',
    'maxNameLength'
  ]);
  if (!unk.ok) {
    addFieldError(fieldErrors, 'validation', unk.issue);
    return null;
  }

  const minPrice = parseStrictDecimal(section.minPrice, {
    maxDecimals: 2,
    min: HARD_BOUNDS.MIN_PRICE_FLOOR,
    max: HARD_BOUNDS.MAX_PRICE_CEILING,
    field: 'Minimum Price'
  });
  const maxPrice = parseStrictDecimal(section.maxPrice, {
    maxDecimals: 2,
    min: HARD_BOUNDS.MIN_PRICE_FLOOR,
    max: HARD_BOUNDS.MAX_PRICE_CEILING,
    field: 'Maximum Price'
  });
  const minQty = parseStrictDecimal(section.minQuantity, {
    maxDecimals: 3,
    min: HARD_BOUNDS.MIN_QTY_FLOOR,
    max: HARD_BOUNDS.MAX_QTY_CEILING,
    field: 'Minimum Quantity'
  });
  const maxQty = parseStrictDecimal(section.maxQuantity, {
    maxDecimals: 3,
    min: HARD_BOUNDS.MIN_QTY_FLOOR,
    max: HARD_BOUNDS.MAX_QTY_CEILING,
    field: 'Maximum Quantity'
  });
  const maxNameLen = parseStrictDecimal(section.maxNameLength, {
    maxDecimals: 0,
    min: HARD_BOUNDS.NAME_LENGTH_MIN,
    max: HARD_BOUNDS.NAME_LENGTH_MAX,
    field: 'Maximum Name Length'
  });

  if (!minPrice.ok) addFieldError(fieldErrors, 'validation.minPrice', minPrice.issue);
  if (!maxPrice.ok) addFieldError(fieldErrors, 'validation.maxPrice', maxPrice.issue);
  if (!minQty.ok) addFieldError(fieldErrors, 'validation.minQuantity', minQty.issue);
  if (!maxQty.ok) addFieldError(fieldErrors, 'validation.maxQuantity', maxQty.issue);
  if (!maxNameLen.ok) addFieldError(fieldErrors, 'validation.maxNameLength', maxNameLen.issue);

  if (minPrice.ok && maxPrice.ok && minPrice.value > maxPrice.value) {
    addFieldError(
      fieldErrors,
      'validation.minPrice',
      createIssue(ERROR_CODES.CONFIG_INVARIANT_VIOLATION)
    );
  }
  if (minQty.ok && maxQty.ok && minQty.value > maxQty.value) {
    addFieldError(
      fieldErrors,
      'validation.minQuantity',
      createIssue(ERROR_CODES.CONFIG_INVARIANT_VIOLATION)
    );
  }

  return {
    minPrice: minPrice.value,
    maxPrice: maxPrice.value,
    minQuantity: minQty.value,
    maxQuantity: maxQty.value,
    maxNameLength: maxNameLen.value
  };
}

function validateStockSection(section, fieldErrors) {
  if (!isPlainObject(section)) {
    addFieldError(
      fieldErrors,
      'stock',
      createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Stock Thresholds' })
    );
    return null;
  }
  const unk = rejectUnknownKeys(section, ['warningThreshold', 'criticalThreshold']);
  if (!unk.ok) {
    addFieldError(fieldErrors, 'stock', unk.issue);
    return null;
  }

  const warning = parseStrictDecimal(section.warningThreshold, {
    maxDecimals: 3,
    min: 0,
    max: HARD_BOUNDS.STOCK_THRESHOLD_MAX,
    field: 'Warning Threshold'
  });
  const critical = parseStrictDecimal(section.criticalThreshold, {
    maxDecimals: 3,
    min: 0,
    max: HARD_BOUNDS.STOCK_THRESHOLD_MAX,
    field: 'Critical Threshold'
  });

  if (!warning.ok) addFieldError(fieldErrors, 'stock.warningThreshold', warning.issue);
  if (!critical.ok) addFieldError(fieldErrors, 'stock.criticalThreshold', critical.issue);
  if (warning.ok && critical.ok && critical.value > warning.value) {
    addFieldError(
      fieldErrors,
      'stock.criticalThreshold',
      createIssue(ERROR_CODES.CONFIG_INVARIANT_VIOLATION)
    );
  }

  return { warningThreshold: warning.value, criticalThreshold: critical.value };
}

function validateReceiptPrinterSection(section, fieldErrors) {
  if (!isPlainObject(section)) {
    addFieldError(
      fieldErrors,
      'receiptPrinter',
      createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Receipt Printer' })
    );
    return null;
  }
  const unk = rejectUnknownKeys(section, ['deviceName', 'paperWidth', 'printableWidth']);
  if (!unk.ok) {
    addFieldError(fieldErrors, 'receiptPrinter', unk.issue);
    return null;
  }

  const deviceRes = validatePrinterDeviceName(section.deviceName ?? '', {
    field: 'Printer Name',
    maxLength: 255
  });
  if (!deviceRes.ok) addFieldError(fieldErrors, 'receiptPrinter.deviceName', deviceRes.issue);

  if (
    typeof section.paperWidth !== 'number' ||
    !ALLOWED_PAPER_WIDTHS.includes(section.paperWidth)
  ) {
    addFieldError(
      fieldErrors,
      'receiptPrinter.paperWidth',
      createIssue(ERROR_CODES.INVALID_OPTION, { field: 'Paper Width' })
    );
    return null;
  }

  const maxPrintable = section.paperWidth - 6;
  const printableRes = parseStrictDecimal(section.printableWidth, {
    maxDecimals: 2,
    min: 40,
    max: maxPrintable,
    field: 'Printable Width'
  });
  if (!printableRes.ok) {
    addFieldError(fieldErrors, 'receiptPrinter.printableWidth', printableRes.issue);
  }

  return {
    deviceName: deviceRes.ok ? (deviceRes.value ?? '') : '',
    paperWidth: section.paperWidth,
    printableWidth: printableRes.ok
      ? printableRes.value
      : DEFAULT_PRINTABLE_WIDTH[section.paperWidth]
  };
}

function validateWindowSection(section, fieldErrors) {
  if (!isPlainObject(section)) {
    addFieldError(
      fieldErrors,
      'window',
      createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Window Settings' })
    );
    return null;
  }
  const unk = rejectUnknownKeys(section, [
    'defaultWidth',
    'defaultHeight',
    'minWidth',
    'minHeight'
  ]);
  if (!unk.ok) {
    addFieldError(fieldErrors, 'window', unk.issue);
    return null;
  }

  const minW = parseStrictDecimal(section.minWidth, {
    maxDecimals: 0,
    min: HARD_BOUNDS.WINDOW_MIN_WIDTH,
    max: HARD_BOUNDS.WINDOW_MAX_WIDTH,
    field: 'Minimum Width'
  });
  const minH = parseStrictDecimal(section.minHeight, {
    maxDecimals: 0,
    min: HARD_BOUNDS.WINDOW_MIN_HEIGHT,
    max: HARD_BOUNDS.WINDOW_MAX_HEIGHT,
    field: 'Minimum Height'
  });
  const defW = parseStrictDecimal(section.defaultWidth, {
    maxDecimals: 0,
    min: HARD_BOUNDS.WINDOW_MIN_WIDTH,
    max: HARD_BOUNDS.WINDOW_MAX_WIDTH,
    field: 'Default Width'
  });
  const defH = parseStrictDecimal(section.defaultHeight, {
    maxDecimals: 0,
    min: HARD_BOUNDS.WINDOW_MIN_HEIGHT,
    max: HARD_BOUNDS.WINDOW_MAX_HEIGHT,
    field: 'Default Height'
  });

  if (!minW.ok) addFieldError(fieldErrors, 'window.minWidth', minW.issue);
  if (!minH.ok) addFieldError(fieldErrors, 'window.minHeight', minH.issue);
  if (!defW.ok) addFieldError(fieldErrors, 'window.defaultWidth', defW.issue);
  if (!defH.ok) addFieldError(fieldErrors, 'window.defaultHeight', defH.issue);

  if (minW.ok && defW.ok && defW.value < minW.value) {
    addFieldError(
      fieldErrors,
      'window.defaultWidth',
      createIssue(ERROR_CODES.CONFIG_INVARIANT_VIOLATION)
    );
  }
  if (minH.ok && defH.ok && defH.value < minH.value) {
    addFieldError(
      fieldErrors,
      'window.defaultHeight',
      createIssue(ERROR_CODES.CONFIG_INVARIANT_VIOLATION)
    );
  }

  return {
    defaultWidth: defW.value,
    defaultHeight: defH.value,
    minWidth: minW.value,
    minHeight: minH.value
  };
}

function validateBackupSection(section, fieldErrors) {
  if (!isPlainObject(section)) {
    addFieldError(
      fieldErrors,
      'backup',
      createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Backup Settings' })
    );
    return null;
  }
  const unk = rejectUnknownKeys(section, ['intervalDays', 'lastBackup']);
  if (!unk.ok) {
    addFieldError(fieldErrors, 'backup', unk.issue);
    return null;
  }

  const interval = parseStrictDecimal(section.intervalDays, {
    maxDecimals: 0,
    min: 1,
    max: 365,
    field: 'Backup Interval'
  });
  if (!interval.ok) addFieldError(fieldErrors, 'backup.intervalDays', interval.issue);

  let lastBackup = null;
  if (section.lastBackup !== null && section.lastBackup !== undefined) {
    if (typeof section.lastBackup === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(section.lastBackup)) {
      const dateRes = validateCalendarDate(section.lastBackup, {
        field: 'Last Backup',
        allowFuture: false
      });
      if (!dateRes.ok) addFieldError(fieldErrors, 'backup.lastBackup', dateRes.issue);
      else lastBackup = dateRes.value;
    } else if (
      typeof section.lastBackup === 'string' &&
      !Number.isNaN(Date.parse(section.lastBackup))
    ) {
      lastBackup = section.lastBackup;
    } else {
      addFieldError(
        fieldErrors,
        'backup.lastBackup',
        createIssue(ERROR_CODES.INVALID_DATE_VALUE, { field: 'Last Backup' })
      );
    }
  }

  return { intervalDays: interval.value, lastBackup };
}

function validateSalesRetentionSection(section, fieldErrors) {
  if (!isPlainObject(section)) {
    addFieldError(
      fieldErrors,
      'salesRetention',
      createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Sales Retention' })
    );
    return null;
  }
  const unk = rejectUnknownKeys(section, ['days']);
  if (!unk.ok) {
    addFieldError(fieldErrors, 'salesRetention', unk.issue);
    return null;
  }
  const days = parseStrictDecimal(section.days, {
    maxDecimals: 0,
    min: 1,
    max: 3650,
    field: 'Retention Days'
  });
  if (!days.ok) addFieldError(fieldErrors, 'salesRetention.days', days.issue);
  return { days: days.value };
}

/**
 * Safely merges a validated partial section onto a base config without mutating base
 * or allowing prototype pollution.
 */
function mergeSectionSafe(base, patch) {
  const merged = cloneConfig(base);
  for (const key of Object.keys(patch)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const val = patch[key];
    if (isPlainObject(val) && isPlainObject(merged[key])) {
      merged[key] = { ...merged[key], ...val };
    } else {
      merged[key] = val;
    }
  }
  return merged;
}

/**
 * Validates a complete configuration object.
 */
export function validateFullConfig(rawConfig) {
  const structErr = assertSafePayloadStructure(rawConfig);
  if (structErr) {
    return createFailure(structErr.code, {
      category: ERROR_CATEGORIES.CONFIG,
      params: structErr.params,
      error: structErr.error
    });
  }
  if (!isPlainObject(rawConfig)) {
    return createFailure(ERROR_CODES.CONFIG_INVALID, { category: ERROR_CATEGORIES.CONFIG });
  }
  const unk = rejectUnknownKeys(rawConfig, ALL_CONFIG_KEYS);
  if (!unk.ok) {
    return createFailure(unk.issue.code, {
      category: ERROR_CATEGORIES.CONFIG,
      params: unk.issue.params,
      error: unk.issue.error
    });
  }

  const fieldErrors = {};
  const shop = validateShopSection(rawConfig.shop, fieldErrors);
  const validation = validateValidationSection(rawConfig.validation, fieldErrors);
  const stock = validateStockSection(rawConfig.stock, fieldErrors);
  const receiptPrinter = validateReceiptPrinterSection(rawConfig.receiptPrinter, fieldErrors);
  const windowCfg = validateWindowSection(rawConfig.window, fieldErrors);
  const backup = validateBackupSection(rawConfig.backup, fieldErrors);
  const salesRetention = validateSalesRetentionSection(rawConfig.salesRetention, fieldErrors);

  let unitTypes = [];
  if (!Array.isArray(rawConfig.unitTypes) || rawConfig.unitTypes.length === 0) {
    addFieldError(
      fieldErrors,
      'unitTypes',
      createIssue(ERROR_CODES.INVALID_TYPE, { field: 'Unit Types' })
    );
  } else {
    const seenUnits = new Set();
    for (const unit of rawConfig.unitTypes) {
      if (typeof unit !== 'string' || !ALLOWED_UNIT_TYPES.includes(unit)) {
        addFieldError(
          fieldErrors,
          'unitTypes',
          createIssue(ERROR_CODES.INVALID_OPTION, { field: 'Unit Types' })
        );
        break;
      }
      if (!seenUnits.has(unit)) {
        seenUnits.add(unit);
        unitTypes.push(unit);
      }
    }
  }

  if (
    typeof rawConfig.dateFormat !== 'string' ||
    !ALLOWED_DATE_FORMATS.includes(rawConfig.dateFormat)
  ) {
    addFieldError(
      fieldErrors,
      'dateFormat',
      createIssue(ERROR_CODES.INVALID_OPTION, { field: 'Date Format' })
    );
  }

  if (Object.keys(fieldErrors).length > 0) {
    return createFailure(ERROR_CODES.CONFIG_INVALID, {
      category: ERROR_CATEGORIES.CONFIG,
      fieldErrors
    });
  }

  return {
    success: true,
    data: {
      shop,
      validation,
      stock,
      receiptPrinter,
      window: windowCfg,
      unitTypes,
      backup,
      salesRetention,
      dateFormat: rawConfig.dateFormat
    }
  };
}

/**
 * Validates a partial config update against an existing base config.
 * When `rendererEditableOnly` is true, rejects system-managed keys (window, backup, salesRetention).
 */
export function validateConfigPatch(baseConfig, patch, options = {}) {
  const { rendererEditableOnly = true } = options;

  const structErr = assertSafePayloadStructure(patch);
  if (structErr) {
    return createFailure(structErr.code, {
      category: ERROR_CATEGORIES.CONFIG,
      params: structErr.params,
      error: structErr.error
    });
  }
  if (!isPlainObject(patch)) {
    return createFailure(ERROR_CODES.CONFIG_INVALID, { category: ERROR_CATEGORIES.CONFIG });
  }

  const patchKeys = Object.keys(patch);
  if (patchKeys.length === 0) {
    return createFailure(ERROR_CODES.CONFIG_INVALID, { category: ERROR_CATEGORIES.CONFIG });
  }

  const editableSet = new Set(RENDERER_EDITABLE_CONFIG_KEYS);
  const systemSet = new Set(SYSTEM_MANAGED_CONFIG_KEYS);
  const allSet = new Set(ALL_CONFIG_KEYS);

  for (const key of patchKeys) {
    if (!allSet.has(key)) {
      return createFailure(ERROR_CODES.UNKNOWN_PROPERTY, {
        category: ERROR_CATEGORIES.CONFIG,
        params: { property: key }
      });
    }
    if (rendererEditableOnly && systemSet.has(key) && !editableSet.has(key)) {
      return createFailure(ERROR_CODES.CONFIG_READONLY_KEY, {
        category: ERROR_CATEGORIES.CONFIG,
        params: { property: key }
      });
    }
  }

  // Validate nested section shapes before merging so malformed nested primitives don't silently merge
  for (const key of patchKeys) {
    if (
      [
        'shop',
        'validation',
        'stock',
        'receiptPrinter',
        'window',
        'backup',
        'salesRetention'
      ].includes(key) &&
      !isPlainObject(patch[key])
    ) {
      return createFailure(ERROR_CODES.INVALID_TYPE, {
        category: ERROR_CATEGORIES.CONFIG,
        params: { field: key },
        fieldErrors: { [key]: createIssue(ERROR_CODES.INVALID_TYPE, { field: key }) }
      });
    }
  }

  const merged = mergeSectionSafe(baseConfig || DEFAULT_CONFIG, patch);
  return validateFullConfig(merged);
}

/**
 * Validates a startup config loaded from disk where optional top-level sections may be absent
 * (e.g. legacy config.json without `shop` or `receiptPrinter`), filling ONLY absent sections from defaults
 * while strictly failing on explicitly present invalid values or unknown keys.
 */
export function validateStartupConfig(parsedFromDisk) {
  const structErr = assertSafePayloadStructure(parsedFromDisk);
  if (structErr) {
    return createFailure(structErr.code, {
      category: ERROR_CATEGORIES.CONFIG,
      params: structErr.params,
      error: structErr.error
    });
  }
  if (!isPlainObject(parsedFromDisk)) {
    return createFailure(ERROR_CODES.CONFIG_INVALID, { category: ERROR_CATEGORIES.CONFIG });
  }
  const unk = rejectUnknownKeys(parsedFromDisk, ALL_CONFIG_KEYS);
  if (!unk.ok) {
    return createFailure(unk.issue.code, {
      category: ERROR_CATEGORIES.CONFIG,
      params: unk.issue.params,
      error: unk.issue.error
    });
  }

  const candidate = cloneConfig(DEFAULT_CONFIG);
  for (const key of Object.keys(parsedFromDisk)) {
    const val = parsedFromDisk[key];
    if (isPlainObject(val) && isPlainObject(candidate[key])) {
      candidate[key] = { ...candidate[key], ...val };
    } else {
      candidate[key] = val;
    }
  }
  return validateFullConfig(candidate);
}

// Domain validation schemas for Fish, Suppliers, Restock, Sales, Reports, Exports, Receipts & PINs.

import { ERROR_CODES } from './error-codes.mjs';
import { createIssue, createFailure, createValidationFailure, addFieldError } from './errors.mjs';
import { normalizePhone, convertUnicodeDigits, normalizeCanonicalNameKey } from './normalize.mjs';
import {
  parseStrictDecimal,
  getUnitQuantitySpec,
  multiplyUnitsByPaisa,
  MAX_TRANSACTION_TOTAL_PAISA,
  fromPaisa
} from './precision.mjs';
import {
  isPlainObject,
  assertSafePayloadStructure,
  rejectUnknownKeys,
  validatePositiveId,
  validateNormalizedString,
  validatePrinterDeviceName,
  validateCalendarDate,
  validateEnumValue,
  validateRequestId,
  validateBoolean
} from './primitives.mjs';
import { DEFAULT_CONFIG, ALLOWED_PAPER_WIDTHS } from './config-schema.mjs';

export const ALLOWED_REPORT_FILTERS = Object.freeze(['all', 'week', 'month', 'year']);
export const ALLOWED_TREND_PERIODS = Object.freeze(['7', '30', '90', '365']);
export const ALLOWED_EXPORT_TYPES = Object.freeze([
  'daily',
  'inventory',
  'supplier',
  'lifetime',
  'performance'
]);

export const RESOURCE_LIMITS = Object.freeze({
  MAX_TRANSACTION_ITEMS: 100,
  MAX_PAGE_SIZE: 200,
  MAX_PAGE_NUMBER: 10000,
  MAX_SEARCH_LENGTH: 100,
  MAX_EXPORT_ROWS: 100000,
  PIN_MIN_LENGTH: 6,
  PIN_MAX_LENGTH: 12
});

function resolveValidationBounds(validationConfig) {
  const cfg = validationConfig || DEFAULT_CONFIG.validation;
  return {
    minPrice: Number.isFinite(cfg.minPrice) ? cfg.minPrice : DEFAULT_CONFIG.validation.minPrice,
    maxPrice: Number.isFinite(cfg.maxPrice) ? cfg.maxPrice : DEFAULT_CONFIG.validation.maxPrice,
    minQuantity: Number.isFinite(cfg.minQuantity)
      ? cfg.minQuantity
      : DEFAULT_CONFIG.validation.minQuantity,
    maxQuantity: Number.isFinite(cfg.maxQuantity)
      ? cfg.maxQuantity
      : DEFAULT_CONFIG.validation.maxQuantity,
    maxNameLength: Number.isSafeInteger(cfg.maxNameLength)
      ? cfg.maxNameLength
      : DEFAULT_CONFIG.validation.maxNameLength
  };
}

export function validateFishPayload(data, validationConfig) {
  const bounds = resolveValidationBounds(validationConfig);
  const structErr = assertSafePayloadStructure(data);
  if (structErr) return createFailure(structErr.code, { params: structErr.params });
  if (!isPlainObject(data)) return createFailure(ERROR_CODES.INVALID_PAYLOAD);

  const unk = rejectUnknownKeys(data, ['name']);
  if (!unk.ok) {
    return createFailure(unk.issue.code, { params: unk.issue.params });
  }

  const fieldErrors = {};
  const nameRes = validateNormalizedString(data.name, {
    field: 'Fish Name',
    required: true,
    maxLength: bounds.maxNameLength
  });
  if (!nameRes.ok) {
    addFieldError(fieldErrors, 'name', nameRes.issue);
    return createValidationFailure(fieldErrors);
  }

  return {
    success: true,
    data: {
      name: nameRes.value,
      canonicalNameKey: normalizeCanonicalNameKey(nameRes.value)
    }
  };
}

export function validateSupplierPayload(data) {
  const structErr = assertSafePayloadStructure(data);
  if (structErr) return createFailure(structErr.code, { params: structErr.params });
  if (!isPlainObject(data)) return createFailure(ERROR_CODES.INVALID_PAYLOAD);

  const unk = rejectUnknownKeys(data, ['name', 'mobile', 'shop_name', 'address']);
  if (!unk.ok) {
    return createFailure(unk.issue.code, { params: unk.issue.params });
  }

  const fieldErrors = {};

  const nameRes = validateNormalizedString(data.name, {
    field: 'Supplier Name',
    required: true,
    maxLength: 100
  });
  if (!nameRes.ok) addFieldError(fieldErrors, 'name', nameRes.issue);

  const mobileRes = normalizePhone(data.mobile, {
    field: 'Mobile Number',
    required: false,
    maxFormattedLength: 25
  });
  if (!mobileRes.ok) addFieldError(fieldErrors, 'mobile', mobileRes.issue);

  const shopRes = validateNormalizedString(data.shop_name, {
    field: 'Shop Name',
    required: false,
    maxLength: 100
  });
  if (!shopRes.ok) addFieldError(fieldErrors, 'shop_name', shopRes.issue);

  const addrRes = validateNormalizedString(data.address, {
    field: 'Address',
    required: false,
    maxLength: 255,
    multiline: true
  });
  if (!addrRes.ok) addFieldError(fieldErrors, 'address', addrRes.issue);

  if (Object.keys(fieldErrors).length > 0) {
    return createValidationFailure(fieldErrors);
  }

  return {
    success: true,
    data: {
      name: nameRes.value,
      mobile: mobileRes.value,
      shop_name: shopRes.value,
      address: addrRes.value
    }
  };
}

export function validateRestockInput(input, validationConfig, options = {}) {
  const bounds = resolveValidationBounds(validationConfig);
  const unitType = options.unitType || 'kg';
  const qtySpec = getUnitQuantitySpec(unitType);
  const fieldErrors = {};

  const fishIdRes = validatePositiveId(input?.fishId, { field: 'Fish ID' });
  if (!fishIdRes.ok) addFieldError(fieldErrors, 'fishId', fishIdRes.issue);

  const supplierIdRes = validatePositiveId(input?.supplierId, { field: 'Supplier' });
  if (!supplierIdRes.ok) addFieldError(fieldErrors, 'supplierId', supplierIdRes.issue);

  const minQty = qtySpec.discrete ? Math.max(1, Math.ceil(bounds.minQuantity)) : bounds.minQuantity;
  const amountRes = parseStrictDecimal(input?.amount, {
    maxDecimals: qtySpec.decimals,
    min: minQty,
    max: bounds.maxQuantity,
    field: 'Restock Amount'
  });
  if (!amountRes.ok) addFieldError(fieldErrors, 'amount', amountRes.issue);

  const priceRes = parseStrictDecimal(input?.purchasePrice, {
    maxDecimals: 2,
    min: bounds.minPrice,
    max: bounds.maxPrice,
    field: 'Purchase Price'
  });
  if (!priceRes.ok) addFieldError(fieldErrors, 'purchasePrice', priceRes.issue);

  const reqIdRes = validateRequestId(input?.requestId, { required: false });
  if (!reqIdRes.ok) addFieldError(fieldErrors, 'requestId', reqIdRes.issue);

  if (Object.keys(fieldErrors).length > 0) {
    return createValidationFailure(fieldErrors);
  }

  const totalPaisa = multiplyUnitsByPaisa(amountRes.scaled, priceRes.scaled, unitType);
  if (totalPaisa > MAX_TRANSACTION_TOTAL_PAISA) {
    addFieldError(fieldErrors, 'amount', createIssue(ERROR_CODES.TOTAL_EXCEEDS_LIMIT));
    return createValidationFailure(fieldErrors);
  }

  return {
    success: true,
    data: {
      fishId: fishIdRes.value,
      supplierId: supplierIdRes.value,
      amount: amountRes.value,
      amountUnits: amountRes.scaled,
      purchasePrice: priceRes.value,
      purchasePricePaisa: priceRes.scaled,
      totalPaisa,
      requestId: reqIdRes.value
    }
  };
}

export function validateTransactionPayload(data, validationConfig, options = {}) {
  const bounds = resolveValidationBounds(validationConfig);
  const unitTypesByFishId = options.unitTypesByFishId || null;

  const structErr = assertSafePayloadStructure(data);
  if (structErr) return createFailure(structErr.code, { params: structErr.params });
  if (!isPlainObject(data)) return createFailure(ERROR_CODES.INVALID_PAYLOAD);

  const unk = rejectUnknownKeys(data, ['items', 'isOnlinePayment', 'discount', 'requestId']);
  if (!unk.ok) {
    return createFailure(unk.issue.code, { params: unk.issue.params });
  }

  const fieldErrors = {};

  if (!Array.isArray(data.items) || data.items.length === 0) {
    addFieldError(fieldErrors, 'items', createIssue(ERROR_CODES.EMPTY_ITEMS));
    return createValidationFailure(fieldErrors);
  }

  if (data.items.length > RESOURCE_LIMITS.MAX_TRANSACTION_ITEMS) {
    addFieldError(
      fieldErrors,
      'items',
      createIssue(ERROR_CODES.TOO_MANY_ITEMS, { max: RESOURCE_LIMITS.MAX_TRANSACTION_ITEMS })
    );
    return createValidationFailure(fieldErrors);
  }

  const onlineRes = validateBoolean(data.isOnlinePayment, {
    field: 'Online Payment',
    defaultValue: false
  });
  if (!onlineRes.ok) addFieldError(fieldErrors, 'isOnlinePayment', onlineRes.issue);

  const reqIdRes = validateRequestId(data.requestId, { required: false });
  if (!reqIdRes.ok) addFieldError(fieldErrors, 'requestId', reqIdRes.issue);

  const seenFishIds = new Set();
  const normalizedItems = [];
  let subtotalPaisa = 0;

  for (let i = 0; i < data.items.length; i += 1) {
    const item = data.items[i];
    const prefix = `items[${i}]`;

    if (!isPlainObject(item)) {
      addFieldError(fieldErrors, prefix, createIssue(ERROR_CODES.INVALID_PAYLOAD));
      continue;
    }

    const itemUnk = rejectUnknownKeys(item, ['fish_id', 'quantity', 'selling_price']);
    if (!itemUnk.ok) {
      addFieldError(fieldErrors, prefix, itemUnk.issue);
      continue;
    }

    const fishIdRes = validatePositiveId(item.fish_id, { field: 'Fish ID' });
    if (!fishIdRes.ok) {
      addFieldError(fieldErrors, `${prefix}.fish_id`, fishIdRes.issue);
    } else if (seenFishIds.has(fishIdRes.value)) {
      addFieldError(
        fieldErrors,
        `${prefix}.fish_id`,
        createIssue(ERROR_CODES.DUPLICATE_ITEM, { fishId: fishIdRes.value })
      );
    } else {
      seenFishIds.add(fishIdRes.value);
    }

    const unitType =
      fishIdRes.ok && unitTypesByFishId && unitTypesByFishId.get(fishIdRes.value)
        ? unitTypesByFishId.get(fishIdRes.value)
        : 'kg';
    const qtySpec = getUnitQuantitySpec(unitType);
    const minQty = qtySpec.discrete
      ? Math.max(1, Math.ceil(bounds.minQuantity))
      : bounds.minQuantity;

    const qtyRes = parseStrictDecimal(item.quantity, {
      maxDecimals: qtySpec.decimals,
      min: minQty,
      max: bounds.maxQuantity,
      field: 'Quantity'
    });
    if (!qtyRes.ok) addFieldError(fieldErrors, `${prefix}.quantity`, qtyRes.issue);

    const priceRes = parseStrictDecimal(item.selling_price, {
      maxDecimals: 2,
      min: bounds.minPrice,
      max: bounds.maxPrice,
      field: 'Selling Price'
    });
    if (!priceRes.ok) addFieldError(fieldErrors, `${prefix}.selling_price`, priceRes.issue);

    if (
      fishIdRes.ok &&
      qtyRes.ok &&
      priceRes.ok &&
      !Object.hasOwn(fieldErrors, `${prefix}.fish_id`)
    ) {
      const lineTotalPaisa = multiplyUnitsByPaisa(qtyRes.scaled, priceRes.scaled, unitType);
      subtotalPaisa += lineTotalPaisa;
      if (subtotalPaisa > MAX_TRANSACTION_TOTAL_PAISA) {
        addFieldError(fieldErrors, 'items', createIssue(ERROR_CODES.TOTAL_EXCEEDS_LIMIT));
        break;
      }
      normalizedItems.push({
        fish_id: fishIdRes.value,
        quantity: qtyRes.value,
        quantityUnits: qtyRes.scaled,
        unitType,
        selling_price: priceRes.value,
        sellingPricePaisa: priceRes.scaled,
        lineTotalPaisa
      });
    }
  }

  let discountValue = 0;
  let discountPaisa = 0;
  if (data.discount !== undefined) {
    if (data.discount === null) {
      addFieldError(
        fieldErrors,
        'discount',
        createIssue(ERROR_CODES.INVALID_NUMBER, { field: 'Discount' })
      );
    } else {
      const discRes = parseStrictDecimal(data.discount, {
        maxDecimals: 2,
        min: 0,
        max: MAX_TRANSACTION_TOTAL_PAISA / 100,
        field: 'Discount'
      });
      if (!discRes.ok) {
        addFieldError(fieldErrors, 'discount', discRes.issue);
      } else {
        discountValue = discRes.value;
        discountPaisa = discRes.scaled;
      }
    }
  }

  if (Object.keys(fieldErrors).length === 0 && discountPaisa > subtotalPaisa) {
    addFieldError(
      fieldErrors,
      'discount',
      createIssue(ERROR_CODES.DISCOUNT_EXCEEDS_SUBTOTAL, { max: fromPaisa(subtotalPaisa) })
    );
  }

  if (Object.keys(fieldErrors).length > 0) {
    return createValidationFailure(fieldErrors);
  }

  return {
    success: true,
    data: {
      items: normalizedItems,
      isOnlinePayment: onlineRes.value,
      discount: discountValue,
      discountPaisa,
      subtotalPaisa,
      totalPaisa: subtotalPaisa - discountPaisa,
      requestId: reqIdRes.value
    }
  };
}

export function validatePagination(page, pageSize) {
  const fieldErrors = {};
  let validPage = 1;
  let validPageSize = 50;

  if (page !== undefined) {
    const pRes = parseStrictDecimal(page, {
      maxDecimals: 0,
      min: 1,
      max: RESOURCE_LIMITS.MAX_PAGE_NUMBER,
      field: 'Page'
    });
    if (!pRes.ok) addFieldError(fieldErrors, 'page', pRes.issue);
    else validPage = pRes.value;
  }

  if (pageSize !== undefined) {
    const psRes = parseStrictDecimal(pageSize, {
      maxDecimals: 0,
      min: 1,
      max: RESOURCE_LIMITS.MAX_PAGE_SIZE,
      field: 'Page Size'
    });
    if (!psRes.ok) addFieldError(fieldErrors, 'pageSize', psRes.issue);
    else validPageSize = psRes.value;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return createValidationFailure(fieldErrors, ERROR_CODES.INVALID_PAGINATION);
  }

  return { success: true, data: { page: validPage, pageSize: validPageSize } };
}

export function validateSearchQuery(query) {
  const res = validateNormalizedString(query, {
    field: 'Search Query',
    required: true,
    maxLength: RESOURCE_LIMITS.MAX_SEARCH_LENGTH
  });
  if (!res.ok) {
    return createValidationFailure({ query: res.issue });
  }
  return { success: true, data: res.value };
}

export function validateReportFilter(filter) {
  const res = validateEnumValue(filter, ALLOWED_REPORT_FILTERS, {
    field: 'Filter',
    defaultValue: 'all'
  });
  if (!res.ok) return createValidationFailure({ filter: res.issue });
  return { success: true, data: res.value };
}

export function validateTrendsPeriod(period) {
  if (period === undefined) {
    return { success: true, data: '30' };
  }
  if (typeof period !== 'string' || !ALLOWED_TREND_PERIODS.includes(period)) {
    return createValidationFailure({
      period: createIssue(ERROR_CODES.INVALID_OPTION, { field: 'Period' })
    });
  }
  return { success: true, data: period };
}

export function validateDailyReportDate(date, options = {}) {
  const res = validateCalendarDate(date, {
    field: 'Report Date',
    required: true,
    allowFuture: options.allowFuture === true,
    now: options.now
  });
  if (!res.ok) return createValidationFailure({ date: res.issue });
  return { success: true, data: res.value };
}

export function validateExportCsvArgs(type, date, filter, options = {}) {
  const fieldErrors = {};
  const typeRes = validateEnumValue(type, ALLOWED_EXPORT_TYPES, {
    field: 'Export Type',
    required: true
  });
  if (!typeRes.ok) {
    addFieldError(fieldErrors, 'type', typeRes.issue);
    return createValidationFailure(fieldErrors);
  }

  const validType = typeRes.value;
  let validDate = null;
  let validFilter = 'all';

  if (validType === 'daily') {
    const dateRes = validateCalendarDate(date, {
      field: 'Report Date',
      required: true,
      allowFuture: options.allowFuture === true,
      now: options.now
    });
    if (!dateRes.ok) addFieldError(fieldErrors, 'date', dateRes.issue);
    else validDate = dateRes.value;

    if (filter !== undefined && filter !== null) {
      addFieldError(
        fieldErrors,
        'filter',
        createIssue(ERROR_CODES.INVALID_OPTION, { field: 'Filter' })
      );
    }
  } else if (validType === 'inventory') {
    if (filter !== undefined && filter !== null) {
      addFieldError(
        fieldErrors,
        'filter',
        createIssue(ERROR_CODES.INVALID_OPTION, { field: 'Filter' })
      );
    }
  } else {
    // supplier, lifetime, performance
    const filterRes = validateEnumValue(
      filter === null ? undefined : filter,
      ALLOWED_REPORT_FILTERS,
      {
        field: 'Filter',
        defaultValue: 'all'
      }
    );
    if (!filterRes.ok) addFieldError(fieldErrors, 'filter', filterRes.issue);
    else validFilter = filterRes.value;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return createValidationFailure(fieldErrors);
  }

  return {
    success: true,
    data: { type: validType, date: validDate, filter: validFilter }
  };
}

export function validateReceiptPrinterSettings(settings) {
  const structErr = assertSafePayloadStructure(settings);
  if (structErr) return createFailure(structErr.code, { params: structErr.params });
  if (!isPlainObject(settings)) return createFailure(ERROR_CODES.INVALID_PAYLOAD);

  const unk = rejectUnknownKeys(settings, ['deviceName', 'paperWidth', 'printableWidth']);
  if (!unk.ok) {
    return createFailure(unk.issue.code, { params: unk.issue.params });
  }

  const fieldErrors = {};
  const deviceRes = validatePrinterDeviceName(settings.deviceName ?? '', {
    field: 'Printer Name',
    maxLength: 255
  });
  if (!deviceRes.ok) addFieldError(fieldErrors, 'deviceName', deviceRes.issue);

  if (
    typeof settings.paperWidth !== 'number' ||
    !ALLOWED_PAPER_WIDTHS.includes(settings.paperWidth)
  ) {
    addFieldError(
      fieldErrors,
      'paperWidth',
      createIssue(ERROR_CODES.INVALID_OPTION, { field: 'Paper Width' })
    );
  } else {
    const printableRes = parseStrictDecimal(settings.printableWidth, {
      maxDecimals: 2,
      min: 40,
      max: settings.paperWidth - 6,
      field: 'Printable Width'
    });
    if (!printableRes.ok) addFieldError(fieldErrors, 'printableWidth', printableRes.issue);
  }

  if (Object.keys(fieldErrors).length > 0) {
    return createValidationFailure(fieldErrors);
  }

  return {
    success: true,
    data: {
      deviceName: deviceRes.value ?? '',
      paperWidth: settings.paperWidth,
      printableWidth: settings.printableWidth
    }
  };
}

// Common trivially weak PINs rejected on setup/change/recovery
const WEAK_PIN_BLOCKLIST = new Set([
  '000000',
  '111111',
  '123456',
  '654321',
  '123123',
  '112233',
  '121212',
  '012345',
  '543210',
  '786786',
  '12345678',
  '87654321',
  '00000000',
  '11111111'
]);

export function isWeakPin(asciiDigits) {
  if (WEAK_PIN_BLOCKLIST.has(asciiDigits)) return true;
  // All identical digits (e.g., 999999)
  if (/^(\d)\1+$/.test(asciiDigits)) return true;
  // Strictly ascending or descending consecutive sequence (step +1 or -1)
  let asc = true;
  let desc = true;
  for (let i = 1; i < asciiDigits.length; i += 1) {
    const prev = asciiDigits.charCodeAt(i - 1);
    const curr = asciiDigits.charCodeAt(i);
    if (curr !== prev + 1) asc = false;
    if (curr !== prev - 1) desc = false;
  }
  if (asc || desc) return true;
  // Repeating 2- or 3-digit cycle (e.g., 454545, 314314)
  if (/^(\d{2,3})\1+$/.test(asciiDigits)) return true;
  return false;
}

export function validatePinFormat(rawPin, options = {}) {
  const { checkStrength = false, field = 'PIN' } = options;
  if (typeof rawPin !== 'string') {
    return {
      ok: false,
      issue: createIssue(ERROR_CODES.PIN_FORMAT_INVALID, {
        field,
        min: RESOURCE_LIMITS.PIN_MIN_LENGTH,
        max: RESOURCE_LIMITS.PIN_MAX_LENGTH
      })
    };
  }
  const normalized = convertUnicodeDigits(rawPin.trim());
  if (
    !/^\d+$/.test(normalized) ||
    normalized.length < RESOURCE_LIMITS.PIN_MIN_LENGTH ||
    normalized.length > RESOURCE_LIMITS.PIN_MAX_LENGTH
  ) {
    return {
      ok: false,
      issue: createIssue(ERROR_CODES.PIN_FORMAT_INVALID, {
        field,
        min: RESOURCE_LIMITS.PIN_MIN_LENGTH,
        max: RESOURCE_LIMITS.PIN_MAX_LENGTH
      })
    };
  }
  if (checkStrength && isWeakPin(normalized)) {
    return { ok: false, issue: createIssue(ERROR_CODES.PIN_TOO_WEAK, { field }) };
  }
  return { ok: true, value: normalized };
}

export function validateRecoveryKeyFormat(rawKey, field = 'Recovery Key') {
  if (typeof rawKey !== 'string') {
    return { ok: false, issue: createIssue(ERROR_CODES.RECOVERY_KEY_INVALID_FORMAT, { field }) };
  }
  const compact = rawKey
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
  // 128-bit key encoded in Crockford Base32 (26 chars)
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(compact)) {
    return { ok: false, issue: createIssue(ERROR_CODES.RECOVERY_KEY_INVALID_FORMAT, { field }) };
  }
  return { ok: true, value: compact };
}

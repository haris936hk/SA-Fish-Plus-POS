// Centralized renderer error translation & field-error mapping helper (EN + UR).

import { ERROR_CODES, formatEnglishMessage } from '../../../shared/validation/index.mjs';

const AUTH_REQUIRED_CODES = new Set([
  ERROR_CODES.INVENTORY_LOCKED,
  ERROR_CODES.SESSION_EXPIRED,
  ERROR_CODES.PIN_NOT_CONFIGURED
]);

const FIELD_LABEL_KEYS = Object.freeze({
  'Fish Name': 'fieldNames.fishName',
  'Fish ID': 'fieldNames.fishId',
  'Supplier Name': 'fieldNames.supplierName',
  Supplier: 'fieldNames.supplier',
  'Supplier ID': 'fieldNames.supplierId',
  'Mobile Number': 'fieldNames.mobile',
  'Shop Name': 'fieldNames.shopName',
  Address: 'fieldNames.address',
  'Restock Amount': 'fieldNames.restockAmount',
  'Purchase Price': 'fieldNames.purchasePrice',
  'Selling Price': 'fieldNames.sellingPrice',
  Quantity: 'fieldNames.quantity',
  Discount: 'fieldNames.discount',
  PIN: 'fieldNames.pin',
  'Current PIN': 'fieldNames.currentPin',
  'New PIN': 'fieldNames.newPin',
  'Confirm PIN': 'fieldNames.confirmPin',
  'Recovery Key': 'fieldNames.recoveryKey',
  'Report Date': 'fieldNames.reportDate',
  Date: 'fieldNames.date',
  'Search Query': 'fieldNames.searchQuery',
  Filter: 'fieldNames.filter',
  Period: 'fieldNames.period',
  'Export Type': 'fieldNames.exportType',
  Page: 'fieldNames.page',
  'Page Size': 'fieldNames.pageSize',
  'Printer Name': 'fieldNames.printerName',
  'Paper Width': 'fieldNames.paperWidth',
  'Printable Width': 'fieldNames.printableWidth',
  'Account Number': 'fieldNames.accountNumber',
  'Shop Phone': 'fieldNames.shopPhone',
  'Shop Address': 'fieldNames.shopAddress'
});

export function isAuthRequiredError(result) {
  return Boolean(result && result.success === false && AUTH_REQUIRED_CODES.has(result.code));
}

function localizeParams(params, t) {
  if (!params || typeof params !== 'object') return {};
  const out = { ...params };
  if (typeof out.field === 'string' && FIELD_LABEL_KEYS[out.field] && typeof t === 'function') {
    out.field = t(FIELD_LABEL_KEYS[out.field], { defaultValue: out.field });
  }
  return out;
}

export function translateIssue(issue, t, fallbackKey = 'errors.unknownError') {
  if (!issue || typeof issue !== 'object') {
    return typeof t === 'function'
      ? t(fallbackKey, { defaultValue: 'An unexpected error occurred' })
      : 'An unexpected error occurred';
  }

  const code = typeof issue.code === 'string' ? issue.code : '';
  const localizedParams = localizeParams(issue.params, t);

  if (typeof t === 'function' && code) {
    // Receipt-specific short codes (e.g. 'invalidSettings', 'printFailed')
    if (!code.includes('.')) {
      const receiptKey = `receipt.errors.${code}`;
      const translatedReceipt = t(receiptKey, { ...localizedParams, defaultValue: '' });
      if (translatedReceipt && translatedReceipt !== receiptKey) {
        return translatedReceipt;
      }
    }

    // Standard structured codes ('VALIDATION.*', 'BUSINESS.*', 'AUTH.*', etc.)
    const structuredKey = `validationErrors.${code}`;
    const translated = t(structuredKey, {
      ...localizedParams,
      defaultValue: ''
    });
    if (translated && translated !== structuredKey) {
      return translated;
    }
  }

  if (typeof issue.error === 'string' && issue.error.trim().length > 0) {
    return issue.error;
  }

  if (code) {
    return formatEnglishMessage(code, issue.params);
  }

  return typeof t === 'function'
    ? t(fallbackKey, { defaultValue: 'An unexpected error occurred' })
    : 'An unexpected error occurred';
}

export function translateError(result, t, fallbackKey = 'errors.unknownError') {
  if (!result || typeof result !== 'object') {
    return typeof t === 'function'
      ? t(fallbackKey, { defaultValue: 'An unexpected error occurred' })
      : 'An unexpected error occurred';
  }
  return translateIssue(result, t, fallbackKey);
}

/**
 * Maps structured `fieldErrors` (including nested/indexed keys and multi-issue arrays)
 * to a flat Mantine `useForm`-compatible `{ [fieldPath]: localizedString }` object.
 */
export function translateFieldErrors(fieldErrors, t) {
  if (!fieldErrors || typeof fieldErrors !== 'object') return {};
  const mapped = {};
  for (const [fieldPath, entry] of Object.entries(fieldErrors)) {
    const issue = Array.isArray(entry) ? entry[0] : entry;
    if (issue) {
      mapped[fieldPath] = translateIssue(issue, t);
    }
  }
  return mapped;
}

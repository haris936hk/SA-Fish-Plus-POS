// Canonical error categories, machine-readable error codes, and English fallbacks.

export const ERROR_CATEGORIES = Object.freeze({
  VALIDATION: 'validation',
  BUSINESS: 'business',
  AUTH: 'auth',
  PERMISSION: 'permission',
  SECURITY: 'security',
  CONFIG: 'config',
  RECEIPT: 'receipt',
  OPERATIONAL: 'operational',
  INTERNAL: 'internal'
});

export const ERROR_CODES = Object.freeze({
  // Validation
  INVALID_PAYLOAD: 'VALIDATION.INVALID_PAYLOAD',
  REQUIRED: 'VALIDATION.REQUIRED',
  INVALID_TYPE: 'VALIDATION.INVALID_TYPE',
  INVALID_UNICODE: 'VALIDATION.INVALID_UNICODE',
  MIN_LENGTH: 'VALIDATION.MIN_LENGTH',
  MAX_LENGTH: 'VALIDATION.MAX_LENGTH',
  INVALID_NUMBER: 'VALIDATION.INVALID_NUMBER',
  NUMBER_TOO_SMALL: 'VALIDATION.NUMBER_TOO_SMALL',
  NUMBER_TOO_LARGE: 'VALIDATION.NUMBER_TOO_LARGE',
  INVALID_PRECISION: 'VALIDATION.INVALID_PRECISION',
  INTEGER_REQUIRED: 'VALIDATION.INTEGER_REQUIRED',
  INVALID_ID: 'VALIDATION.INVALID_ID',
  INVALID_DATE_FORMAT: 'VALIDATION.INVALID_DATE_FORMAT',
  INVALID_DATE_VALUE: 'VALIDATION.INVALID_DATE_VALUE',
  DATE_IN_FUTURE: 'VALIDATION.DATE_IN_FUTURE',
  DATE_RANGE_REVERSED: 'VALIDATION.DATE_RANGE_REVERSED',
  INVALID_PHONE: 'VALIDATION.INVALID_PHONE',
  INVALID_ACCOUNT_NUMBER: 'VALIDATION.INVALID_ACCOUNT_NUMBER',
  INVALID_OPTION: 'VALIDATION.INVALID_OPTION',
  UNKNOWN_PROPERTY: 'VALIDATION.UNKNOWN_PROPERTY',
  PROTOTYPE_POLLUTION: 'VALIDATION.PROTOTYPE_POLLUTION',
  PAYLOAD_TOO_DEEP: 'VALIDATION.PAYLOAD_TOO_DEEP',
  TOO_MANY_KEYS: 'VALIDATION.TOO_MANY_KEYS',
  EMPTY_ITEMS: 'VALIDATION.EMPTY_ITEMS',
  TOO_MANY_ITEMS: 'VALIDATION.TOO_MANY_ITEMS',
  DUPLICATE_ITEM: 'VALIDATION.DUPLICATE_ITEM',
  DISCOUNT_EXCEEDS_SUBTOTAL: 'VALIDATION.DISCOUNT_EXCEEDS_SUBTOTAL',
  TOTAL_EXCEEDS_LIMIT: 'VALIDATION.TOTAL_EXCEEDS_LIMIT',
  INVALID_PAGINATION: 'VALIDATION.INVALID_PAGINATION',
  INVALID_REQUEST_ID: 'VALIDATION.INVALID_REQUEST_ID',
  IDEMPOTENCY_CONFLICT: 'VALIDATION.IDEMPOTENCY_CONFLICT',
  PIN_FORMAT_INVALID: 'VALIDATION.PIN_FORMAT_INVALID',
  PIN_TOO_WEAK: 'VALIDATION.PIN_TOO_WEAK',
  PIN_MISMATCH: 'VALIDATION.PIN_MISMATCH',
  RECOVERY_KEY_INVALID_FORMAT: 'VALIDATION.RECOVERY_KEY_INVALID_FORMAT',

  // Business rules
  DUPLICATE_FISH_NAME: 'BUSINESS.DUPLICATE_FISH_NAME',
  FISH_NOT_FOUND: 'BUSINESS.FISH_NOT_FOUND',
  SUPPLIER_NOT_FOUND: 'BUSINESS.SUPPLIER_NOT_FOUND',
  FISH_HAS_SALES: 'BUSINESS.FISH_HAS_SALES',
  FISH_HAS_RESTOCKS: 'BUSINESS.FISH_HAS_RESTOCKS',
  SUPPLIER_HAS_RESTOCKS: 'BUSINESS.SUPPLIER_HAS_RESTOCKS',
  INSUFFICIENT_STOCK: 'BUSINESS.INSUFFICIENT_STOCK',
  NO_EXPORT_DATA: 'BUSINESS.NO_EXPORT_DATA',
  EXPORT_TOO_LARGE: 'BUSINESS.EXPORT_TOO_LARGE',
  EXPORT_CANCELLED: 'BUSINESS.EXPORT_CANCELLED',
  FILE_NOT_FOUND: 'BUSINESS.FILE_NOT_FOUND',

  // Auth & permission
  INVENTORY_LOCKED: 'AUTH.INVENTORY_LOCKED',
  PIN_NOT_CONFIGURED: 'AUTH.PIN_NOT_CONFIGURED',
  PIN_ALREADY_CONFIGURED: 'AUTH.PIN_ALREADY_CONFIGURED',
  INVALID_PIN: 'AUTH.INVALID_PIN',
  INVALID_RECOVERY_KEY: 'AUTH.INVALID_RECOVERY_KEY',
  PIN_RATE_LIMITED: 'AUTH.PIN_RATE_LIMITED',
  RECOVERY_RATE_LIMITED: 'AUTH.RECOVERY_RATE_LIMITED',
  CREDENTIAL_STORE_CORRUPTED: 'AUTH.CREDENTIAL_STORE_CORRUPTED',
  SESSION_EXPIRED: 'AUTH.SESSION_EXPIRED',

  // Security
  UNAUTHORIZED_SENDER: 'SECURITY.UNAUTHORIZED_SENDER',
  FILE_NOT_AUTHORIZED: 'SECURITY.FILE_NOT_AUTHORIZED',
  FILE_TAMPERED: 'SECURITY.FILE_TAMPERED',

  // Config
  CONFIG_INVALID: 'CONFIG.INVALID',
  CONFIG_READONLY_KEY: 'CONFIG.READONLY_KEY',
  CONFIG_INVARIANT_VIOLATION: 'CONFIG.INVARIANT_VIOLATION',
  CONFIG_SAVE_FAILED: 'CONFIG.SAVE_FAILED',

  // Operational & internal
  FILE_OPEN_FAILED: 'OPERATIONAL.FILE_OPEN_FAILED',
  EXPORT_FAILED: 'OPERATIONAL.EXPORT_FAILED',
  DATABASE_MAINTENANCE_REQUIRED: 'INTERNAL.DATABASE_MAINTENANCE_REQUIRED',
  DATABASE_ERROR: 'INTERNAL.DATABASE_ERROR',
  INTERNAL_ERROR: 'INTERNAL.ERROR'
});

export const DEFAULT_ENGLISH_MESSAGES = Object.freeze({
  [ERROR_CODES.INVALID_PAYLOAD]: 'Invalid request data.',
  [ERROR_CODES.REQUIRED]: '{{field}} is required.',
  [ERROR_CODES.INVALID_TYPE]: '{{field}} has an invalid type.',
  [ERROR_CODES.INVALID_UNICODE]: '{{field}} contains malformed Unicode characters.',
  [ERROR_CODES.MIN_LENGTH]: '{{field}} must be at least {{min}} characters.',
  [ERROR_CODES.MAX_LENGTH]: '{{field}} cannot exceed {{max}} characters.',
  [ERROR_CODES.INVALID_NUMBER]: '{{field}} must be a valid finite number.',
  [ERROR_CODES.NUMBER_TOO_SMALL]: '{{field}} cannot be less than {{min}}.',
  [ERROR_CODES.NUMBER_TOO_LARGE]: '{{field}} cannot exceed {{max}}.',
  [ERROR_CODES.INVALID_PRECISION]: '{{field}} allows at most {{decimals}} decimal places.',
  [ERROR_CODES.INTEGER_REQUIRED]: '{{field}} must be a whole number.',
  [ERROR_CODES.INVALID_ID]: '{{field}} must be a valid positive integer.',
  [ERROR_CODES.INVALID_DATE_FORMAT]: '{{field}} must be in YYYY-MM-DD format.',
  [ERROR_CODES.INVALID_DATE_VALUE]: '{{field}} is not a valid calendar date.',
  [ERROR_CODES.DATE_IN_FUTURE]: '{{field}} cannot be in the future.',
  [ERROR_CODES.DATE_RANGE_REVERSED]: 'Start date cannot be after end date.',
  [ERROR_CODES.INVALID_PHONE]: '{{field}} must be a valid phone number (8-15 digits).',
  [ERROR_CODES.INVALID_ACCOUNT_NUMBER]: '{{field}} must be a valid payment account identifier.',
  [ERROR_CODES.INVALID_OPTION]: '{{field}} is not an allowed value.',
  [ERROR_CODES.UNKNOWN_PROPERTY]: 'Unexpected property "{{property}}" is not allowed.',
  [ERROR_CODES.PROTOTYPE_POLLUTION]: 'Disallowed property name detected.',
  [ERROR_CODES.PAYLOAD_TOO_DEEP]: 'Request payload exceeds maximum nesting depth.',
  [ERROR_CODES.TOO_MANY_KEYS]: 'Request payload contains too many properties.',
  [ERROR_CODES.EMPTY_ITEMS]: 'Transaction must contain at least one item.',
  [ERROR_CODES.TOO_MANY_ITEMS]: 'Transaction cannot contain more than {{max}} items.',
  [ERROR_CODES.DUPLICATE_ITEM]: 'Duplicate product entry detected in transaction.',
  [ERROR_CODES.DISCOUNT_EXCEEDS_SUBTOTAL]: 'Discount cannot exceed the subtotal ({{max}}).',
  [ERROR_CODES.TOTAL_EXCEEDS_LIMIT]: 'Transaction total exceeds the maximum allowed limit.',
  [ERROR_CODES.INVALID_PAGINATION]:
    'Pagination parameters must be positive integers within limits.',
  [ERROR_CODES.INVALID_REQUEST_ID]: 'Request identifier format is invalid.',
  [ERROR_CODES.IDEMPOTENCY_CONFLICT]:
    'This request identifier was already used with different data.',
  [ERROR_CODES.PIN_FORMAT_INVALID]: 'PIN must be between {{min}} and {{max}} digits.',
  [ERROR_CODES.PIN_TOO_WEAK]: 'Choose a stronger PIN (avoid repeated or sequential digits).',
  [ERROR_CODES.PIN_MISMATCH]: 'PIN confirmation does not match.',
  [ERROR_CODES.RECOVERY_KEY_INVALID_FORMAT]: 'Recovery key format is invalid.',

  [ERROR_CODES.DUPLICATE_FISH_NAME]: 'A fish with this name already exists.',
  [ERROR_CODES.FISH_NOT_FOUND]: 'Fish record was not found.',
  [ERROR_CODES.SUPPLIER_NOT_FOUND]: 'Selected supplier was not found.',
  [ERROR_CODES.FISH_HAS_SALES]: 'Cannot delete fish with associated sales records.',
  [ERROR_CODES.FISH_HAS_RESTOCKS]: 'Cannot delete fish with associated restock history.',
  [ERROR_CODES.SUPPLIER_HAS_RESTOCKS]: 'Cannot delete supplier with associated restock records.',
  [ERROR_CODES.INSUFFICIENT_STOCK]: 'Insufficient stock for {{name}}. Available: {{available}}.',
  [ERROR_CODES.NO_EXPORT_DATA]: 'No data available to export for the selected criteria.',
  [ERROR_CODES.EXPORT_TOO_LARGE]: 'Export exceeds the maximum allowed row limit ({{max}}).',
  [ERROR_CODES.EXPORT_CANCELLED]: 'Export cancelled.',
  [ERROR_CODES.FILE_NOT_FOUND]: 'The requested file could not be found.',

  [ERROR_CODES.INVENTORY_LOCKED]: 'Inventory authentication is required to perform this action.',
  [ERROR_CODES.PIN_NOT_CONFIGURED]: 'Inventory PIN has not been configured yet.',
  [ERROR_CODES.PIN_ALREADY_CONFIGURED]: 'Inventory PIN is already configured.',
  [ERROR_CODES.INVALID_PIN]: 'Incorrect PIN. Please try again.',
  [ERROR_CODES.INVALID_RECOVERY_KEY]: 'Invalid recovery key.',
  [ERROR_CODES.PIN_RATE_LIMITED]: 'Too many failed PIN attempts. Try again in {{seconds}} seconds.',
  [ERROR_CODES.RECOVERY_RATE_LIMITED]:
    'Too many failed recovery attempts. Try again in {{seconds}} seconds.',
  [ERROR_CODES.CREDENTIAL_STORE_CORRUPTED]:
    'PIN credential storage is corrupted and requires administrator recovery.',
  [ERROR_CODES.SESSION_EXPIRED]: 'Inventory session expired. Please unlock again.',

  [ERROR_CODES.UNAUTHORIZED_SENDER]: 'Unauthorized application request.',
  [ERROR_CODES.FILE_NOT_AUTHORIZED]: 'Access to this file is not authorized.',
  [ERROR_CODES.FILE_TAMPERED]: 'The exported file was modified or replaced after creation.',

  [ERROR_CODES.CONFIG_INVALID]: 'Configuration settings are invalid.',
  [ERROR_CODES.CONFIG_READONLY_KEY]:
    'Configuration section "{{property}}" cannot be modified here.',
  [ERROR_CODES.CONFIG_INVARIANT_VIOLATION]: 'Configuration values violate safety constraints.',
  [ERROR_CODES.CONFIG_SAVE_FAILED]: 'Failed to save configuration settings.',

  [ERROR_CODES.FILE_OPEN_FAILED]: 'Could not open the exported file.',
  [ERROR_CODES.EXPORT_FAILED]: 'Failed to generate export file.',
  [ERROR_CODES.DATABASE_MAINTENANCE_REQUIRED]:
    'Database integrity check failed. Write operations are locked until resolved.',
  [ERROR_CODES.DATABASE_ERROR]: 'A database error occurred while processing the request.',
  [ERROR_CODES.INTERNAL_ERROR]: 'An unexpected internal error occurred.'
});

export function categoryFromCode(code) {
  if (typeof code !== 'string') return ERROR_CATEGORIES.INTERNAL;
  const prefix = code.split('.')[0];
  switch (prefix) {
    case 'VALIDATION':
      return ERROR_CATEGORIES.VALIDATION;
    case 'BUSINESS':
      return ERROR_CATEGORIES.BUSINESS;
    case 'AUTH':
      return ERROR_CATEGORIES.AUTH;
    case 'PERMISSION':
      return ERROR_CATEGORIES.PERMISSION;
    case 'SECURITY':
      return ERROR_CATEGORIES.SECURITY;
    case 'CONFIG':
      return ERROR_CATEGORIES.CONFIG;
    case 'RECEIPT':
      return ERROR_CATEGORIES.RECEIPT;
    case 'OPERATIONAL':
      return ERROR_CATEGORIES.OPERATIONAL;
    default:
      return ERROR_CATEGORIES.INTERNAL;
  }
}

export function formatEnglishMessage(code, params = {}) {
  const template =
    DEFAULT_ENGLISH_MESSAGES[code] || DEFAULT_ENGLISH_MESSAGES[ERROR_CODES.INTERNAL_ERROR];
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const val = params && Object.hasOwn(params, key) ? params[key] : undefined;
    return val === undefined || val === null ? '' : String(val);
  });
}

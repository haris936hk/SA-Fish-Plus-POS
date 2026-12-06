// Strict primitive validators, prototype-pollution guards, calendar date checks, and request IDs.

import { ERROR_CODES } from './error-codes.mjs';
import { createIssue } from './errors.mjs';
import { normalizeText, codePointLength, hasLoneSurrogate } from './normalize.mjs';
import { getBusinessDateString } from './timezone.mjs';

export const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const MAX_PAYLOAD_DEPTH = 6;
export const MAX_OBJECT_KEYS = 50;

export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively scans an object/array payload for prototype-polluting keys,
 * excessive nesting depth, or excessive key count.
 */
export function assertSafePayloadStructure(value, options = {}) {
  const { maxDepth = MAX_PAYLOAD_DEPTH, maxKeys = MAX_OBJECT_KEYS } = options;
  const seen = new Set();

  function walk(node, depth) {
    if (depth > maxDepth) {
      return createIssue(ERROR_CODES.PAYLOAD_TOO_DEEP);
    }
    if (node === null || typeof node !== 'object') {
      return null;
    }
    if (seen.has(node)) {
      return createIssue(ERROR_CODES.INVALID_PAYLOAD);
    }
    seen.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const err = walk(node[i], depth + 1);
        if (err) return err;
      }
      seen.delete(node);
      return null;
    }

    if (!isPlainObject(node)) {
      return createIssue(ERROR_CODES.INVALID_PAYLOAD);
    }

    const keys = Object.keys(node);
    if (keys.length > maxKeys) {
      return createIssue(ERROR_CODES.TOO_MANY_KEYS);
    }

    for (const key of keys) {
      if (PROTOTYPE_POLLUTION_KEYS.has(key)) {
        return createIssue(ERROR_CODES.PROTOTYPE_POLLUTION, { property: key });
      }
      const err = walk(node[key], depth + 1);
      if (err) return err;
    }
    seen.delete(node);
    return null;
  }

  return walk(value, 0);
}

export function rejectUnknownKeys(obj, allowedKeys) {
  const allowed = allowedKeys instanceof Set ? allowedKeys : new Set(allowedKeys);
  const unknown = [];
  for (const key of Object.keys(obj)) {
    if (PROTOTYPE_POLLUTION_KEYS.has(key)) {
      return { ok: false, issue: createIssue(ERROR_CODES.PROTOTYPE_POLLUTION, { property: key }) };
    }
    if (!allowed.has(key)) {
      unknown.push(key);
    }
  }
  if (unknown.length > 0) {
    return {
      ok: false,
      issue: createIssue(ERROR_CODES.UNKNOWN_PROPERTY, { property: unknown[0] }),
      unknown
    };
  }
  return { ok: true };
}

/**
 * Validates a strict positive safe integer ID.
 * Rejects floats, NaN, Infinity, booleans, null, arrays, objects, non-digit strings.
 */
export function validatePositiveId(value, options = {}) {
  const { field = 'ID', allowNumericString = false } = options;

  if (value === undefined || value === null || value === '') {
    return { ok: false, issue: createIssue(ERROR_CODES.REQUIRED, { field }) };
  }

  let num;
  if (typeof value === 'number') {
    num = value;
  } else if (allowNumericString && typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^[1-9][0-9]*$/.test(trimmed)) {
      return { ok: false, issue: createIssue(ERROR_CODES.INVALID_ID, { field }) };
    }
    num = Number(trimmed);
  } else {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_ID, { field }) };
  }

  if (!Number.isSafeInteger(num) || num <= 0) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_ID, { field }) };
  }

  return { ok: true, value: num };
}

/**
 * Validates a normalized string against required, minLength, and maxLength (in Unicode code points).
 */
export function validateNormalizedString(value, options = {}) {
  const {
    field = 'Field',
    required = true,
    minLength = 0,
    maxLength = 255,
    multiline = false,
    collapseSpaces = true
  } = options;

  if (value === undefined || value === null) {
    if (required) {
      return { ok: false, issue: createIssue(ERROR_CODES.REQUIRED, { field }) };
    }
    return { ok: true, value: null };
  }

  const normalized = normalizeText(value, { multiline, collapseSpaces, field });
  if (!normalized.ok) {
    return normalized;
  }

  const text = normalized.value;
  const len = codePointLength(text);

  if (len === 0) {
    if (required) {
      return { ok: false, issue: createIssue(ERROR_CODES.REQUIRED, { field }) };
    }
    return { ok: true, value: null };
  }

  if (minLength > 0 && len < minLength) {
    return { ok: false, issue: createIssue(ERROR_CODES.MIN_LENGTH, { field, min: minLength }) };
  }

  if (len > maxLength) {
    return { ok: false, issue: createIssue(ERROR_CODES.MAX_LENGTH, { field, max: maxLength }) };
  }

  return { ok: true, value: text };
}

/**
 * Validates an OS printer queue name without collapsing or trimming internal/edge spaces,
 * so exact `printer.name === deviceName` matching succeeds for driver names with multiple spaces.
 */
export function validatePrinterDeviceName(value, options = {}) {
  const { field = 'Printer Name', maxLength = 255 } = options;

  if (value === undefined || value === null || value === '') {
    return { ok: true, value: '' };
  }

  if (typeof value !== 'string') {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_TYPE, { field }) };
  }

  if (hasLoneSurrogate(value)) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_UNICODE, { field }) };
  }

  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F-\u009F\u061C\u202A-\u202E\u2066-\u2069]/.test(value)) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_PAYLOAD, { field }) };
  }

  if (value.trim() === '') {
    return { ok: true, value: '' };
  }

  if (codePointLength(value) > maxLength) {
    return { ok: false, issue: createIssue(ERROR_CODES.MAX_LENGTH, { field, max: maxLength }) };
  }

  return { ok: true, value };
}

/**
 * Strict calendar date validator (YYYY-MM-DD) verifying real Gregorian calendar dates
 * (including leap years) and optional no-future constraint relative to Asia/Karachi business date.
 */
export function validateCalendarDate(value, options = {}) {
  const { field = 'Date', required = true, allowFuture = false, now = new Date() } = options;

  if (value === undefined || value === null || value === '') {
    if (required) {
      return { ok: false, issue: createIssue(ERROR_CODES.REQUIRED, { field }) };
    }
    return { ok: true, value: null };
  }

  if (typeof value !== 'string') {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_DATE_FORMAT, { field }) };
  }

  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_DATE_FORMAT, { field }) };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_DATE_VALUE, { field }) };
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_DATE_VALUE, { field }) };
  }

  if (!allowFuture) {
    const businessToday = getBusinessDateString(now);
    if (trimmed > businessToday) {
      return { ok: false, issue: createIssue(ERROR_CODES.DATE_IN_FUTURE, { field }) };
    }
  }

  return { ok: true, value: trimmed };
}

export function validateDateRange(startDate, endDate, options = {}) {
  const startRes = validateCalendarDate(startDate, {
    ...options,
    field: options.startField || 'Start Date'
  });
  if (!startRes.ok) return { ok: false, field: 'startDate', issue: startRes.issue };

  const endRes = validateCalendarDate(endDate, {
    ...options,
    field: options.endField || 'End Date'
  });
  if (!endRes.ok) return { ok: false, field: 'endDate', issue: endRes.issue };

  if (startRes.value && endRes.value && startRes.value > endRes.value) {
    return { ok: false, field: 'dateRange', issue: createIssue(ERROR_CODES.DATE_RANGE_REVERSED) };
  }

  return { ok: true, value: { startDate: startRes.value, endDate: endRes.value } };
}

export function validateEnumValue(value, allowedValues, options = {}) {
  const { field = 'Option', defaultValue = undefined, required = true } = options;

  if (value === undefined) {
    if (defaultValue !== undefined) {
      return { ok: true, value: defaultValue };
    }
    if (required) {
      return { ok: false, issue: createIssue(ERROR_CODES.REQUIRED, { field }) };
    }
    return { ok: true, value: null };
  }

  if (typeof value !== 'string' || !allowedValues.includes(value)) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_OPTION, { field }) };
  }

  return { ok: true, value };
}

export function validateRequestId(value, options = {}) {
  const { required = false, field = 'Request ID' } = options;
  if (value === undefined || value === null || value === '') {
    if (required) {
      return { ok: false, issue: createIssue(ERROR_CODES.REQUIRED, { field }) };
    }
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_REQUEST_ID, { field }) };
  }
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(trimmed)) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_REQUEST_ID, { field }) };
  }
  return { ok: true, value: trimmed };
}

export function validateBoolean(value, options = {}) {
  const { field = 'Flag', defaultValue = undefined } = options;
  if (value === undefined && defaultValue !== undefined) {
    return { ok: true, value: defaultValue };
  }
  if (typeof value !== 'boolean') {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_TYPE, { field }) };
  }
  return { ok: true, value };
}

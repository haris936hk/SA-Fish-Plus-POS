// Serializable structured error envelope builders shared between main and renderer.

import { ERROR_CODES, categoryFromCode, formatEnglishMessage } from './error-codes.mjs';

function sanitizeParams(params) {
  if (!params || typeof params !== 'object') return undefined;
  const clean = {};
  let count = 0;
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      value === null
    ) {
      clean[key] = value;
      count += 1;
    }
  }
  return count > 0 ? clean : undefined;
}

export function createIssue(code, params = undefined, message = undefined) {
  const safeCode = typeof code === 'string' && code.length > 0 ? code : ERROR_CODES.INTERNAL_ERROR;
  const safeParams = sanitizeParams(params);
  const error =
    typeof message === 'string' && message.length > 0
      ? message
      : formatEnglishMessage(safeCode, safeParams);
  const issue = { code: safeCode, error };
  if (safeParams) {
    issue.params = safeParams;
  }
  return issue;
}

export function createFailure(code, options = {}) {
  const safeCode = typeof code === 'string' && code.length > 0 ? code : ERROR_CODES.INTERNAL_ERROR;
  const safeParams = sanitizeParams(options.params);
  const category = options.category || categoryFromCode(safeCode);
  const error =
    typeof options.error === 'string' && options.error.length > 0
      ? options.error
      : formatEnglishMessage(safeCode, safeParams);

  const response = {
    success: false,
    error,
    code: safeCode,
    category
  };

  if (safeParams) {
    response.params = safeParams;
  }
  if (options.fieldErrors && Object.keys(options.fieldErrors).length > 0) {
    response.fieldErrors = options.fieldErrors;
  }
  return response;
}

export function addFieldError(fieldErrors, path, issue) {
  if (!fieldErrors || !path || !issue) return;
  if (!Object.hasOwn(fieldErrors, path)) {
    fieldErrors[path] = issue;
    return;
  }
  const existing = fieldErrors[path];
  if (Array.isArray(existing)) {
    existing.push(issue);
  } else {
    fieldErrors[path] = [existing, issue];
  }
}

export function createValidationFailure(fieldErrors, fallbackCode = ERROR_CODES.INVALID_PAYLOAD) {
  const keys = fieldErrors ? Object.keys(fieldErrors) : [];
  if (keys.length === 0) {
    return createFailure(fallbackCode);
  }
  const firstEntry = fieldErrors[keys[0]];
  const firstIssue = Array.isArray(firstEntry) ? firstEntry[0] : firstEntry;
  return createFailure(firstIssue.code || fallbackCode, {
    params: firstIssue.params,
    error: firstIssue.error,
    fieldErrors
  });
}

export function isFailure(result) {
  return Boolean(result && result.success === false);
}

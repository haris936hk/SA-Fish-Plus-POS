// Ordered Unicode-aware normalization, phone normalization, SQL LIKE escaping, and CSV neutralization.

import { ERROR_CODES } from './error-codes.mjs';
import { createIssue } from './errors.mjs';

// Unsafe bidirectional override / isolate formatting characters (preserves ZWNJ \u200C and ZWJ \u200D)
const UNSAFE_BIDI_REGEX = /[\u061C\u202A-\u202E\u2066-\u2069]/g;

// Prohibited C0/C1 control characters excluding \n (0x0A)
// eslint-disable-next-line no-control-regex
const PROHIBITED_CONTROLS_MULTILINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
// eslint-disable-next-line no-control-regex
const PROHIBITED_CONTROLS_SINGLELINE = /[\u0000-\u001F\u007F-\u009F]/g;

// Horizontal Unicode whitespace (including tab)
const HORIZONTAL_WHITESPACE_REGEX = /[\p{Zs}\t]+/gu;
const EDGE_WHITESPACE_REGEX = /^\p{White_Space}+|\p{White_Space}+$/gu;

// Detect lone UTF-16 surrogates (malformed Unicode)
export function hasLoneSurrogate(str) {
  if (typeof str.isWellFormed === 'function') {
    return !str.isWellFormed();
  }
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= str.length) return true;
      const next = str.charCodeAt(i + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

export function codePointLength(str) {
  if (typeof str !== 'string') return 0;
  return Array.from(str).length;
}

export function convertUnicodeDigits(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

/**
 * Deterministic, idempotent ordered normalization pipeline:
 * 1. Reject non-strings and lone UTF-16 surrogates.
 * 2. Normalize CRLF and CR to LF.
 * 3. For single-line text, map tabs and newlines to spaces BEFORE stripping controls
 *    so words never accidentally concatenate.
 * 4. Strip prohibited C0/C1 control characters and unsafe bidi overrides
 *    (preserving Urdu/Arabic script, diacritics, ZWNJ \u200C, ZWJ \u200D, and \n when multiline).
 * 5. Apply Unicode NFC normalization.
 * 6. Trim Unicode whitespace and collapse horizontal spaces cleanly.
 */
export function normalizeText(value, options = {}) {
  const { multiline = false, collapseSpaces = true, field = 'Field' } = options;

  if (typeof value !== 'string') {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_TYPE, { field }) };
  }
  if (hasLoneSurrogate(value)) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_UNICODE, { field }) };
  }

  let text = value.replace(/\r\n?/g, '\n');

  if (!multiline) {
    text = text.replace(/[\t\n]/g, ' ');
    text = text.replace(PROHIBITED_CONTROLS_SINGLELINE, '');
  } else {
    text = text.replace(/\t/g, ' ');
    text = text.replace(PROHIBITED_CONTROLS_MULTILINE, '');
  }

  text = text.replace(UNSAFE_BIDI_REGEX, '');
  text = text.normalize('NFC');

  if (multiline) {
    const lines = text.split('\n').map((line) => {
      let cleaned = line.replace(EDGE_WHITESPACE_REGEX, '');
      if (collapseSpaces) {
        cleaned = cleaned.replace(HORIZONTAL_WHITESPACE_REGEX, ' ');
      }
      return cleaned;
    });
    // Trim leading/trailing blank lines while preserving internal paragraph breaks
    while (lines.length > 0 && lines[0] === '') lines.shift();
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    text = lines.join('\n');
  } else {
    text = text.replace(EDGE_WHITESPACE_REGEX, '');
    if (collapseSpaces) {
      text = text.replace(HORIZONTAL_WHITESPACE_REGEX, ' ');
    }
  }

  return { ok: true, value: text };
}

export function normalizeCanonicalNameKey(name) {
  const normalized = normalizeText(name, { multiline: false, collapseSpaces: true });
  if (!normalized.ok) return '';
  return normalized.value.toLocaleLowerCase('en-US');
}

function hasBalancedParentheses(str) {
  let depth = 0;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === '(') {
      if (depth > 0) return false;
      depth += 1;
    } else if (ch === ')') {
      if (depth === 0) return false;
      depth -= 1;
    }
  }
  return depth === 0;
}

/**
 * Validates and normalizes phone numbers:
 * - Up to 25 code points formatted input
 * - Converts Urdu/Arabic-Indic digits to ASCII
 * - Permits digits, optional single leading '+', spaces, hyphens, and balanced parentheses
 * - Requires 8-15 digits after stripping formatting
 * - Preserves leading zeros and '+' prefix; never infers country codes
 */
export function normalizePhone(value, options = {}) {
  const { required = false, field = 'Mobile Number', maxFormattedLength = 25 } = options;

  if (value === undefined || value === null) {
    if (required) {
      return { ok: false, issue: createIssue(ERROR_CODES.REQUIRED, { field }) };
    }
    return { ok: true, value: null };
  }

  const textResult = normalizeText(value, { multiline: false, collapseSpaces: true, field });
  if (!textResult.ok) return textResult;

  const trimmed = textResult.value;
  if (trimmed === '') {
    if (required) {
      return { ok: false, issue: createIssue(ERROR_CODES.REQUIRED, { field }) };
    }
    return { ok: true, value: null };
  }

  if (codePointLength(trimmed) > maxFormattedLength) {
    return {
      ok: false,
      issue: createIssue(ERROR_CODES.INVALID_PHONE, { field })
    };
  }

  const asciiDigits = convertUnicodeDigits(trimmed);

  // Only digits, optional leading '+', spaces, hyphens, and parentheses allowed
  if (!/^\+?[0-9\s()-]+$/.test(asciiDigits)) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_PHONE, { field }) };
  }

  // Reject misplaced '+' or empty parentheses or unbalanced parentheses
  if ((asciiDigits.match(/\+/g) || []).length > 1) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_PHONE, { field }) };
  }
  if (asciiDigits.includes('+') && !asciiDigits.startsWith('+')) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_PHONE, { field }) };
  }
  if (!hasBalancedParentheses(asciiDigits) || /\(\s*\)/.test(asciiDigits)) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_PHONE, { field }) };
  }

  const hasPlus = asciiDigits.startsWith('+');
  const digitsOnly = asciiDigits.replace(/[^0-9]/g, '');
  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_PHONE, { field }) };
  }

  return { ok: true, value: hasPlus ? `+${digitsOnly}` : digitsOnly };
}

export function escapeSqlLike(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

// Formula triggers including ASCII and full-width spreadsheet equivalents
const CSV_FORMULA_TRIGGER_CHARS = new Set([
  '=',
  '+',
  '-',
  '@',
  '\uFF1D',
  '\uFF0B',
  '\uFF0D',
  '\uFF20'
]);
const CSV_DANGEROUS_LEADING_CONTROLS = /^[\t\r\n]/;
// Strip leading whitespace and control characters to detect obscured formulas
// eslint-disable-next-line no-control-regex
const CSV_LEADING_WS_AND_CTRL = /^[\p{White_Space}\u0000-\u001F\u007F-\u009F]+/u;

export function isCsvFormulaRisk(text) {
  if (typeof text !== 'string' || text.length === 0) return false;
  if (CSV_DANGEROUS_LEADING_CONTROLS.test(text)) return true;
  const firstVisible = text.replace(CSV_LEADING_WS_AND_CTRL, '');
  if (firstVisible.length === 0) return false;
  return CSV_FORMULA_TRIGGER_CHARS.has(firstVisible[0]);
}

export function formatCsvCell(value, options = {}) {
  const { numeric = false } = options;

  if (value === null || value === undefined) {
    return numeric ? '' : '""';
  }

  if (numeric && typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  let str = String(value);
  // Neutralize formula injection (including obscured formulas and leading tab/CR/LF)
  if (isCsvFormulaRisk(str)) {
    str = `'${str}`;
  }
  return `"${str.replaceAll('"', '""')}"`;
}

export function buildSafeCsv(rows, options = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return '';
  }
  const numericColumns = new Set(options.numericColumns || []);
  const headers = Object.keys(rows[0]);
  const lines = [headers.map((header) => formatCsvCell(header, { numeric: false })).join(',')];

  for (const row of rows) {
    const line = headers
      .map((header) => {
        const val = row[header];
        const isNumeric =
          numericColumns.has(header) && typeof val === 'number' && Number.isFinite(val);
        return formatCsvCell(val, { numeric: isNumeric });
      })
      .join(',');
    lines.push(line);
  }

  return lines.join('\n') + '\n';
}

export function sanitizeLogString(value, maxLength = 500) {
  if (typeof value !== 'string') return String(value ?? '');
  const cleaned = value
    .replace(/\r\n?/g, ' ')
    .replace(/\n/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '');
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength)}...` : cleaned;
}

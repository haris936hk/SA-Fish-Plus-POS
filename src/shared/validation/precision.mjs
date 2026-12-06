// Authoritative fixed-point monetary (paisa) and quantity precision arithmetic.

import { ERROR_CODES } from './error-codes.mjs';
import { createIssue } from './errors.mjs';

export const MONEY_DECIMALS = 2;
export const MONEY_SCALE = 100; // 1 PKR = 100 paisa

export const MAX_TRANSACTION_TOTAL_PAISA = 10_000_000_000; // 100,000,000.00 PKR (well below MAX_SAFE_INTEGER)
export const MAX_TRANSACTION_TOTAL_PKR = MAX_TRANSACTION_TOTAL_PAISA / MONEY_SCALE;

export const UNIT_QUANTITY_SPECS = Object.freeze({
  kg: Object.freeze({ decimals: 3, scale: 1000, discrete: false }),
  gram: Object.freeze({ decimals: 0, scale: 1, discrete: true }),
  piece: Object.freeze({ decimals: 0, scale: 1, discrete: true }),
  dozen: Object.freeze({ decimals: 0, scale: 1, discrete: true })
});

export function getUnitQuantitySpec(unitType = 'kg') {
  return UNIT_QUANTITY_SPECS[unitType] || UNIT_QUANTITY_SPECS.kg;
}

/**
 * Parses a strict finite decimal number without allowing trailing garbage,
 * scientific coercion surprises, or excessive fractional digits.
 */
export function parseStrictDecimal(value, options = {}) {
  const {
    maxDecimals = 2,
    min = -Infinity,
    max = Infinity,
    allowString = false,
    field = 'Value'
  } = options;

  let rawStr;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { ok: false, issue: createIssue(ERROR_CODES.INVALID_NUMBER, { field }) };
    }
    rawStr = String(value);
    // Normalize scientific notation for small/large finite numbers when safe
    if (/[eE]/.test(rawStr)) {
      const expMatch = /[eE]([+-]?\d+)$/.exec(rawStr);
      const exponent = expMatch ? Number(expMatch[1]) : 0;
      if (value !== 0 && exponent < 0 && -exponent > maxDecimals) {
        return {
          ok: false,
          issue:
            maxDecimals === 0
              ? createIssue(ERROR_CODES.INTEGER_REQUIRED, { field })
              : createIssue(ERROR_CODES.INVALID_PRECISION, { field, decimals: maxDecimals })
        };
      }
      rawStr = value.toFixed(Math.min(12, maxDecimals + 4)).replace(/\.?0+$/, '');
      if (rawStr === '-0') rawStr = '0';
      if (value !== 0 && rawStr === '0') {
        return {
          ok: false,
          issue:
            maxDecimals === 0
              ? createIssue(ERROR_CODES.INTEGER_REQUIRED, { field })
              : createIssue(ERROR_CODES.INVALID_PRECISION, { field, decimals: maxDecimals })
        };
      }
    }
  } else if (allowString && typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
      return { ok: false, issue: createIssue(ERROR_CODES.INVALID_NUMBER, { field }) };
    }
    rawStr = trimmed;
  } else {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_NUMBER, { field }) };
  }

  const num = Number(rawStr);
  if (!Number.isFinite(num)) {
    return { ok: false, issue: createIssue(ERROR_CODES.INVALID_NUMBER, { field }) };
  }

  const dotIdx = rawStr.indexOf('.');
  let fracStr = '';
  if (dotIdx !== -1) {
    fracStr = rawStr.slice(dotIdx + 1).replace(/0+$/, '');
  }

  if (maxDecimals === 0 && fracStr.length > 0) {
    return { ok: false, issue: createIssue(ERROR_CODES.INTEGER_REQUIRED, { field }) };
  }
  if (fracStr.length > maxDecimals) {
    return {
      ok: false,
      issue: createIssue(ERROR_CODES.INVALID_PRECISION, { field, decimals: maxDecimals })
    };
  }

  if (num < min) {
    return { ok: false, issue: createIssue(ERROR_CODES.NUMBER_TOO_SMALL, { field, min }) };
  }
  if (num > max) {
    return { ok: false, issue: createIssue(ERROR_CODES.NUMBER_TOO_LARGE, { field, max }) };
  }

  const scale = 10 ** maxDecimals;
  const negative = rawStr.startsWith('-');
  const unsigned = negative ? rawStr.slice(1) : rawStr;
  const [intPartRaw, decPartRaw = ''] = unsigned.split('.');
  const intPart = intPartRaw === '' ? '0' : intPartRaw;
  const paddedDec = decPartRaw.replace(/0+$/, '').padEnd(maxDecimals, '0');
  const scaledAbs = Number(intPart) * scale + (maxDecimals > 0 ? Number(paddedDec) : 0);
  if (!Number.isSafeInteger(scaledAbs)) {
    return { ok: false, issue: createIssue(ERROR_CODES.NUMBER_TOO_LARGE, { field, max }) };
  }
  const scaled = negative && scaledAbs !== 0 ? -scaledAbs : scaledAbs;

  return { ok: true, value: scaled / scale, scaled, scale };
}

export function toPaisa(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return 0;
  return (
    Math.sign(num) * Math.round((Math.abs(num) + Math.abs(num) * Number.EPSILON) * MONEY_SCALE)
  );
}

export function fromPaisa(paisa) {
  return paisa / MONEY_SCALE;
}

export function toQuantityUnits(quantity, unitType = 'kg') {
  const spec = getUnitQuantitySpec(unitType);
  const num = Number(quantity);
  if (!Number.isFinite(num)) return 0;
  return Math.sign(num) * Math.round((Math.abs(num) + Math.abs(num) * Number.EPSILON) * spec.scale);
}

export function fromQuantityUnits(units, unitType = 'kg') {
  const spec = getUnitQuantitySpec(unitType);
  return units / spec.scale;
}

/**
 * Deterministic half-away-from-zero integer division using BigInt to prevent intermediate overflow.
 */
export function roundDivHalfAwayFromZero(numerator, denominator) {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new RangeError('Invalid operands for fixed-point division');
  }
  const bigNum = BigInt(numerator);
  const bigDen = BigInt(denominator);
  const negative = bigNum < 0n;
  const absNum = negative ? -bigNum : bigNum;
  const quotient = (absNum * 2n + bigDen) / (bigDen * 2n);
  const signed = negative ? -quotient : quotient;
  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Fixed-point calculation overflow');
  }
  return Number(signed);
}

export function multiplyUnitsByPaisa(qtyUnits, unitPricePaisa, unitType = 'kg') {
  const spec = getUnitQuantitySpec(unitType);
  const product = BigInt(qtyUnits) * BigInt(unitPricePaisa);
  const denom = BigInt(spec.scale);
  const negative = product < 0n;
  const absProd = negative ? -product : product;
  const rounded = (absProd * 2n + denom) / (denom * 2n);
  const signed = negative ? -rounded : rounded;
  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Monetary calculation overflow');
  }
  return Number(signed);
}

export function calculateWeightedAverageCostPaisa(
  existingQtyUnits,
  existingPricePaisa,
  addedQtyUnits,
  addedPricePaisa
) {
  const totalQty = BigInt(existingQtyUnits) + BigInt(addedQtyUnits);
  if (totalQty <= 0n) return 0;
  const numerator =
    BigInt(existingQtyUnits) * BigInt(existingPricePaisa) +
    BigInt(addedQtyUnits) * BigInt(addedPricePaisa);
  const rounded = (numerator * 2n + totalQty) / (totalQty * 2n);
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('Weighted average cost overflow');
  }
  return Number(rounded);
}

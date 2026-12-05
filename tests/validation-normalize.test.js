const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeText,
  codePointLength,
  convertUnicodeDigits,
  normalizeCanonicalNameKey,
  ERROR_CODES
} = require('../src/shared/validation/index.mjs');

describe('Unicode normalization & text sanitization', () => {
  it('applies NFC normalization and preserves English, Urdu, diacritics, ZWNJ, and ZWJ', () => {
    // NFD decomposed Latin + Urdu with ZWNJ (\u200C) and diacritic
    const input = '  Cafe\u0301   میٹھا\u200Cمچھلی  روہو\u064E  ';
    const res = normalizeText(input, { multiline: false, collapseSpaces: true });
    assert.equal(res.ok, true);
    assert.equal(res.value, 'Caf\u00E9 میٹھا\u200Cمچھلی روہو\u064E');
    assert.equal(res.value.includes('\u200C'), true);

    // Deterministic & idempotent
    const res2 = normalizeText(res.value, { multiline: false, collapseSpaces: true });
    assert.deepEqual(res2, res);
  });

  it('converts tabs and newlines to spaces BEFORE stripping controls in single-line fields (no word concatenation)', () => {
    const res = normalizeText('Rohu\tFish\r\nSpecial\u0000\u0007', {
      multiline: false,
      collapseSpaces: true
    });
    assert.equal(res.ok, true);
    assert.equal(res.value, 'Rohu Fish Special');
  });

  it('normalizes CRLF/CR and preserves meaningful line breaks in multiline fields', () => {
    const res = normalizeText('\r\n  Shop 12\tGunj   Mandi\r\nRawalpindi\rPakistan\u0000  \n\n', {
      multiline: true,
      collapseSpaces: true
    });
    assert.equal(res.ok, true);
    assert.equal(res.value, 'Shop 12 Gunj Mandi\nRawalpindi\nPakistan');
  });

  it('strips unsafe bidi override controls while keeping ZWNJ and ZWJ', () => {
    const input = 'Rohu\u202Ehsif\u202C \u2066Urdu\u2069 \u200C\u200D';
    const res = normalizeText(input, { multiline: false, collapseSpaces: true });
    assert.equal(res.ok, true);
    assert.equal(res.value, 'Rohuhsif Urdu \u200C\u200D');
  });

  it('rejects lone UTF-16 surrogates (malformed Unicode)', () => {
    const res = normalizeText('Bad\uD800Text', { field: 'Fish Name' });
    assert.equal(res.ok, false);
    assert.equal(res.issue.code, ERROR_CODES.INVALID_UNICODE);
  });

  it('rejects non-string values cleanly without throwing', () => {
    for (const bad of [null, undefined, 123, {}, []]) {
      const res = normalizeText(bad, { field: 'Name' });
      assert.equal(res.ok, false);
      assert.equal(res.issue.code, ERROR_CODES.INVALID_TYPE);
    }
  });

  it('counts Unicode code points accurately for astral characters', () => {
    assert.equal(codePointLength('🐟🐟🐟'), 3);
    assert.equal(codePointLength('روہو'), 4);
  });

  it('converts Urdu and Arabic-Indic numerals to ASCII digits', () => {
    assert.equal(convertUnicodeDigits('۰۳۰۰-۵۱۲۳۴۵۶'), '0300-5123456');
    assert.equal(convertUnicodeDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  });

  it('produces consistent canonical keys for duplicate name detection', () => {
    assert.equal(
      normalizeCanonicalNameKey('  ROHU   (روہو)  '),
      normalizeCanonicalNameKey('rohu (روہو)')
    );
  });
});

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhone, ERROR_CODES } = require('../src/shared/validation/index.mjs');

describe('Phone number validation and canonical normalization', () => {
  it('accepts formatted local and international numbers and preserves leading zeros / plus', () => {
    const cases = [
      ['0300-5123456', '03005123456'],
      ['+92 (300) 850-1724', '+923008501724'],
      ['051 553 4607', '0515534607'],
      ['+1-800-555-0199', '+18005550199'],
      ['۰۳۰۰-۵۱۲۳۴۵۶', '03005123456'],
      ['+۹۲ (۳۰۰) ۸۵۰-۱۷۲۴', '+923008501724'],
      ['٠٣٠٠٥١٢٣٤٥٦', '03005123456']
    ];
    for (const [input, expected] of cases) {
      const res = normalizePhone(input);
      assert.equal(res.ok, true, `expected ${input} to pass`);
      assert.equal(res.value, expected);
      // Idempotency
      const res2 = normalizePhone(res.value);
      assert.deepEqual(res2, res);
    }
  });

  it('treats empty/null as null when optional and rejects when required', () => {
    assert.deepEqual(normalizePhone('', { required: false }), { ok: true, value: null });
    assert.deepEqual(normalizePhone('   ', { required: false }), { ok: true, value: null });
    assert.deepEqual(normalizePhone(null, { required: false }), { ok: true, value: null });

    const req = normalizePhone('', { required: true });
    assert.equal(req.ok, false);
    assert.equal(req.issue.code, ERROR_CODES.REQUIRED);
  });

  it('rejects invalid digit counts, letters, misplaced plus, unbalanced parens, and >25 formatted chars', () => {
    const invalidCases = [
      '1234567', // 7 digits (< 8)
      '1234567890123456', // 16 digits (> 15)
      '0300-512ABCD', // alphabetic
      '0300+5123456', // misplaced +
      '++923008501724', // double +
      '+92 (300 8501724', // unbalanced (
      '+92 300) 8501724', // unbalanced )
      '+92 () 3008501724', // empty ()
      '+92 ((300)) 8501724', // nested parens
      '0 3 0 0 - 5 1 2 - 3 4 5 6 - 0 0' // > 25 chars
    ];
    for (const bad of invalidCases) {
      const res = normalizePhone(bad);
      assert.equal(res.ok, false, `expected ${bad} to fail`);
      assert.equal(res.issue.code, ERROR_CODES.INVALID_PHONE);
    }
  });
});

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  ERROR_CODES,
  createFailure,
  createIssue,
  createValidationFailure,
  addFieldError
} = require('../src/shared/validation/index.mjs');

const en = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../src/renderer/src/locales/en.json'), 'utf8')
);
const ur = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../src/renderer/src/locales/ur.json'), 'utf8')
);

function flattenKeys(obj, prefix = '') {
  const result = {};
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(result, flattenKeys(v, full));
    } else {
      result[full] = v;
    }
  }
  return result;
}

function extractPlaceholders(str) {
  if (typeof str !== 'string') return [];
  const matches = str.match(/\{\{(\w+)\}\}/g) || [];
  return [...new Set(matches)].sort();
}

describe('Structured error contract & EN/UR i18n parity', () => {
  it('maintains 100% key and interpolation placeholder parity across en.json and ur.json', () => {
    const enFlat = flattenKeys(en);
    const urFlat = flattenKeys(ur);

    const enKeys = Object.keys(enFlat).sort();
    const urKeys = Object.keys(urFlat).sort();

    const missingInUr = enKeys.filter((k) => !Object.hasOwn(urFlat, k));
    const missingInEn = urKeys.filter((k) => !Object.hasOwn(enFlat, k));

    assert.deepEqual(missingInUr, [], `Missing keys in ur.json: ${missingInUr.join(', ')}`);
    assert.deepEqual(missingInEn, [], `Missing keys in en.json: ${missingInEn.join(', ')}`);

    for (const key of enKeys) {
      const enPh = extractPlaceholders(enFlat[key]);
      const urPh = extractPlaceholders(urFlat[key]);
      assert.deepEqual(
        urPh,
        enPh,
        `Placeholder mismatch for key "${key}": EN=${JSON.stringify(enPh)} UR=${JSON.stringify(urPh)}`
      );
      // Plain-text translations must never embed raw HTML tags
      assert.equal(
        /<[a-z][\s\S]*>/i.test(String(enFlat[key])),
        false,
        `Raw HTML found in en.json key "${key}"`
      );
      assert.equal(
        /<[a-z][\s\S]*>/i.test(String(urFlat[key])),
        false,
        `Raw HTML found in ur.json key "${key}"`
      );
    }
  });

  it('provides EN and UR translations for every single canonical ERROR_CODES entry', () => {
    const enFlat = flattenKeys(en);
    const urFlat = flattenKeys(ur);

    for (const [name, code] of Object.entries(ERROR_CODES)) {
      const i18nKey = `validationErrors.${code}`;
      assert.ok(
        typeof enFlat[i18nKey] === 'string' && enFlat[i18nKey].length > 0,
        `Missing EN translation for ${name} (${i18nKey})`
      );
      assert.ok(
        typeof urFlat[i18nKey] === 'string' && urFlat[i18nKey].length > 0,
        `Missing UR translation for ${name} (${i18nKey})`
      );
    }
  });

  it('defines every static renderer t() key in both en.json and ur.json', () => {
    const enFlat = flattenKeys(en);
    const urFlat = flattenKeys(ur);
    const rendererDir = path.join(__dirname, '../src/renderer/src');

    const collectJsFiles = (dir) => {
      const files = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...collectJsFiles(full));
        else if (/\.(js|jsx)$/.test(entry.name)) files.push(full);
      }
      return files;
    };

    const missing = [];
    for (const file of collectJsFiles(rendererDir)) {
      const source = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(/\bt\(\s*['"]([a-zA-Z0-9_.]+)['"]/g)) {
        const key = match[1];
        if (!Object.hasOwn(enFlat, key) || !Object.hasOwn(urFlat, key)) {
          missing.push(`${path.relative(rendererDir, file)}: ${key}`);
        }
      }
    }

    assert.deepEqual(missing, [], `Missing renderer translation keys:\n${missing.join('\n')}`);
  });

  it('builds serializable error envelopes with nested indexed fieldErrors and multi-issue support', () => {
    const fieldErrors = {};
    addFieldError(
      fieldErrors,
      'items[0].quantity',
      createIssue(ERROR_CODES.NUMBER_TOO_SMALL, { field: 'Quantity', min: 0.01 })
    );
    addFieldError(
      fieldErrors,
      'items[0].quantity',
      createIssue(ERROR_CODES.INVALID_PRECISION, { field: 'Quantity', decimals: 3 })
    );
    addFieldError(
      fieldErrors,
      'discount',
      createIssue(ERROR_CODES.DISCOUNT_EXCEEDS_SUBTOTAL, { max: 500 })
    );

    const failure = createValidationFailure(fieldErrors);
    const roundTripped = JSON.parse(JSON.stringify(failure));
    assert.equal(roundTripped.success, false);
    assert.equal(roundTripped.category, 'validation');
    assert.equal(typeof roundTripped.error, 'string');
    assert.equal(Array.isArray(roundTripped.fieldErrors['items[0].quantity']), true);
    assert.equal(roundTripped.fieldErrors['items[0].quantity'].length, 2);
    assert.equal(roundTripped.fieldErrors.discount.code, ERROR_CODES.DISCOUNT_EXCEEDS_SUBTOTAL);

    const generic = createFailure(ERROR_CODES.INTERNAL_ERROR);
    assert.equal(generic.category, 'internal');
    assert.equal(generic.error.includes('SQLITE'), false);
  });

  it('translates errors cleanly in renderer helper for both EN and UR with safe fallbacks', async () => {
    const { translateError, translateFieldErrors, isAuthRequiredError } =
      await import('../src/renderer/src/utils/errorMessages.js');

    const makeT = (dict) => {
      const flat = flattenKeys(dict);
      return (key, opts = {}) => {
        const raw = flat[key];
        if (!raw) return opts.defaultValue ?? key;
        return raw.replace(/\{\{(\w+)\}\}/g, (_, k) =>
          opts[k] === undefined ? '' : String(opts[k])
        );
      };
    };

    const tEn = makeT(en);
    const tUr = makeT(ur);

    const fail = createFailure(ERROR_CODES.DISCOUNT_EXCEEDS_SUBTOTAL, {
      params: { max: 1500 },
      fieldErrors: {
        discount: createIssue(ERROR_CODES.DISCOUNT_EXCEEDS_SUBTOTAL, { max: 1500 })
      }
    });

    assert.equal(translateError(fail, tEn), 'Discount cannot exceed the subtotal (1500).');
    assert.equal(translateError(fail, tUr), 'رعایت ذیلی کل (1500) سے زیادہ نہیں ہو سکتی۔');

    const mappedUr = translateFieldErrors(fail.fieldErrors, tUr);
    assert.equal(mappedUr.discount, 'رعایت ذیلی کل (1500) سے زیادہ نہیں ہو سکتی۔');

    // Unknown code safely falls back to English error string or generic unknownError
    assert.equal(
      translateError({ success: false, code: 'UNKNOWN.CODE', error: 'Fallback text' }, tUr),
      'Fallback text'
    );
    assert.equal(translateError(null, tUr), ur.errors.unknownError);

    assert.equal(isAuthRequiredError(createFailure(ERROR_CODES.INVENTORY_LOCKED)), true);
    assert.equal(isAuthRequiredError(createFailure(ERROR_CODES.SESSION_EXPIRED)), true);
    assert.equal(isAuthRequiredError(createFailure(ERROR_CODES.INVALID_PAYLOAD)), false);
  });
});

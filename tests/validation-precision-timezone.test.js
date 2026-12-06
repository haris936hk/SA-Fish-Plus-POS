const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { formatReceiptDate } = require('../src/main/dateFormatter');
const {
  parseStrictDecimal,
  multiplyUnitsByPaisa,
  calculateWeightedAverageCostPaisa,
  roundDivHalfAwayFromZero,
  getBusinessDateString,
  getBusinessDayUtcRange,
  getRollingPeriodUtcRange,
  getPreviousRollingPeriodUtcRange,
  validateCalendarDate,
  validateDateRange,
  ERROR_CODES
} = require('../src/shared/validation/index.mjs');

describe('Fixed-point financial & quantity precision', () => {
  it('enforces strict decimal precision without silent rounding', () => {
    assert.equal(parseStrictDecimal(125.5, { maxDecimals: 2, min: 0.01, max: 1000 }).scaled, 12550);
    assert.equal(parseStrictDecimal(1.375, { maxDecimals: 3, min: 0.001, max: 100 }).scaled, 1375);

    const tooPreciseMoney = parseStrictDecimal(12.345, { maxDecimals: 2, min: 0, max: 1000 });
    assert.equal(tooPreciseMoney.ok, false);
    assert.equal(tooPreciseMoney.issue.code, ERROR_CODES.INVALID_PRECISION);

    const fractionalDiscrete = parseStrictDecimal(1.5, { maxDecimals: 0, min: 1, max: 100 });
    assert.equal(fractionalDiscrete.ok, false);
    assert.equal(fractionalDiscrete.issue.code, ERROR_CODES.INTEGER_REQUIRED);

    // Tiny scientific-notation decimals must be rejected instead of silently rounding to 0
    for (const tiny of [1e-7, 4e-7, -1e-7, 1e-20]) {
      const tinyMoney = parseStrictDecimal(tiny, { maxDecimals: 2, min: 0, max: 1000 });
      assert.equal(tinyMoney.ok, false);
      assert.equal(tinyMoney.issue.code, ERROR_CODES.INVALID_PRECISION);

      const tinyInt = parseStrictDecimal(tiny, { maxDecimals: 0, min: 0, max: 1000 });
      assert.equal(tinyInt.ok, false);
      assert.equal(tinyInt.issue.code, ERROR_CODES.INTEGER_REQUIRED);
    }
  });

  it('rejects NaN, Infinity, non-numeric strings, booleans, and trailing garbage', () => {
    for (const bad of [NaN, Infinity, -Infinity, '12abc', true, {}, [], null, undefined]) {
      const res = parseStrictDecimal(bad, { maxDecimals: 2, min: 0, max: 1000, allowString: true });
      assert.equal(res.ok, false);
      assert.equal(res.issue.code, ERROR_CODES.INVALID_NUMBER);
    }
  });

  it('performs deterministic half-away-from-zero fixed-point calculations without float drift', () => {
    // 0.1 + 0.2 style classic float case: 1.335 kg * 550.00 PKR = 734.25 PKR = 73425 paisa
    assert.equal(multiplyUnitsByPaisa(1335, 55000, 'kg'), 73425);
    // Halfway rounding: 0.005 kg * 1.00 PKR (100 paisa) = 0.5 paisa -> rounds to 1 paisa
    assert.equal(multiplyUnitsByPaisa(5, 100, 'kg'), 1);
    assert.equal(roundDivHalfAwayFromZero(5, 2), 3);
    assert.equal(roundDivHalfAwayFromZero(-5, 2), -3);

    // Weighted average cost: 10kg @ 500 PKR + 10kg @ 600 PKR = 550.00 PKR (55000 paisa)
    assert.equal(calculateWeightedAverageCostPaisa(10000, 50000, 10000, 60000), 55000);
  });
});

describe('Asia/Karachi business timezone & strict calendar date validation', () => {
  it('computes Asia/Karachi business date across UTC midnight boundaries', () => {
    // 2026-06-15 18:59:59Z = 2026-06-15 23:59:59 PKT
    assert.equal(getBusinessDateString(new Date('2026-06-15T18:59:59Z')), '2026-06-15');
    // 2026-06-15 19:00:00Z = 2026-06-16 00:00:00 PKT
    assert.equal(getBusinessDateString(new Date('2026-06-15T19:00:00Z')), '2026-06-16');
    // Year boundary: 2026-12-31 19:00:00Z = 2027-01-01 00:00:00 PKT
    assert.equal(getBusinessDateString(new Date('2026-12-31T19:00:00Z')), '2027-01-01');
  });

  it('maps business day and rolling periods to exact UTC SQLite timestamp bounds', () => {
    const day = getBusinessDayUtcRange('2026-06-16');
    assert.deepEqual(day, {
      startUtc: '2026-06-15 19:00:00',
      endUtc: '2026-06-16 19:00:00'
    });

    const fixedNow = new Date('2026-03-01T10:00:00Z'); // 2026-03-01 15:00 PKT
    const week = getRollingPeriodUtcRange(7, fixedNow);
    assert.equal(week.startDate, '2026-02-23');
    assert.equal(week.endDate, '2026-03-01');
    const prevWeek = getPreviousRollingPeriodUtcRange(7, fixedNow);
    assert.equal(prevWeek.startDate, '2026-02-16');
    assert.equal(prevWeek.endDate, '2026-02-22');
    assert.equal(prevWeek.endUtc, week.startUtc);
  });

  it('validates leap years, rejects rollover dates, future dates, and reversed date ranges', () => {
    const fixedNow = new Date('2026-06-15T12:00:00Z');
    assert.equal(validateCalendarDate('2024-02-29', { now: fixedNow }).ok, true);
    assert.equal(
      validateCalendarDate('2026-02-29', { now: fixedNow }).issue.code,
      ERROR_CODES.INVALID_DATE_VALUE
    );
    assert.equal(
      validateCalendarDate('2026-02-31', { now: fixedNow }).issue.code,
      ERROR_CODES.INVALID_DATE_VALUE
    );
    assert.equal(
      validateCalendarDate('2026-04-31', { now: fixedNow }).issue.code,
      ERROR_CODES.INVALID_DATE_VALUE
    );
    assert.equal(
      validateCalendarDate('2026-06-16', { now: fixedNow }).issue.code,
      ERROR_CODES.DATE_IN_FUTURE
    );
    assert.equal(validateCalendarDate('2026-06-16', { now: fixedNow, allowFuture: true }).ok, true);

    const rev = validateDateRange('2026-06-10', '2026-06-05', { now: fixedNow });
    assert.equal(rev.ok, false);
    assert.equal(rev.issue.code, ERROR_CODES.DATE_RANGE_REVERSED);
  });

  it('formats receipt timestamps in Asia/Karachi regardless of host OS timezone', () => {
    // 2026-06-16 20:30:00 UTC === 17/06/2026, 01:30 AM Asia/Karachi
    const formatted = formatReceiptDate('2026-06-16 20:30:00');
    assert.match(formatted, /^17\/06\/2026,\s*01:30\s*AM$/);
  });
});

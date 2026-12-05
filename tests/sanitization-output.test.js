const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  escapeSqlLike,
  isCsvFormulaRisk,
  formatCsvCell,
  buildSafeCsv,
  sanitizeLogString
} = require('../src/shared/validation/index.mjs');

describe('Contextual output sanitization (CSV, SQL LIKE, Logs)', () => {
  it('escapes SQL LIKE wildcards and backslash cleanly', () => {
    assert.equal(escapeSqlLike('100%_pure\\fish'), '100\\%\\_pure\\\\fish');
  });

  it('neutralizes CSV formula injection including whitespace-obscured, tab/CR, and full-width triggers', () => {
    const dangerous = [
      '=SUM(A1:A2)',
      '+CMD|" /C calc"!A0',
      '-1+1',
      '@SUM(1+1)',
      '\t=1+1',
      '\r=1+1',
      '   =HYPERLINK("http://evil")',
      '\u0000=1+1',
      '\uFF1D1+1', // full-width ＝
      '\uFF0B1+1', // full-width ＋
      '\uFF0D1+1', // full-width －
      '\uFF20SUM(1)' // full-width ＠
    ];

    for (const val of dangerous) {
      assert.equal(isCsvFormulaRisk(val), true, `expected formula risk for ${JSON.stringify(val)}`);
      const formatted = formatCsvCell(val, { numeric: false });
      assert.equal(
        formatted.startsWith(`"'`),
        true,
        `expected quoted apostrophe prefix for ${formatted}`
      );
    }
  });

  it('preserves numeric financial columns as unquoted numbers while quoting and escaping text & headers', () => {
    const csv = buildSafeCsv(
      [
        { 'Fish Name': '=Rohu "Special"', 'Qty (KG)': 2.5, 'Line Total': -150.25 },
        { 'Fish Name': 'Singhara (سنگھارا)', 'Qty (KG)': 1, 'Line Total': 950 }
      ],
      { numericColumns: ['Qty (KG)', 'Line Total'] }
    );
    const lines = csv.trim().split('\n');
    assert.equal(lines[0], '"Fish Name","Qty (KG)","Line Total"');
    assert.equal(lines[1], `"'=Rohu ""Special""",2.5,-150.25`);
    assert.equal(lines[2], '"Singhara (سنگھارا)",1,950');
  });

  it('sanitizes log strings to prevent newline/control log injection', () => {
    assert.equal(
      sanitizeLogString('Line1\r\n[ERROR] Forged\u0000Entry'),
      'Line1 [ERROR] ForgedEntry'
    );
  });
});

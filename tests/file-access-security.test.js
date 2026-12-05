const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createFileAccessManager } = require('../src/main/file-access');
const { ERROR_CODES } = require('../src/shared/validation/index.mjs');

describe('Export file access security & session allowlist', () => {
  let tmpDir;
  let now;
  let mgr;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safish-fa-'));
    now = 1_700_000_000_000;
    mgr = createFileAccessManager({ maxEntries: 3, ttlMs: 10_000, now: () => now });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('registers exported CSV/PDF and resolves via opaque exportId or canonical path bound to senderId', () => {
    const csvPath = path.join(tmpDir, 'report.csv');
    fs.writeFileSync(csvPath, '"Fish Name"\n"Rohu"\n', 'utf8');

    const reg = mgr.registerExportedFile(csvPath, { senderId: 10 });
    assert.equal(reg.success, true);
    assert.match(reg.data.exportId, /^[a-f0-9]{32}$/);

    // Same sender via exportId succeeds
    const byId = mgr.resolveAuthorizedFile(reg.data.exportId, { senderId: 10 });
    assert.equal(byId.success, true);
    assert.equal(byId.data.canonicalPath, reg.data.canonicalPath);

    // Same sender via canonical path succeeds
    const byPath = mgr.resolveAuthorizedFile(csvPath, { senderId: 10 });
    assert.equal(byPath.success, true);

    // Different sender rejected
    const wrongSender = mgr.resolveAuthorizedFile(reg.data.exportId, { senderId: 99 });
    assert.equal(wrongSender.success, false);
    assert.equal(wrongSender.code, ERROR_CODES.FILE_NOT_AUTHORIZED);
  });

  it('rejects arbitrary paths, executables, directories, traversal, protocol URIs, and symlinks', () => {
    const exePath = path.join(tmpDir, 'evil.exe');
    fs.writeFileSync(exePath, 'MZ', 'utf8');
    assert.equal(
      mgr.registerExportedFile(exePath, { senderId: 1 }).code,
      ERROR_CODES.FILE_NOT_AUTHORIZED
    );

    const realCsv = path.join(tmpDir, 'real.csv');
    fs.writeFileSync(realCsv, 'a,b\n1,2\n', 'utf8');
    const linkCsv = path.join(tmpDir, 'link.csv');
    fs.symlinkSync(realCsv, linkCsv);
    assert.equal(
      mgr.registerExportedFile(linkCsv, { senderId: 1 }).code,
      ERROR_CODES.FILE_NOT_AUTHORIZED
    );

    for (const bad of [
      '/etc/passwd',
      'file:///etc/passwd',
      'http://evil.example/a.csv',
      '../../secret.csv',
      `${realCsv}\u0000.csv`,
      tmpDir
    ]) {
      const res = mgr.resolveAuthorizedFile(bad, { senderId: 1 });
      assert.equal(res.success, false, `expected ${bad} to be rejected`);
      assert.equal(res.code, ERROR_CODES.FILE_NOT_AUTHORIZED);
    }
  });

  it('detects file replacement (tampering), missing files, TTL expiration, and bounded eviction', () => {
    const csvPath = path.join(tmpDir, 'sales.csv');
    fs.writeFileSync(csvPath, 'a\n1\n', 'utf8');
    const reg = mgr.registerExportedFile(csvPath, { senderId: 1 });
    assert.equal(reg.success, true);

    // Replace file with a different inode via unlink + create
    const replacement = path.join(tmpDir, 'sales-new.csv');
    fs.writeFileSync(replacement, 'evil\n', 'utf8');
    fs.unlinkSync(csvPath);
    fs.renameSync(replacement, csvPath);

    const tampered = mgr.resolveAuthorizedFile(reg.data.exportId, { senderId: 1 });
    assert.equal(tampered.success, false);
    assert.equal(tampered.code, ERROR_CODES.FILE_TAMPERED);

    // Missing file
    fs.unlinkSync(csvPath);
    const missing = mgr.resolveAuthorizedFile(reg.data.exportId, { senderId: 1 });
    assert.equal(missing.success, false);
    assert.equal(missing.code, ERROR_CODES.FILE_NOT_FOUND);

    // Capacity bound (maxEntries = 3)
    const ids = [];
    for (let i = 0; i < 4; i += 1) {
      const p = path.join(tmpDir, `f${i}.csv`);
      fs.writeFileSync(p, 'x\n', 'utf8');
      ids.push(mgr.registerExportedFile(p, { senderId: 1 }).data.exportId);
    }
    assert.equal(mgr.size(), 3);
    assert.equal(
      mgr.resolveAuthorizedFile(ids[0], { senderId: 1 }).code,
      ERROR_CODES.FILE_NOT_AUTHORIZED
    );
    assert.equal(mgr.resolveAuthorizedFile(ids[3], { senderId: 1 }).success, true);

    // TTL expiry
    now += 11_000;
    assert.equal(
      mgr.resolveAuthorizedFile(ids[3], { senderId: 1 }).code,
      ERROR_CODES.FILE_NOT_AUTHORIZED
    );
  });
});

// Main-process session-scoped export file allowlist for safe `open-file` IPC access.
// Note: While we revalidate lstat, realpath, extension, and file identity immediately before
// delegating to shell.openPath(), an unavoidable kernel-level TOCTOU window exists between
// Node's stat calls and the OS shell launching the external viewer.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ERROR_CODES, ERROR_CATEGORIES, createFailure } = require('../shared/validation/index.mjs');

const ALLOWED_EXTENSIONS = new Set(['.csv', '.pdf']);
const DEFAULT_MAX_ENTRIES = 50;
const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

function normalizePathKey(canonicalPath) {
  // Never assume macOS APFS/HFS+ is case-insensitive; only case-fold on Windows.
  return process.platform === 'win32' ? canonicalPath.toLowerCase() : canonicalPath;
}

function isExportId(value) {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
}

function hasDisallowedPathInput(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) return true;
  if (value.includes('\u0000')) return true;
  // Block URI/protocol schemes (file:, http:, ms-msdt:, etc.) while allowing Windows drive letters (C:\)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]{1,}:/.test(value)) return true;
  return false;
}

function createFileAccessManager(options = {}) {
  const maxEntries = options.maxEntries || DEFAULT_MAX_ENTRIES;
  const ttlMs = options.ttlMs || DEFAULT_TTL_MS;
  const nowFn = options.now || (() => Date.now());

  const byId = new Map();
  const byPathKey = new Map();

  function evictEntry(exportId) {
    const entry = byId.get(exportId);
    if (!entry) return;
    byId.delete(exportId);
    if (byPathKey.get(entry.pathKey) === exportId) {
      byPathKey.delete(entry.pathKey);
    }
  }

  function pruneExpired() {
    const now = nowFn();
    for (const [id, entry] of byId.entries()) {
      if (now - entry.createdAt > ttlMs) {
        evictEntry(id);
      }
    }
  }

  function enforceCapacity() {
    while (byId.size >= maxEntries) {
      const oldestKey = byId.keys().next().value;
      if (!oldestKey) break;
      evictEntry(oldestKey);
    }
  }

  function registerExportedFile(filePath, { senderId = null } = {}) {
    if (hasDisallowedPathInput(filePath)) {
      return createFailure(ERROR_CODES.FILE_NOT_AUTHORIZED, {
        category: ERROR_CATEGORIES.SECURITY
      });
    }

    let lstat;
    try {
      lstat = fs.lstatSync(filePath);
    } catch {
      return createFailure(ERROR_CODES.FILE_NOT_FOUND, { category: ERROR_CATEGORIES.BUSINESS });
    }

    if (lstat.isSymbolicLink() || !lstat.isFile()) {
      return createFailure(ERROR_CODES.FILE_NOT_AUTHORIZED, {
        category: ERROR_CATEGORIES.SECURITY
      });
    }

    let canonicalPath;
    try {
      canonicalPath = fs.realpathSync.native
        ? fs.realpathSync.native(filePath)
        : fs.realpathSync(filePath);
    } catch {
      return createFailure(ERROR_CODES.FILE_NOT_FOUND, { category: ERROR_CATEGORIES.BUSINESS });
    }

    const ext = path.extname(canonicalPath).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return createFailure(ERROR_CODES.FILE_NOT_AUTHORIZED, {
        category: ERROR_CATEGORIES.SECURITY
      });
    }

    pruneExpired();
    const pathKey = normalizePathKey(canonicalPath);
    if (byPathKey.has(pathKey)) {
      evictEntry(byPathKey.get(pathKey));
    }
    enforceCapacity();

    const exportId = crypto.randomBytes(16).toString('hex');
    const entry = {
      exportId,
      canonicalPath,
      pathKey,
      extension: ext,
      senderId,
      dev: lstat.dev,
      ino: lstat.ino,
      size: lstat.size,
      mtimeMs: lstat.mtimeMs,
      createdAt: nowFn()
    };

    byId.set(exportId, entry);
    byPathKey.set(pathKey, exportId);

    return {
      success: true,
      data: { exportId, canonicalPath, fileName: path.basename(canonicalPath) }
    };
  }

  function resolveAuthorizedFile(target, { senderId = null } = {}) {
    pruneExpired();

    if (typeof target !== 'string' || target.trim() === '') {
      return createFailure(ERROR_CODES.REQUIRED, {
        category: ERROR_CATEGORIES.VALIDATION,
        params: { field: 'File' }
      });
    }

    const raw = target.trim();
    let entry = null;

    if (isExportId(raw)) {
      entry = byId.get(raw) || null;
    } else {
      if (hasDisallowedPathInput(raw) || !path.isAbsolute(raw)) {
        return createFailure(ERROR_CODES.FILE_NOT_AUTHORIZED, {
          category: ERROR_CATEGORIES.SECURITY
        });
      }
      // Reject unnormalized traversal segments even before hitting fs
      if (path.normalize(raw).includes('..')) {
        return createFailure(ERROR_CODES.FILE_NOT_AUTHORIZED, {
          category: ERROR_CATEGORIES.SECURITY
        });
      }
      let candidateReal;
      try {
        candidateReal = fs.realpathSync.native ? fs.realpathSync.native(raw) : fs.realpathSync(raw);
      } catch {
        // Check if it was a registered path that got deleted so we distinguish unauthorized vs missing
        const directKey = normalizePathKey(path.resolve(raw));
        const maybeId = byPathKey.get(directKey);
        if (maybeId) {
          const prev = byId.get(maybeId);
          if (prev && (prev.senderId === null || prev.senderId === senderId)) {
            return createFailure(ERROR_CODES.FILE_NOT_FOUND, {
              category: ERROR_CATEGORIES.BUSINESS
            });
          }
        }
        return createFailure(ERROR_CODES.FILE_NOT_AUTHORIZED, {
          category: ERROR_CATEGORIES.SECURITY
        });
      }
      const id = byPathKey.get(normalizePathKey(candidateReal));
      entry = id ? byId.get(id) : null;
    }

    if (!entry) {
      return createFailure(ERROR_CODES.FILE_NOT_AUTHORIZED, {
        category: ERROR_CATEGORIES.SECURITY
      });
    }

    // Bind authorization to the exporting session/sender
    if (entry.senderId !== null && senderId !== null && entry.senderId !== senderId) {
      return createFailure(ERROR_CODES.FILE_NOT_AUTHORIZED, {
        category: ERROR_CATEGORIES.SECURITY
      });
    }

    // Revalidate live file existence, type, canonical path, extension, and file identity
    let currentLstat;
    try {
      currentLstat = fs.lstatSync(entry.canonicalPath);
    } catch {
      return createFailure(ERROR_CODES.FILE_NOT_FOUND, { category: ERROR_CATEGORIES.BUSINESS });
    }

    if (currentLstat.isSymbolicLink() || !currentLstat.isFile()) {
      return createFailure(ERROR_CODES.FILE_TAMPERED, { category: ERROR_CATEGORIES.SECURITY });
    }

    let currentReal;
    try {
      currentReal = fs.realpathSync.native
        ? fs.realpathSync.native(entry.canonicalPath)
        : fs.realpathSync(entry.canonicalPath);
    } catch {
      return createFailure(ERROR_CODES.FILE_NOT_FOUND, { category: ERROR_CATEGORIES.BUSINESS });
    }

    if (normalizePathKey(currentReal) !== entry.pathKey) {
      return createFailure(ERROR_CODES.FILE_TAMPERED, { category: ERROR_CATEGORIES.SECURITY });
    }

    const currentExt = path.extname(currentReal).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(currentExt) || currentExt !== entry.extension) {
      return createFailure(ERROR_CODES.FILE_TAMPERED, { category: ERROR_CATEGORIES.SECURITY });
    }

    // Detect replacement of authorized file (inode/device identity check when non-zero)
    if (
      entry.ino > 0 &&
      currentLstat.ino > 0 &&
      (currentLstat.ino !== entry.ino || currentLstat.dev !== entry.dev)
    ) {
      return createFailure(ERROR_CODES.FILE_TAMPERED, { category: ERROR_CATEGORIES.SECURITY });
    }

    return {
      success: true,
      data: {
        exportId: entry.exportId,
        canonicalPath: currentReal,
        extension: currentExt
      }
    };
  }

  function clearSender(senderId) {
    for (const [id, entry] of byId.entries()) {
      if (entry.senderId === senderId) {
        evictEntry(id);
      }
    }
  }

  function clearAll() {
    byId.clear();
    byPathKey.clear();
  }

  function size() {
    pruneExpired();
    return byId.size;
  }

  return {
    registerExportedFile,
    resolveAuthorizedFile,
    clearSender,
    clearAll,
    size
  };
}

const defaultManager = createFileAccessManager();

module.exports = {
  createFileAccessManager,
  registerExportedFile: defaultManager.registerExportedFile,
  resolveAuthorizedFile: defaultManager.resolveAuthorizedFile,
  clearSenderExports: defaultManager.clearSender,
  clearAllExports: defaultManager.clearAll
};

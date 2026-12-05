// Centralized IPC sender/frame/origin verification, auth gating, and safe error redaction.

const { logError, logWarning } = require('./logger');
const { requireAuthorized } = require('./inventory-auth');
const { ERROR_CODES, ERROR_CATEGORIES, createFailure } = require('../shared/validation/index.mjs');

const DEV_ORIGIN = 'http://localhost:5173';
const PROD_ORIGIN = 'app://safish';

let trustedWebContentsId = null;
let trustedWebContents = null;
let maintenanceModeChecker = () => false;

function setTrustedMainWindow(browserWindow) {
  if (!browserWindow || browserWindow.isDestroyed()) {
    trustedWebContentsId = null;
    trustedWebContents = null;
    return;
  }
  trustedWebContents = browserWindow.webContents;
  trustedWebContentsId = browserWindow.webContents.id;
}

function clearTrustedMainWindow() {
  trustedWebContentsId = null;
  trustedWebContents = null;
}

function setDatabaseMaintenanceChecker(fn) {
  maintenanceModeChecker = typeof fn === 'function' ? fn : () => false;
}

function isTrustedAppUrl(rawUrl, isDev = process.env.NODE_ENV === 'development') {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (isDev) {
    return parsed.origin === DEV_ORIGIN;
  }
  return parsed.protocol === 'app:' && parsed.hostname === 'safish';
}

function verifyIpcSender(event, options = {}) {
  const isDev = options.isDev ?? process.env.NODE_ENV === 'development';
  if (!event || !event.sender) {
    return createFailure(ERROR_CODES.UNAUTHORIZED_SENDER, {
      category: ERROR_CATEGORIES.SECURITY
    });
  }

  const senderId = event.sender.id;
  if (trustedWebContentsId !== null && senderId !== trustedWebContentsId) {
    logWarning('Rejected IPC call from unregistered webContents', { senderId });
    return createFailure(ERROR_CODES.UNAUTHORIZED_SENDER, {
      category: ERROR_CATEGORIES.SECURITY
    });
  }

  const senderFrame = event.senderFrame;
  if (!senderFrame) {
    logWarning('Rejected IPC call missing senderFrame', { senderId });
    return createFailure(ERROR_CODES.UNAUTHORIZED_SENDER, {
      category: ERROR_CATEGORIES.SECURITY
    });
  }

  // Reject subframes: compare against live webContents.mainFrame (handles cross-origin loadURL frame swap)
  const liveMainFrame =
    trustedWebContents && typeof trustedWebContents === 'object'
      ? trustedWebContents.mainFrame
      : null;
  if (liveMainFrame && senderFrame !== liveMainFrame) {
    logWarning('Rejected IPC call from non-main subframe', { senderId });
    return createFailure(ERROR_CODES.UNAUTHORIZED_SENDER, {
      category: ERROR_CATEGORIES.SECURITY
    });
  }
  if (senderFrame.parent && senderFrame.parent !== null) {
    logWarning('Rejected IPC call from nested subframe', { senderId });
    return createFailure(ERROR_CODES.UNAUTHORIZED_SENDER, {
      category: ERROR_CATEGORIES.SECURITY
    });
  }

  const frameUrl =
    senderFrame.url || (typeof event.sender.getURL === 'function' ? event.sender.getURL() : '');
  if (!isTrustedAppUrl(frameUrl, isDev)) {
    logWarning('Rejected IPC call from untrusted origin', { senderId });
    return createFailure(ERROR_CODES.UNAUTHORIZED_SENDER, {
      category: ERROR_CATEGORIES.SECURITY
    });
  }

  return { success: true, senderId };
}

function mapInternalError(error, contextMessage, fallbackCode = ERROR_CODES.INTERNAL_ERROR) {
  logError(contextMessage, error);
  if (error && error.validationFailure && error.validationFailure.success === false) {
    return error.validationFailure;
  }
  const code = error && typeof error.code === 'string' ? error.code : '';
  if (code.startsWith('SQLITE_')) {
    return createFailure(ERROR_CODES.DATABASE_ERROR, {
      category: ERROR_CATEGORIES.INTERNAL
    });
  }
  return createFailure(fallbackCode, {
    category: ERROR_CATEGORIES.INTERNAL
  });
}

function registerSecureHandle(ipcMain, channel, options, handler) {
  const {
    requireAuth = false,
    isWrite = false,
    authChecker = requireAuthorized,
    verifySender = true
  } = options || {};

  ipcMain.handle(channel, async (event, ...args) => {
    try {
      let senderId = event?.sender?.id ?? null;
      if (verifySender) {
        const senderRes = verifyIpcSender(event);
        if (!senderRes.success) return senderRes;
        senderId = senderRes.senderId;
      }

      if (isWrite && maintenanceModeChecker()) {
        return createFailure(ERROR_CODES.DATABASE_MAINTENANCE_REQUIRED, {
          category: ERROR_CATEGORIES.INTERNAL
        });
      }

      if (requireAuth) {
        const authRes = authChecker(senderId);
        if (!authRes.success) return authRes;
      }

      return await handler(event, ...args);
    } catch (error) {
      return mapInternalError(error, `IPC handler failed: ${channel}`);
    }
  });
}

module.exports = {
  DEV_ORIGIN,
  PROD_ORIGIN,
  setTrustedMainWindow,
  clearTrustedMainWindow,
  setDatabaseMaintenanceChecker,
  isTrustedAppUrl,
  verifyIpcSender,
  mapInternalError,
  registerSecureHandle
};

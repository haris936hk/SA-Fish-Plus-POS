// Sanitized, secret-redacting logging module for SA Fish Plus
// Implements FR-7.1 to FR-7.7

const fs = require('fs');
const path = require('path');
const { sanitizeLogString } = require('../shared/validation/index.mjs');

const SENSITIVE_KEY_PATTERN =
  /(pin|pass(word)?|secret|token|recovery|hash|salt|credential|authorization)/i;

let logPath = null;

function redactLogValue(value, depth = 0) {
  if (depth > 6) return '[Truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeLogString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: sanitizeLogString(value.name || 'Error', 100),
      message: sanitizeLogString(value.message || '', 500),
      stack: sanitizeLogString(value.stack || '', 1500)
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactLogValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactLogValue(v, depth + 1);
      }
    }
    return out;
  }
  return sanitizeLogString(String(value));
}

function initializeLogger(customLogsDir = null) {
  let logsDir = customLogsDir;
  if (!logsDir) {
    if (process.env.NODE_ENV === 'development') {
      logsDir = path.join(__dirname, '../../logs');
    } else {
      const { app } = require('electron');
      logsDir = path.join(app.getPath('userData'), 'logs');
    }
  }

  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }

  logPath = path.join(logsDir, 'fish_shop.log');
  logInfo('Logger initialized');
}

function formatTimestamp() {
  return new Date().toISOString();
}

function writeLog(level, message, data = null) {
  const safeMessage = sanitizeLogString(String(message ?? ''));
  const safeData = data !== null && data !== undefined ? redactLogValue(data) : null;

  if (!logPath) {
    return;
  }

  const logEntry = {
    timestamp: formatTimestamp(),
    level,
    message: safeMessage,
    ...(safeData !== null && { data: safeData })
  };

  const logLine = JSON.stringify(logEntry) + '\n';

  try {
    fs.appendFileSync(logPath, logLine);
  } catch (error) {
    console.error('Failed to write to log file:', error);
  }

  if (process.env.NODE_ENV === 'development') {
    console.log(`[${level}] ${safeMessage}`, safeData || '');
  }
}

function logInfo(message, data = null) {
  writeLog('INFO', message, data);
}

function logWarning(message, data = null) {
  writeLog('WARN', message, data);
}

function logError(message, error = null) {
  const errorData =
    error instanceof Error
      ? {
          message: sanitizeLogString(error.message || ''),
          code: error.code ? sanitizeLogString(String(error.code), 80) : undefined,
          stack: sanitizeLogString(error.stack || '', 1500)
        }
      : error !== null && error !== undefined
        ? redactLogValue(error)
        : null;
  writeLog('ERROR', message, errorData);
}

function logInventory(action, fishData) {
  writeLog('INFO', `Inventory ${sanitizeLogString(String(action), 40)}`, {
    action: sanitizeLogString(String(action), 40),
    fish: fishData
  });
}

function logSale(saleData) {
  if (typeof saleData === 'string') {
    writeLog('INFO', saleData);
    return;
  }
  writeLog('INFO', 'Sale recorded', {
    invoiceNumber: saleData?.invoiceNumber,
    itemCount: saleData?.itemCount,
    totalAmount: saleData?.totalAmount,
    discount: saleData?.discount
  });
}

function logActivity(action, description) {
  writeLog('INFO', action, { description });
}

function _resetLoggerForTesting(nextLogPath = null) {
  logPath = nextLogPath;
}

module.exports = {
  initializeLogger,
  logInfo,
  logWarning,
  logError,
  logInventory,
  logSale,
  logActivity,
  redactLogValue,
  _resetLoggerForTesting
};

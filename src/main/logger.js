// Logging module for SA Fish Plus
// Implements FR-7.1 to FR-7.7

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

let logPath;

function initializeLogger() {
  const logsDir =
    process.env.NODE_ENV === 'development'
      ? path.join(__dirname, '../../logs')
      : path.join(app.getPath('userData'), 'logs');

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
  if (!logPath) {
    console.warn('Logger not initialized');
    return;
  }

  const logEntry = {
    timestamp: formatTimestamp(),
    level,
    message,
    ...(data && { data })
  };

  const logLine = JSON.stringify(logEntry) + '\n';

  try {
    fs.appendFileSync(logPath, logLine);
  } catch (error) {
    console.error('Failed to write to log file:', error);
  }

  // Also log to console in development
  if (process.env.NODE_ENV === 'development') {
    console.log(`[${level}] ${message}`, data || '');
  }
}

function logInfo(message, data = null) {
  writeLog('INFO', message, data);
}

function logWarning(message, data = null) {
  writeLog('WARN', message, data);
}

function logError(message, error = null) {
  const errorData = error
    ? {
        message: error.message,
        stack: error.stack
      }
    : null;
  writeLog('ERROR', message, errorData);
}

function logInventory(action, fishData) {
  writeLog('INFO', `Inventory ${action}`, {
    action,
    fish: fishData
  });
}

function logSale(saleData) {
  writeLog('INFO', 'Sale recorded', {
    fishId: saleData.fish_id,
    quantity: saleData.quantity,
    totalAmount: saleData.total_amount,
    profit: saleData.profit
  });
}

function logActivity(action, description) {
  writeLog('INFO', action, { description });
}

module.exports = {
  initializeLogger,
  logInfo,
  logWarning,
  logError,
  logInventory,
  logSale,
  logActivity
};

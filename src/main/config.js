// Schema-validated, atomic configuration module for SA Fish Plus
// Implements FR-8.1 to FR-8.6 with corrupt-file preservation and editable vs system-managed split

const fs = require('fs');
const path = require('path');
const { logWarning, logError } = require('./logger');
const {
  DEFAULT_CONFIG,
  cloneConfig,
  getPublicConfigSubset,
  validateStartupConfig,
  validateConfigPatch,
  ERROR_CODES,
  ERROR_CATEGORIES,
  createFailure
} = require('../shared/validation/index.mjs');

let config = null;
let configPath = null;
let startupWarning = null;

function getConfigPath() {
  if (!configPath) {
    if (process.env.NODE_ENV === 'development') {
      configPath = path.join(__dirname, '../../config.json');
    } else {
      const { app } = require('electron');
      configPath = path.join(app.getPath('userData'), 'config.json');
    }
  }
  return configPath;
}

function preserveCorruptConfigFile(filePath, reason) {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = `${filePath}.corrupt-${stamp}.bak`;
    fs.copyFileSync(filePath, backupPath);
    logWarning('Preserved malformed config.json for diagnostics; using safe defaults in memory', {
      reason,
      backupFile: path.basename(backupPath)
    });
    startupWarning = {
      code: ERROR_CODES.CONFIG_INVALID,
      backupFile: path.basename(backupPath)
    };
  } catch (copyError) {
    logError('Failed to preserve corrupt config file', copyError);
    startupWarning = { code: ERROR_CODES.CONFIG_INVALID };
  }
}

function saveConfig(value = config) {
  const filePath = getConfigPath();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(temporaryPath, { force: true });
    } catch {
      // Keep original write error for caller
    }
    throw error;
  }
}

function loadConfig() {
  startupWarning = null;
  const filePath = getConfigPath();
  if (!fs.existsSync(filePath)) {
    config = cloneConfig(DEFAULT_CONFIG);
    try {
      saveConfig(config);
    } catch (err) {
      logError('Failed to write initial default config', err);
    }
    return config;
  }

  let parsed;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    parsed = JSON.parse(raw);
  } catch (error) {
    logError('Failed to parse config.json', error);
    preserveCorruptConfigFile(filePath, 'json_parse_error');
    config = cloneConfig(DEFAULT_CONFIG);
    return config;
  }

  const validated = validateStartupConfig(parsed);
  if (!validated.success) {
    logWarning('config.json failed schema validation on startup', {
      code: validated.code,
      fieldErrors: validated.fieldErrors
    });
    preserveCorruptConfigFile(filePath, validated.code);
    config = cloneConfig(DEFAULT_CONFIG);
    return config;
  }

  config = validated.data;
  return config;
}

function getConfig() {
  if (!config) {
    loadConfig();
  }
  return cloneConfig(config);
}

function getPublicConfig() {
  return getPublicConfigSubset(getConfig());
}

/**
 * Validates and atomically persists a partial config update.
 * Preserves the last known valid configuration if validation or disk write fails.
 * @returns {{ success: true, data: Object } | { success: false, error: string, code: string, category: string, fieldErrors?: Object }}
 */
function updateConfigSafe(patch, options = {}) {
  const { rendererEditableOnly = false } = options;
  const current = getConfig();
  const validated = validateConfigPatch(current, patch, { rendererEditableOnly });
  if (!validated.success) {
    return validated;
  }

  try {
    saveConfig(validated.data);
    config = validated.data;
    return {
      success: true,
      data: rendererEditableOnly ? getPublicConfigSubset(config) : cloneConfig(config)
    };
  } catch (error) {
    logError('Failed to persist configuration update', error);
    return createFailure(ERROR_CODES.CONFIG_SAVE_FAILED, {
      category: ERROR_CATEGORIES.CONFIG
    });
  }
}

// Backward-compatible throwing helper for internal callers
function updateConfig(patch, options = {}) {
  const res = updateConfigSafe(patch, options);
  if (!res.success) {
    const err = new Error(res.error);
    err.code = res.code;
    err.validationFailure = res;
    throw err;
  }
  return res.data;
}

function getValidationConfig() {
  return getConfig().validation;
}

function getStockThresholds() {
  return getConfig().stock;
}

function getWindowConfig() {
  return getConfig().window;
}

function getUnitTypes() {
  return getConfig().unitTypes;
}

function getStartupWarning() {
  return startupWarning;
}

function _setConfigPathForTesting(customPath) {
  configPath = customPath;
  config = null;
  startupWarning = null;
}

module.exports = {
  getConfig,
  getPublicConfig,
  updateConfig,
  updateConfigSafe,
  getValidationConfig,
  getStockThresholds,
  getWindowConfig,
  getUnitTypes,
  getStartupWarning,
  loadConfig,
  _setConfigPathForTesting
};

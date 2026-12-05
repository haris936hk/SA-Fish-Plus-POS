// Configuration module for SA Fish Plus
// Implements FR-8.1 to FR-8.6
// Note: Using simple JSON file storage instead of electron-store due to ESM compatibility issues

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULT_CONFIG = {
  shop: {
    name: 'SA FISH PLUS',
    address: 'Shop No. W-644 Gunj Mandi Rawalpindi',
    phone: '+92-3008501724, 051-5534607',
    accountNumber: '03437701724',
    paymentMethods: [
      { service: 'Easypaisa', name: 'Sheikh Asif' },
      { service: 'Jazzcash', name: 'Fish Plus' }
    ]
  },
  validation: {
    minPrice: 0.01,
    maxPrice: 100000,
    minQuantity: 0.01,
    maxQuantity: 10000,
    maxNameLength: 50
  },
  stock: {
    warningThreshold: 10,
    criticalThreshold: 5
  },
  receiptPrinter: {
    deviceName: '',
    paperWidth: 80,
    printableWidth: 70
  },
  window: {
    defaultWidth: 1920,
    defaultHeight: 1080,
    minWidth: 1280,
    minHeight: 720
  },
  unitTypes: ['kg', 'piece', 'dozen', 'gram'],
  backup: {
    intervalDays: 7,
    lastBackup: null
  },
  salesRetention: {
    days: 90
  },
  dateFormat: 'YYYY-MM-DD'
};

let config = null;
let configPath = null;

function getConfigPath() {
  if (!configPath) {
    configPath =
      process.env.NODE_ENV === 'development'
        ? path.join(__dirname, '../../config.json')
        : path.join(app.getPath('userData'), 'config.json');
  }
  return configPath;
}

function loadConfig() {
  try {
    const filePath = getConfigPath();
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf8');
      config = { ...DEFAULT_CONFIG, ...JSON.parse(data) };
    } else {
      config = { ...DEFAULT_CONFIG };
      saveConfig();
    }
  } catch (error) {
    console.error('Failed to load config:', error);
    config = { ...DEFAULT_CONFIG };
  }
  return config;
}

function saveConfig(value = config) {
  const filePath = getConfigPath();
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(temporaryPath, { force: true });
    } catch {
      // Keep the original write error for the caller.
    }
    throw error;
  }
}

function getConfig() {
  if (!config) {
    loadConfig();
  }
  return config;
}

function updateConfig(newConfig) {
  const nextConfig = { ...getConfig(), ...newConfig };
  saveConfig(nextConfig);
  config = nextConfig;
  return config;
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

module.exports = {
  getConfig,
  updateConfig,
  getValidationConfig,
  getStockThresholds,
  getWindowConfig,
  getUnitTypes,
  loadConfig
};

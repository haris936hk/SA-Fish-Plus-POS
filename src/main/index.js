// Main process entry point for SA Fish Plus
// Implements FR-5.5 to FR-5.7: Window configuration

const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

// Default App Name and Grouping
app.setAppUserModelId('com.safishplus.app');
app.setName('SA Fish Plus');

// Electron Performance: Disable default menu before app.whenReady()
// (per https://www.electronjs.org/docs/latest/tutorial/performance)
Menu.setApplicationMenu(null);

// Electron Performance / Hardware acceleration flags
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

let mainWindow;

function createWindow() {
  // Defer config import until actually needed
  const { getWindowConfig } = require('./config');
  const windowConfig = getWindowConfig();

  mainWindow = new BrowserWindow({
    // FR-5.5: Default window size
    width: windowConfig.defaultWidth,
    height: windowConfig.defaultHeight,
    // FR-5.6: Minimum window size
    minWidth: windowConfig.minWidth,
    minHeight: windowConfig.minHeight,
    // FR-5.7: Allow resize (default behavior)
    resizable: true,
    // Application icon (taskbar + title bar)
    icon: path.join(__dirname, '../../resources/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: false,
      nodeIntegration: false,
      contextIsolation: true,
      v8CacheOptions: 'code'
    },
    // Professional appearance
    show: false, // Show when ready to prevent flash
    backgroundColor: '#ffffff',
    title: 'SA Fish Plus - Inventory Management'
  });

  // Show window when ready
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    // Maximize on start for better UX
    mainWindow.maximize();
  });

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
    // DevTools opens with F12 - commenting out auto-open to avoid Autofill warnings
    // mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const { logInfo } = require('./logger');
  logInfo('Main window created');
}

app.whenReady().then(() => {
  try {
    // Deferred require() — per Electron docs, require() is expensive on Windows.
    // Only load heavy modules when app is actually ready.
    const { initializeLogger, logInfo } = require('./logger');
    const { initializeDatabase, closeDatabase } = require('./database');
    const { registerIpcHandlers } = require('./ipc-handlers');

    // Initialize logger first
    initializeLogger();
    logInfo('Application starting');

    // Initialize database
    initializeDatabase();

    // Register IPC handlers
    registerIpcHandlers();

    // Create main window
    createWindow();

    app.on('activate', function () {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });

    // Move close handler here so closeDatabase is in scope
    app.on('window-all-closed', function () {
      closeDatabase();
      logInfo('Application closing');
      if (process.platform !== 'darwin') app.quit();
    });
  } catch (error) {
    console.error('Failed to initialize application:', error);
    app.quit();
  }
});

// Handle uncaught exceptions — use deferred require since logger isn't loaded at module scope
process.on('uncaughtException', (error) => {
  try {
    const { logError } = require('./logger');
    logError('Uncaught exception', error);
  } catch {
    /* logger not yet initialized */
  }
  console.error('Uncaught exception:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  try {
    const { logError } = require('./logger');
    logError('Unhandled rejection', { reason: reason?.toString(), promise: promise?.toString() });
  } catch {
    /* logger not yet initialized */
  }
  console.error('Unhandled rejection:', reason);
});

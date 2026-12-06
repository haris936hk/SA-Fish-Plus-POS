// Hardened Electron main process entry point for SA Fish Plus
// Enforces sandbox: true, contextIsolation: true, nodeIntegration: false, custom app:// protocol,
// strict CSP, navigation/window/permission lockdown, and awaited DB initialization before IPC.

const { app, BrowserWindow, dialog, Menu, protocol, session } = require('electron');
const path = require('node:path');
const { getCspHeader, createProtocolResponse } = require('./app-protocol');
const { setTrustedMainWindow, clearTrustedMainWindow, isTrustedAppUrl } = require('./ipc-security');

// Default App Name and Grouping
app.setAppUserModelId('com.safishpluspos.app');
app.setName('SAFISH PLUS POS');

// Register custom privileged secure app:// scheme BEFORE app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

// Disable default menu before app.whenReady()
Menu.setApplicationMenu(null);

// Electron Performance / Hardware acceleration flags
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

const IS_DEV = process.env.NODE_ENV === 'development';
const RENDERER_DIST_DIR = path.join(__dirname, '../renderer/dist');

let mainWindow = null;

// Prevent multiple POS instances from contending on SQLite/config/credential files
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// Global security lockdown for ALL created WebContents (main window + hidden receipt windows)
app.on('web-contents-created', (_, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));

  contents.on('will-navigate', (event, navigationUrl) => {
    if (!isTrustedAppUrl(navigationUrl, IS_DEV)) {
      event.preventDefault();
    }
  });

  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
});

function createWindow() {
  const { getWindowConfig } = require('./config');
  const { invalidateSession } = require('./inventory-auth');
  const { clearSenderExports } = require('./file-access');
  const windowConfig = getWindowConfig();

  mainWindow = new BrowserWindow({
    width: windowConfig.defaultWidth,
    height: windowConfig.defaultHeight,
    minWidth: windowConfig.minWidth,
    minHeight: windowConfig.minHeight,
    resizable: true,
    icon: path.join(__dirname, '../../resources/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      v8CacheOptions: 'code'
    },
    show: false,
    backgroundColor: '#ffffff',
    title: 'SAFISH PLUS POS'
  });

  const senderId = mainWindow.webContents.id;
  setTrustedMainWindow(mainWindow);

  // Invalidate Inventory PIN session on unexpected reload/navigation
  mainWindow.webContents.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) {
      invalidateSession(senderId);
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.maximize();
    }
  });

  if (IS_DEV) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadURL('app://safish/index.html');
  }

  mainWindow.on('closed', () => {
    invalidateSession(senderId);
    clearSenderExports(senderId);
    clearTrustedMainWindow();
    mainWindow = null;
  });

  const { logInfo } = require('./logger');
  logInfo('Main window created');
}

if (hasSingleInstanceLock) {
  app.whenReady().then(async () => {
    try {
      const { initializeLogger, logInfo } = require('./logger');
      const { initializeDatabase, closeDatabase } = require('./database');
      const { loadConfig } = require('./config');
      const { registerIpcHandlers } = require('./ipc-handlers');
      const { clearAllExports } = require('./file-access');
      const { invalidateAllSessions } = require('./inventory-auth');

      // 1. Initialize logger and validate startup configuration
      initializeLogger();
      loadConfig();
      logInfo('Application starting');

      // 2. Deny all browser permissions by default
      session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
        callback(false);
      });
      session.defaultSession.setPermissionCheckHandler(() => false);

      // 3. Register production custom protocol OR dev-only CSP response headers
      if (!IS_DEV) {
        protocol.handle('app', (request) => createProtocolResponse(request.url, RENDERER_DIST_DIR));
      } else {
        session.defaultSession.webRequest.onHeadersReceived(
          { urls: ['http://localhost:5173/*'] },
          (details, callback) => {
            callback({
              responseHeaders: {
                ...details.responseHeaders,
                'Content-Security-Policy': [getCspHeader(true)],
                'X-Content-Type-Options': ['nosniff']
              }
            });
          }
        );
      }

      // 4. Complete database initialization & verified migrations BEFORE registering IPC handlers
      await initializeDatabase();

      // 5. Register hardened IPC handlers
      registerIpcHandlers();

      // 6. Create sandboxed main window
      createWindow();

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
      });

      app.on('will-quit', () => {
        invalidateAllSessions();
        clearAllExports();
        closeDatabase();
        logInfo('Application closing');
      });

      app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') app.quit();
      });
    } catch (error) {
      console.error('Failed to initialize application:', error);
      dialog.showErrorBox(
        'SAFISH PLUS POS — Startup Error',
        'The application could not start because the database or configuration failed to initialize. Please check the application logs or contact support.'
      );
      app.quit();
    }
  });
}

process.on('uncaughtException', (error) => {
  try {
    const { logError } = require('./logger');
    logError('Uncaught exception', error);
  } catch {
    /* logger not yet initialized */
  }
  console.error('Uncaught exception:', error);
});

process.on('unhandledRejection', (reason) => {
  try {
    const { logError } = require('./logger');
    logError('Unhandled rejection', { reason: String(reason ?? '') });
  } catch {
    /* logger not yet initialized */
  }
  console.error('Unhandled rejection:', reason);
});

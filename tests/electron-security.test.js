const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {
  getCspHeader,
  resolveProtocolFilePath,
  createProtocolResponse
} = require('../src/main/app-protocol');
const {
  isTrustedAppUrl,
  verifyIpcSender,
  setTrustedMainWindow,
  clearTrustedMainWindow
} = require('../src/main/ipc-security');
const { generateReceiptHtml } = require('../src/main/receipt-template');
const { ERROR_CODES } = require('../src/shared/validation/index.mjs');

describe('Electron security boundaries, custom protocol, CSP & sandboxed preload', () => {
  let tmpDist;

  beforeEach(() => {
    tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'safish-dist-'));
    fs.writeFileSync(path.join(tmpDist, 'index.html'), '<!doctype html><html></html>', 'utf8');
    fs.mkdirSync(path.join(tmpDist, 'assets'));
    fs.writeFileSync(path.join(tmpDist, 'assets', 'app.js'), 'console.log(1);', 'utf8');
  });

  afterEach(() => {
    clearTrustedMainWindow();
    fs.rmSync(tmpDist, { recursive: true, force: true });
  });

  it('serves only verified files inside dist via app://safish/ and blocks traversal, symlinks & file://', () => {
    const idx = resolveProtocolFilePath('app://safish/', tmpDist);
    assert.equal(idx.ok, true);
    assert.equal(idx.contentType, 'text/html; charset=utf-8');

    const resp = createProtocolResponse('app://safish/index.html', tmpDist);
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get('content-security-policy'), getCspHeader(false));
    assert.equal(resp.headers.get('x-content-type-options'), 'nosniff');

    // Reject wrong host, file://, traversal, and symlink escape
    assert.equal(resolveProtocolFilePath('app://evil/index.html', tmpDist).ok, false);
    assert.equal(resolveProtocolFilePath('file:///etc/passwd', tmpDist).ok, false);
    assert.equal(resolveProtocolFilePath('app://safish/../package.json', tmpDist).ok, false);
    assert.equal(resolveProtocolFilePath('app://safish/%2e%2e/package.json', tmpDist).ok, false);

    const outside = path.join(os.tmpdir(), `outside-${Date.now()}.js`);
    fs.writeFileSync(outside, 'secret', 'utf8');
    try {
      fs.symlinkSync(outside, path.join(tmpDist, 'assets', 'escape.js'));
      assert.equal(resolveProtocolFilePath('app://safish/assets/escape.js', tmpDist).ok, false);
    } finally {
      fs.rmSync(outside, { force: true });
    }
  });

  it('keeps dev CSP strictly isolated from production CSP', () => {
    const prod = getCspHeader(false);
    const dev = getCspHeader(true);
    assert.equal(prod.includes('localhost'), false);
    assert.equal(prod.includes("script-src 'self'"), true);
    assert.equal(prod.includes("script-src 'self' 'unsafe-inline'"), false);
    assert.equal(prod.includes("connect-src 'none'"), true);
    assert.equal(prod.includes("frame-ancestors 'none'"), true);
    assert.equal(dev.includes('ws://localhost:5173'), true);
  });

  it('enforces exact IPC sender frame, webContents id, and trusted origin (rejecting file:// and subframes)', () => {
    assert.equal(isTrustedAppUrl('app://safish/index.html', false), true);
    assert.equal(isTrustedAppUrl('file:///app/index.html', false), false);
    assert.equal(isTrustedAppUrl('https://evil.example/', false), false);
    assert.equal(isTrustedAppUrl('http://localhost:5173/', false), false);
    assert.equal(isTrustedAppUrl('http://localhost:5173/', true), true);

    const mainFrame = { url: 'app://safish/index.html', parent: null };
    setTrustedMainWindow({
      isDestroyed: () => false,
      webContents: { id: 7, mainFrame }
    });

    assert.equal(
      verifyIpcSender({ sender: { id: 7 }, senderFrame: mainFrame }, { isDev: false }).success,
      true
    );

    // Wrong webContents (e.g. hidden receipt window id 8)
    assert.equal(
      verifyIpcSender({ sender: { id: 8 }, senderFrame: mainFrame }, { isDev: false }).code,
      ERROR_CODES.UNAUTHORIZED_SENDER
    );

    // Subframe rejected
    const subframe = { url: 'app://safish/index.html', parent: mainFrame };
    assert.equal(
      verifyIpcSender({ sender: { id: 7 }, senderFrame: subframe }, { isDev: false }).code,
      ERROR_CODES.UNAUTHORIZED_SENDER
    );

    // Cross-origin navigation replaces webContents.mainFrame -> live comparison accepts new mainFrame
    const navWebContents = { id: 7, mainFrame: { url: 'about:blank', parent: null } };
    setTrustedMainWindow({ isDestroyed: () => false, webContents: navWebContents });
    const loadedMainFrame = { url: 'app://safish/index.html', parent: null };
    navWebContents.mainFrame = loadedMainFrame;
    assert.equal(
      verifyIpcSender({ sender: { id: 7 }, senderFrame: loadedMainFrame }, { isDev: false })
        .success,
      true
    );

    // file:// URL rejected
    const fileFrame = { url: 'file:///index.html', parent: null };
    assert.equal(
      verifyIpcSender({ sender: { id: 7 }, senderFrame: fileFrame }, { isDev: false }).code,
      ERROR_CODES.UNAUTHORIZED_SENDER
    );
  });

  it('executes preload.js in a strict sandboxed runtime with ONLY electron contextBridge/ipcRenderer', () => {
    const preloadSource = fs.readFileSync(path.join(__dirname, '../src/main/preload.js'), 'utf8');
    let exposedName = null;
    let exposedApi = null;
    const invokedChannels = [];

    const sandboxRequire = (mod) => {
      if (mod !== 'electron') {
        throw new Error(`Disallowed Node require in sandboxed preload: ${mod}`);
      }
      return {
        contextBridge: {
          exposeInMainWorld(name, api) {
            exposedName = name;
            exposedApi = api;
          }
        },
        ipcRenderer: {
          invoke(channel, ...args) {
            invokedChannels.push({ channel, args });
            return Promise.resolve({ success: true });
          }
        }
      };
    };

    vm.runInNewContext(preloadSource, { require: sandboxRequire, module: {}, exports: {} });

    assert.equal(exposedName, 'electron');
    assert.equal(typeof exposedApi, 'object');
    // Must not expose generic invoke or ipcRenderer
    assert.equal(Object.hasOwn(exposedApi, 'invoke'), false);
    assert.equal(Object.hasOwn(exposedApi, 'ipcRenderer'), false);
    assert.equal(Object.hasOwn(exposedApi, 'send'), false);

    // Every exposed member must be a function bound to an explicit channel
    for (const [key, fn] of Object.entries(exposedApi)) {
      assert.equal(typeof fn, 'function', `expected ${key} to be a function`);
    }

    exposedApi.verifyInventoryPin('482917');
    assert.deepEqual(invokedChannels[0], { channel: 'inventory-pin-verify', args: ['482917'] });
  });

  it('verifies main BrowserWindow security settings and receipt HTML CSP + escaping', () => {
    const indexSrc = fs.readFileSync(path.join(__dirname, '../src/main/index.js'), 'utf8');
    assert.equal(indexSrc.includes('sandbox: true'), true);
    assert.equal(indexSrc.includes('nodeIntegration: false'), true);
    assert.equal(indexSrc.includes('contextIsolation: true'), true);
    assert.equal(indexSrc.includes('webSecurity: true'), true);
    assert.equal(indexSrc.includes('await initializeDatabase()'), true);

    const html = generateReceiptHtml(
      {
        invoice_number: 'INV-<script>alert(1)</script>',
        created_at: '2026-06-16 08:00:00',
        total_amount: 500,
        discount: 0,
        is_online_payment: 0
      },
      [
        {
          fish_id: 1,
          fish_name: '<img src=x onerror=alert(1)>',
          quantity: 1,
          unit_price: 500,
          total_amount: 500
        }
      ],
      { name: '<b>Shop</b>', address: '', phone: '', paymentMethods: [] },
      { paperWidth: 80, printableWidth: 70 }
    );
    assert.equal(html.includes('Content-Security-Policy'), true);
    assert.equal(html.includes('<script>'), false);
    assert.equal(html.includes('<img src=x'), false);
    assert.equal(html.includes('&lt;script&gt;'), true);
  });

  it('resolves ASAR-unpacked CSV worker path, includes icon/asarUnpack in builder config, enforces single-instance lock, and avoids remote CSS font imports', () => {
    const { resolveCsvWorkerPath } = require('../src/main/ipc-handlers');

    const devDir = path.join('C:', 'repo', 'src', 'main');
    assert.equal(
      resolveCsvWorkerPath(devDir),
      path.join(devDir, 'workers', 'export-worker.js')
    );

    const asarDir = path.join('C:', 'app', 'resources', 'app.asar', 'src', 'main');
    assert.equal(
      resolveCsvWorkerPath(asarDir),
      path.join('C:', 'app', 'resources', 'app.asar.unpacked', 'src', 'main', 'workers', 'export-worker.js')
    );

    const builderYml = fs.readFileSync(path.join(__dirname, '../electron-builder.yml'), 'utf8');
    assert.equal(builderYml.includes('resources/icon.png'), true);
    assert.equal(builderYml.includes('src/main/workers/**/*'), true);
    assert.equal(builderYml.includes('src/shared/validation/**/*'), true);

    const indexSrc = fs.readFileSync(path.join(__dirname, '../src/main/index.js'), 'utf8');
    assert.equal(indexSrc.includes('requestSingleInstanceLock'), true);
    assert.equal(indexSrc.includes('showErrorBox'), true);

    const indexCss = fs.readFileSync(
      path.join(__dirname, '../src/renderer/src/styles/index.css'),
      'utf8'
    );
    assert.equal(indexCss.includes('fonts.googleapis.com'), false);
  });
});

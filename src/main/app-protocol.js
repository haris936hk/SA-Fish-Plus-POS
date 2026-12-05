// Custom privileged `app://safish/` production protocol resolver and CSP header policy.
// Prevents trusting arbitrary `file://` URLs and enforces real HTTP CSP headers in production.

const fs = require('node:fs');
const path = require('node:path');

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
});

function getCspHeader(isDev = process.env.NODE_ENV === 'development') {
  if (isDev) {
    return [
      "default-src 'self' http://localhost:5173",
      "script-src 'self' 'unsafe-inline' http://localhost:5173",
      "style-src 'self' 'unsafe-inline' http://localhost:5173",
      "img-src 'self' data: http://localhost:5173",
      "font-src 'self' data: http://localhost:5173",
      "connect-src 'self' http://localhost:5173 ws://localhost:5173",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'"
    ].join('; ');
  }

  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}

function resolveProtocolFilePath(requestUrl, distRoot) {
  let parsed;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return { ok: false, status: 400 };
  }

  if (parsed.protocol !== 'app:' || parsed.hostname !== 'safish') {
    return { ok: false, status: 403 };
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(parsed.pathname || '/');
  } catch {
    return { ok: false, status: 400 };
  }

  if (decodedPath.includes('\u0000') || decodedPath.includes('\\')) {
    return { ok: false, status: 400 };
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  if (!relativePath || relativePath.split('/').includes('..')) {
    return { ok: false, status: 403 };
  }

  let canonicalRoot;
  try {
    canonicalRoot = fs.realpathSync(distRoot);
  } catch {
    return { ok: false, status: 500 };
  }

  const candidate = path.resolve(canonicalRoot, relativePath);
  const rootWithSep = canonicalRoot.endsWith(path.sep)
    ? canonicalRoot
    : `${canonicalRoot}${path.sep}`;
  if (candidate !== canonicalRoot && !candidate.startsWith(rootWithSep)) {
    return { ok: false, status: 403 };
  }

  let stat;
  try {
    stat = fs.lstatSync(candidate);
  } catch {
    return { ok: false, status: 404 };
  }

  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { ok: false, status: 403 };
  }

  let canonicalFile;
  try {
    canonicalFile = fs.realpathSync(candidate);
  } catch {
    return { ok: false, status: 404 };
  }

  if (!canonicalFile.startsWith(rootWithSep)) {
    return { ok: false, status: 403 };
  }

  const ext = path.extname(canonicalFile).toLowerCase();
  const contentType = MIME_TYPES[ext];
  if (!contentType) {
    return { ok: false, status: 403 };
  }

  return { ok: true, filePath: canonicalFile, contentType };
}

function createProtocolResponse(requestUrl, distRoot) {
  const resolved = resolveProtocolFilePath(requestUrl, distRoot);
  if (!resolved.ok) {
    return new Response('Forbidden', {
      status: resolved.status,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }

  const body = fs.readFileSync(resolved.filePath);
  const headers = {
    'Content-Type': resolved.contentType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  };
  if (resolved.contentType.startsWith('text/html')) {
    headers['Content-Security-Policy'] = getCspHeader(false);
  }

  return new Response(body, { status: 200, headers });
}

module.exports = {
  getCspHeader,
  resolveProtocolFilePath,
  createProtocolResponse
};

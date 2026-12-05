# SA-Fish-Plus-POS — Full-Stack Input Validation, Sanitization, Data Integrity & Security Overhaul Plan (Revised)

> [!NOTE]
> This finalized plan incorporates all 14 mandatory review amendments and baseline environment checks. Every architectural decision is resolved unambiguously and ready for phased execution on branch `feat/validation-security-overhaul`.

---

## 0. Recorded Baseline Snapshot

Measured prior to modifying any source files:
- **Runtime environment**: Node.js `v26.13.1` (ABI 147), Electron `40.0.0` (Node `24.11.1`, ABI 143). Both `node` and `ELECTRON_RUN_AS_NODE=1 electron` successfully load `better-sqlite3`.
- **Benchmarked `crypto.scrypt` cost on host hardware**:
  - `N=16384, r=8, p=1`: ~61 ms
  - `N=32768, r=8, p=1`: ~119 ms *(selected OWASP-aligned default)*
  - `N=65536, r=8, p=1`: ~240 ms
- **Git baseline**: `main` at `ccb4656` with pre-existing uncommitted user changes (thermal receipt printing feature across `src/main/receipt-*.js`, `src/shared/fish-transliterations.json`, `Reports.jsx`, `Sales.jsx`, `en.json`, `ur.json`, etc.). These will be preserved intact as a baseline checkpoint commit on the new feature branch `feat/validation-security-overhaul` (leaving `main` untouched and excluding runtime WAL/SHM files).
- **Baseline lint (`npm run lint`)**: `src/` has **0 errors**; `scripts/seed-data.js` has 33 pre-existing Prettier errors (untouched unless in scope).
- **Baseline build (`npm run build:renderer`)**: Succeeds cleanly via Vite `7.3.1` in ~10.6s.
- **Development DB inspection (`database/fish.db`, read-only)**: 20 fish (all `unit_type = 'kg'`), 7 suppliers (mobiles formatted like `'0300-5123456'`), 88 restock batches, 303 invoices, 599 sales, **0 FK violations** (`PRAGMA foreign_key_check`), **0 FIFO balance mismatches**.

---

## 1. Complete Codebase Audit & Identified Issues

### 1.1 Validation & Idempotency Defects
| Severity | Location | Finding |
| --- | --- | --- |
| **High** | [validation.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/validation.js#L87-L92), [L143-L149](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/validation.js#L143-L149) | **Broken config lookup**: Checks `configData.data ? configData.data.validation : ...`, whereas `getConfig()` returns `{ validation, ... }` directly. Configured bounds are silently ignored. |
| **High** | [validation.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/validation.js#L26-L38) | **Calendar date rollover**: `new Date('2026-02-31T00:00:00')` rolls over to March 3 instead of rejecting invalid dates and non-leap-year Feb 29. |
| **High** | [validation.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/validation.js#L48-L60) | **Loose numeric parsing**: `parseFloat` accepts `'12abc'`, `Infinity`, and coercible arrays/objects; no precision checks. |
| **High** | [validation.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/validation.js#L70-L130) | **Missing type/null guards**: Non-string or null payloads throw `TypeError`; string length checked prior to trimming. |
| **High** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L564-L641) | **Unvalidated & non-atomic `restock-fish`**: No `supplierId` validation/existence check, no finite/config bounds, no DB transaction wrapping `UPDATE` + `INSERT`, no idempotency protection. |
| **High** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L707-L857) | **`record-transaction` integrity & idempotency gaps**: No idempotency key enforcement; no `validateId` on `fish_id`; allows duplicate `fish_id` rows bypassing pre-check; stock check outside DB transaction (TOCTOU); no `discount <= subtotal` check; floating-point arithmetic drift; post-commit log/activity error could report committed sale as failed. |
| **Medium** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L215-L337), [L985-L1603](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L985-L1603) | **Silent coercion/clamping on read/report/export handlers**: Invalid `page`, `pageSize`, `filter`, `period` are silently clamped or replaced; `export-csv` fails to validate `date` and `filter` before DB query and filename interpolation. |
| **Medium** | [receipt-printing.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/receipt-printing.js#L119-L176) | **Receipt handler edge cases**: `print-receipt` touches `printingInvoices` Set before validating `invoiceId`; `save-receipt-printer` does not reject unknown keys or control chars. |

### 1.2 Sanitization, Output & Logging Defects
| Severity | Location | Finding |
| --- | --- | --- |
| **Critical** | [export-worker.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/workers/export-worker.js#L11-L24) | **CSV formula injection**: Unneutralized `=`, `+`, `-`, `@`, `\t`, `\r` (including whitespace/control-obscured and full-width variants); unquoted headers; numeric cells coerced to quoted strings. |
| **High** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L280-L319) | **SQL `LIKE` wildcard injection**: Raw `%${query}%` without `ESCAPE '\'` and no query length cap. |
| **Medium** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L91-L1619), [logger.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/logger.js) | **Error & log hygiene**: Raw `error.message` (SQLite errors, filesystem paths) leaked to renderer; no log-injection or secret redaction in `logger.js`; `logSale()` called with a string instead of an object. |

### 1.3 Security & Authorization Defects
| Severity | Location | Finding |
| --- | --- | --- |
| **Critical** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L80-L93) | **Arbitrary file/executable execution via `open-file`**: Passes any renderer string directly to `shell.openPath()`. |
| **Critical** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L106-L114), [config.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/config.js#L66-L111) | **Unvalidated `update-config` & unsafe shallow merge**: Vulnerable to prototype pollution, unknown keys, modification of system-managed keys, and silent overwrite of corrupt config files. |
| **Critical** | [Inventory.jsx](file:///home/hk/Projects/SA-Fish-Plus-POS/src/renderer/src/components/Inventory.jsx#L65-L68), [L143-L146](file:///home/hk/Projects/SA-Fish-Plus-POS/src/renderer/src/components/Inventory.jsx#L143-L146) | **Hardcoded client-side PIN (`'1234'`) & zero IPC auth**: Inventory endpoints have no main-process authorization; `loadInventory(1)` even executes before PIN entry. |
| **High** | [index.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/index.js#L38-L44), [index.html](file:///home/hk/Projects/SA-Fish-Plus-POS/src/renderer/index.html) | **Electron hardening gaps**: `sandbox: false`; no IPC sender/frame/origin verification; no custom protocol or strict CSP; no `will-navigate`, `setWindowOpenHandler`, or permission denials. |

### 1.4 Database & Reporting Defects
| Severity | Location | Finding |
| --- | --- | --- |
| **Critical** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L502-L506) vs [database.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/database.js#L49-L56) | **Broken `update-supplier` SQL**: References nonexistent `suppliers.updated_at` column. |
| **High** | [database.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/database.js#L25-L34) | **Foreign keys disabled**: `PRAGMA foreign_keys = ON` is never set. |
| **High** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L644-L683) | **`delete-fish` misses `restock_history` check**: Enabling FKs causes unhandled FK failure when deleting restocked-but-unsold fish. |
| **Medium** | [ipc-handlers.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/ipc-handlers.js#L135-L1586) | **Timezone/date boundary drift**: Dashboard and rolling periods mix UTC `date('now', ...)` with `'localtime'` queries and OS timezone assumptions. |

---

## 2. Agreed Architectural Decisions & Security Boundaries

```mermaid
flowchart LR
  subgraph Renderer["Sandboxed Renderer (React + Mantine, ESM)"]
    Forms["Forms & Views (EN / UR RTL)"]
    ErrHelper["Shared Error Translator"]
    SharedR["src/shared/validation/*"]
  end

  subgraph Preload["Sandboxed Preload (contextIsolation + sandbox: true)"]
    Bridge["Explicit contextBridge API (No Generic Invoke)"]
  end

  subgraph Main["Main Process (CommonJS, Authoritative)"]
    OriginGuard["Sender Frame + WebContents + Exact App URL Guard"]
    AuthGuard["Inventory PIN Session Guard (Idle + Absolute TTL)"]
    SharedM["src/shared/validation/*"]
    MainOps["Fixed-Point Calc, Idempotency, Config & File Allowlist"]
    SQLite["SQLite (PRAGMA foreign_keys=ON, Versioned Migrations, Atomic Txns)"]
  end

  Forms --> SharedR
  Forms --> Bridge
  Bridge --> OriginGuard
  OriginGuard --> AuthGuard
  AuthGuard --> SharedM
  SharedM --> MainOps
  MainOps --> SQLite
  MainOps -. "Serializable Structured Error Envelope" .-> ErrHelper
```

- **Zero-dependency shared core** (`src/shared/validation/`): Pure JavaScript modules imported by both Node/Electron main (CommonJS) and Vite renderer (ESM), tested via portable `node:test`.
- **Authoritative main process**: Every write, calculation, authorization, idempotency check, and file/config guard is enforced in the main process.
- **Explicit business timezone**: `Asia/Karachi` (UTC+05:00) for all business-day boundaries and reporting periods.
- **Non-destructive migrations & data preservation**: Backup-before-migrate via SQLite's backup API, versioned transactional migrations, never deleting historical business records to satisfy constraints.

---

## 3. Centralized Validation, Normalization & Precision Architecture

### 3.1 Module Layout (`src/shared/validation/`)
- `error-codes.js`: Canonical codes across categories (`validation`, `business`, `auth`, `permission`, `security`, `config`, `receipt`, `operational`, `internal`) with English fallback templates.
- `errors.js`: Deterministic builders for serializable `{ success: false, error, code, category, params, fieldErrors }` envelopes supporting nested paths (`items[0].quantity`, `shop.name`, `validation.minPrice`) and multi-issue reporting.
- `normalize.js`: Ordered, deterministic, idempotent Unicode normalization and contextual output-encoding helpers (strictly separated responsibilities):
  1. `normalizeText(value, { multiline, collapseSpaces })`:
     - Rejects non-strings and lone UTF-16 surrogates (`VALIDATION.INVALID_UNICODE`).
     - Normalizes `\r\n` and `\r` to `\n` first.
     - On single-line fields, converts `\t` and `\n` to `' '` **before** control-character removal so words never concatenate.
     - Strips prohibited C0/C1 control characters (`\u0000-\u0008`, `\u000B`, `\u000C`, `\u000E-\u001F`, `\u007F-\u009F`, plus `\n` on single-line) and unsafe bidi controls (`\u202A-\u202E`, `\u2066-\u2069`, `\u061C`). Preserves `\n` in multiline fields and preserves Urdu/Arabic script, diacritics, ZWNJ (`\u200C`), and ZWJ (`\u200D`).
     - Applies Unicode `NFC` normalization.
     - Trims leading/trailing Unicode whitespace (`^\p{White_Space}+|\p{White_Space}+$`). Collapses repeated horizontal whitespace (`[\p{Zs}\t]+` → `' '`) in single-line fields and per line in multiline fields while preserving meaningful line breaks.
  2. `codePointLength(str)`: Counts **Unicode code points** (`Array.from(str).length`) consistently across renderer and main process; never silently truncates.
  3. `convertUnicodeDigits(str)`: Maps Urdu (`۰-۹`) and Arabic-Indic (`٠-٩`) digits to ASCII `0-9`.
  4. `normalizePhone(value)`: Accepts formatted inputs up to 25 code points (ASCII/Urdu/Arabic-Indic digits, optional single leading `+`, spaces, hyphens, balanced parentheses); rejects letters/misplaced `+`/unbalanced parens; requires 8–15 digits; stores canonical compact TEXT (`+923008501724` or `03008501724`), preserving leading zeros without auto-inferring country codes.
  5. `escapeSqlLike(str)`: Escapes `\`, `%`, `_` for parameterized `LIKE ? ESCAPE '\'`.
  6. `formatCsvCell(value, { numeric })`:
     - Trusted numeric columns (`numeric: true` and finite number) are emitted as clean numeric literals (preserving spreadsheet numeric formatting).
     - Text cells inspect the value for leading `\t`, `\r`, `\n` **before** whitespace stripping, AND inspect the first non-whitespace/non-control character for `=`, `+`, `-`, `@`, and full-width equivalents (`＝`, `＋`, `－`, `＠`). Any trigger prefixes `'` before RFC 4180 double-quote escaping (`"` → `""`). Headers are always quoted and escaped.
- `precision.js`: Authoritative fixed-point financial & quantity arithmetic:
  - **Currency unit**: integer **paisa** (`1 PKR = 100 paisa`, max 2 decimal places).
  - **Weight units (`kg`, `gram`)**: `kg` uses integer **grams / milli-kg** (`scale = 1000`, max 3 decimal places); `gram` uses integer whole grams (`scale = 1`, `0` decimal places).
  - **Discrete units (`piece`, `dozen`)**: integer whole units (`scale = 1`, `0` decimal places — fractional values rejected!).
  - **Strict precision validation**: Rejects inputs exceeding allowed decimal places (e.g., `100.123` PKR, `1.2345` kg, `1.5` pieces) with `VALIDATION.INVALID_PRECISION` rather than silently rounding user input.
  - **Deterministic rounding**: Half-away-from-zero integer division (`roundDivHalfAwayFromZero`) for derived line totals (`qtyMilli * pricePaisa / 1000`), FIFO batch costs, and WAC (`roundDiv` to integer paisa).
  - **Overflow & aggregate caps**: Max single line/invoice total `100,000,000` PKR (`10_000_000_000` paisa, safely within `Number.MAX_SAFE_INTEGER`); `0 <= discountPaisa <= subtotalPaisa`; invoice profit = `sum(lineProfitPaisa) - discountPaisa`.
  - **Dynamic selling price policy**: Fish inventory has no fixed `selling_price` column (dynamic market pricing per sale is core business behavior). Main process validates each item's `selling_price` strictly against `[config.validation.minPrice, config.validation.maxPrice]` and 2-decimal paisa precision, and computes all line totals, subtotal, discount cap, FIFO cost, profit, and invoice total authoritatively (never trusting renderer-computed totals).
- `primitives.js`: Strict finite numbers, positive safe integer IDs, strict calendar dates (leap-year and round-trip calendar validated, future-date check against `Asia/Karachi`), plain-object depth (≤ 6) & prototype-pollution guard (`__proto__`, `constructor`, `prototype`), idempotency `requestId` validator (8–128 URL-safe ASCII chars).
- `config-schema.js`: Split renderer-editable vs. main-process-managed schema with hard invariant ceilings/floors and cross-field validation.
- `schemas.js`: Domain schemas for Fish, Supplier, Restock, Sales Transaction, Read/Search/Report/Analytics/Export, Receipt Printer, and Inventory PIN / Recovery Key (6–12 digits, weak-PIN rejection).
- `timezone.js`: Authoritative `Asia/Karachi` (UTC+05:00) business-date & rolling-period UTC boundary calculations.

---

## 4. Authorization & Data Exposure Matrix

| Sensitivity Tier | IPC Channels | Auth Policy & Data Exposure |
| --- | --- | --- |
| **Public / Auth Lifecycle** | `inventory-auth-status`, `inventory-pin-setup`, `inventory-pin-verify`, `inventory-pin-recover`, `inventory-pin-lock` | No session required; zero secrets returned; rate-limited with concurrency serialization. |
| **Public Config & POS Operations** | `get-config` (public subset only), `get-fish-list` (minimal selling fields: `id, name, quantity, unit_type, purchase_price`), `check-stock`, `record-transaction`, `get-today-sales`, `get-dashboard-stats`, `get-low-stock-items`, `get-recent-activity`, `get-suppliers` (read-only), `get-daily-report`, `export-csv` (`type === 'daily'`), `open-file` (caller's session exports only), `get-receipt-printers`, `save-receipt-printer`, `print-receipt`, `save-receipt-pdf` | Accessible to ordinary POS cashiers without PIN friction. `get-config` never returns internal/security fields. `get-fish-list` strips timestamps/batch/supplier metadata while retaining `purchase_price` (displayed as `APP` in `Sales.jsx` for dynamic pricing floor). |
| **Protected — Inventory & Supplier Mutations** | `get-all-fish`, `search-fish`, `add-fish`, `update-fish`, `delete-fish`, `restock-fish`, `add-supplier`, `update-supplier`, `delete-supplier` | Requires active, unexpired Inventory PIN session for `event.sender.id`. Validated before DB transaction begins (synchronous atomic SQLite transaction prevents mid-operation expiry partial writes). |
| **Protected — Sensitive Reports, Analytics & System Settings** | `get-inventory-report`, `get-supplier-report`, `get-sales-report`, `get-product-performance`, `get-sales-trends`, `export-csv` (`inventory`, `supplier`, `lifetime`, `performance`), `update-config`, `inventory-pin-change` | Requires active Inventory PIN session. Protects wholesale spend, multi-month profit history, supplier pricing, and editable shop/validation configuration from unauthorized access. |

---

## 5. Sales & Restock Idempotency

- **Database table (`idempotency_keys`, Migration v2)**:
  ```sql
  CREATE TABLE IF NOT EXISTS idempotency_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    operation TEXT NOT NULL,
    request_key TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    response_json TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(operation, request_key)
  );
  ```
- **Enforcement flow (`record-transaction` and `restock-fish`)**:
  1. Renderer generates a unique `requestId` (`crypto.randomUUID()`) per distinct checkout or restock action and preserves it across retries of the same submission (clearing it only after success or cart/form edits).
  2. Main process validates `requestId` (optional only for legacy direct IPC compatibility; when provided, strictly validated as 8–128 chars `[A-Za-z0-9._:-]`) and computes a deterministic SHA-256 hash of the canonical normalized payload.
  3. Inside the **same atomic `db.transaction()`**:
     - Lookup `(operation, request_key)`.
     - If found with identical `payload_hash` → immediately return the original stored `{ success: true, data }` response (no duplicate invoice, no double stock deduction, no double restock!).
     - If found with a **different** `payload_hash` → reject with `VALIDATION.IDEMPOTENCY_CONFLICT` (`409`-style conflict).
     - Otherwise execute the business write (stock/FIFO checks, invoice/sales or restock updates) and insert `(operation, request_key, payload_hash, response_json)` before commit.
  4. **Post-commit resilience**: Activity logging, file logging, receipt printing, and renderer notifications run **after** the DB transaction commits inside isolated `try/catch` blocks so post-commit side-effect failures NEVER cause a committed transaction to be reported as failed.

---

## 6. Inventory Authentication Hardening (`src/main/inventory-auth.js`)

- **Credential store**: Dedicated `inventory-auth.json` in `app.getPath('userData')` (repo root in dev, gitignored), written atomically with `0o600` POSIX mode (per-user `%APPDATA%` on Windows). Never stored in `config.json` or `fish.db`.
- **PIN policy**: 6–12 digits (Urdu/Arabic-Indic numerals normalized to ASCII); rejects weak PINs (all same digit, ascending/descending sequences, repeating 2–3 digit patterns, common weak PINs); zero hardcoded defaults.
- **Cryptography**: Async `crypto.scrypt` with versioned metadata (`version: 1`, `N=32768, r=8, p=1, keylen=64, maxmem=64*1024*1024`), 16-byte CSPRNG salt, `crypto.timingSafeEqual`. Recovery key generated from 16 bytes (128 bits) of `crypto.randomBytes`, displayed once as `XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX` (Crockford Base32), stored only as salted scrypt hash.
- **Concurrency & Rate Limiting**: Single-lane async auth queue prevents concurrent requests from bypassing attempt counters or saturating CPU/memory. Independent persisted counters/lockouts for PIN verification (5 failures → 5m / 15m / 30m) and recovery verification (5 failures → 15m / 60m / 24h).
- **Corruption safety**: Distinguishes `ENOENT` (clean first-time setup) from unreadable/corrupt/schema-invalid `inventory-auth.json` (`AUTH.CREDENTIAL_STORE_CORRUPTED`). Never silently resets or permits unauthorized setup when corrupted.
- **Sessions**: In-memory per `webContents.id`, **15-minute idle expiration** AND **2-hour absolute lifetime**; immediately invalidated on PIN change, recovery, manual lock, window close, or navigation.
- **Security boundary note**: Documented explicitly in code and README/plan that local PIN authentication is an application-level access control for shared POS terminals, not protection against an OS administrator or full physical disk access.

---

## 7. Electron Security Hardening

- **Custom Production Protocol (`app://safish/`)**:
  - Register `app` as a privileged standard secure scheme via `protocol.registerSchemesAsPrivileged` before `app.whenReady()`.
  - `protocol.handle('app', ...)` serves ONLY canonicalized files strictly inside `src/renderer/dist/` (rejecting path traversal, symlinks outside `dist/`, and unknown hosts) with genuine HTTP `Content-Security-Policy` headers (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`).
  - `file://` is **never** trusted as an application origin.
  - Dev mode loads `http://localhost:5173` with dev-only CSP headers strictly isolated to `process.env.NODE_ENV === 'development'` (allowing Vite HMR `ws://localhost:5173` and React Refresh inline preamble).
- **Main `BrowserWindow` ([index.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/index.js))**:
  - `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `allowRunningInsecureContent: false`.
  - Register `mainWindow.webContents.id` with the IPC security guard.
- **Global WebContents Lockdown (`app.on('web-contents-created', ...)`)**:
  - `setWindowOpenHandler(() => ({ action: 'deny' }))` on every `webContents` (main + receipt windows).
  - `will-navigate` blocks all navigations outside the exact trusted app origin (`http://localhost:5173` in dev, `app://safish/` in prod; receipt windows allow only their initial `data:text/html` load).
  - Deny all browser permission requests (`setPermissionRequestHandler` / `setPermissionCheckHandler`).
- **IPC Sender Verification (`src/main/ipc-security.js`)**:
  - Verifies `event.sender.id === trustedMainWebContentsId`, `event.senderFrame === mainWindow.webContents.mainFrame` (rejects subframes), and exact trusted URL prefix (`http://localhost:5173/` in dev or `app://safish/` in prod).
  - Hidden receipt `BrowserWindow`s are never registered as trusted senders and have no preload script.
- **Receipt Window Verification ([receipt-printing.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/receipt-printing.js) & [receipt-template.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/receipt-template.js))**:
  - Keeps `sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true`.
  - Adds `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:;">` inside generated receipt HTML while verifying height measurement (`executeJavaScript`), printing, and PDF export still work cleanly.
- **Preload & Types**: Audit every method in [preload.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/main/preload.js) (zero generic `invoke`), sync [useElectron.js](file:///home/hk/Projects/SA-Fish-Plus-POS/src/renderer/src/hooks/useElectron.js) and [electron.d.ts](file:///home/hk/Projects/SA-Fish-Plus-POS/src/types/electron.d.ts), and add runtime sandboxed Electron verification tests.

---

## 8. Configuration & File Access Security

### 8.1 Configuration Lifecycle (`src/main/config.js`)
- **Renderer-editable keys** (allowed via `update-config`, requires Inventory PIN): `shop`, `validation`, `stock`, `receiptPrinter`, `unitTypes`, `dateFormat`.
- **Main-process-managed keys** (rejected with `CONFIG.READONLY_KEY` if sent to `update-config`): `window`, `backup`, `salesRetention`.
- **Payment account identifier (`shop.accountNumber`)**: Accepts 6–34 alphanumeric/space/hyphen characters (supporting Pakistani mobile wallets, bank account numbers, and IBANs), trimmed and normalized without forcing phone-number rules. `shop.phone` supports 1–3 comma-separated valid phone numbers.
- **Corrupt startup recovery**: If `config.json` contains malformed JSON or invalid values on startup, copy the corrupt file to `config.json.corrupt-<timestamp>.bak` for diagnostics, keep full safe defaults in memory without weakening any validation/security bounds, and log a structured warning (never silently overwriting the user's corrupt file). Missing optional sections in an otherwise valid `config.json` (like the current repo's `config.json` omitting `shop`/`receiptPrinter`) are safely defaulted without warning.
- **Resource & bound limits**: Object depth ≤ 6, max keys per object ≤ 50, max payment methods ≤ 20, `validation.minPrice >= 0.01`, `validation.maxPrice <= 10_000_000`, `validation.minQuantity >= 0.001`, `validation.maxQuantity <= 1_000_000`, `validation.maxNameLength` in `[10, 200]`, `window` width `[800..7680]` and height `[600..4320]`, max transaction items `100`, max `pageSize` `200`, max `page` `10_000`, max CSV export rows `100_000`.

### 8.2 Session Export Allowlist (`src/main/file-access.js`)
- Bounded `Map` (max **50** entries, LRU/FIFO eviction, **2-hour TTL**), bound to `senderId`, cleared on app quit.
- Stores `{ exportId, canonicalPath, extension, senderId, dev, ino, size, mtimeMs, createdAt }` upon successful write in `export-csv` or `save-receipt-pdf`.
- `open-file` accepts `exportId` (preferred, used by updated `Reports.jsx`) or canonical path matching an active entry for the caller's `senderId`.
- Immediately before `shell.openPath(entry.canonicalPath)`:
  - Rejects null bytes, URI schemes, relative paths.
  - Verifies via `fs.lstatSync` (rejecting symlinks, directories, non-regular files) + `fs.realpathSync` (platform-aware exact match without assuming macOS case-insensitivity) + file identity (`dev`/`ino` match when available on OS to detect file replacement!).
  - Checks native `shell.openPath` return value (`''` = success; non-empty OS error logged internally and returned as `OPERATIONAL.FILE_OPEN_FAILED`).
  - Explicitly documents the unavoidable kernel-level TOCTOU window between `stat` and OS shell launch.

---

## 9. Database Integrity, Foreign Keys & Versioned Migrations (`src/main/database.js`)

- **Async initialization**: `await initializeDatabase()` completes backup, migrations, and integrity checks **before** `registerIpcHandlers()` is called in `src/main/index.js`.
- **Foreign key enforcement**: `db.pragma('foreign_keys = ON')` executed immediately and verified (`=== 1`).
- **Pre-migration backup**: Whenever pending migrations exist on an existing non-empty database file, `await db.backup(backupPath)` creates `fish.db.pre-migration-v<current>-<timestamp>.bak` and verifies it by opening read-only and asserting `PRAGMA integrity_check` returns `'ok'` before running any DDL/DML migration.
- **Versioned, transactional, idempotent migrations (`PRAGMA user_version`)**:
  - **Migration v1**: Add `updated_at DATETIME` to `suppliers` (if absent) and backfill `updated_at = created_at` where NULL.
  - **Migration v2**: Create `idempotency_keys` table + unique index `(operation, request_key)` + `created_at` index.
  - **Migration v3**: Non-destructive phone normalization of existing `suppliers.mobile` rows (normalizes valid formatted numbers to canonical compact TEXT; preserves and logs any unparseable legacy values untouched) + non-destructive orphan cleanup ONLY for `restock_history.supplier_id` (sets dangling `supplier_id` to `NULL`, preserving historical restock records).
- **Post-migration integrity gate**: Run `PRAGMA foreign_key_check` and `PRAGMA quick_check` before and after migrations, plus audit normalized fish-name collisions (log diagnostics without merging/deleting any historical fish). If unresolved FK violations remain (e.g., orphaned `sales.fish_id` or `restock_history.fish_id`), set database state to **maintenance / read-only mode** (rejecting write IPCs with `INTERNAL.DATABASE_MAINTENANCE_REQUIRED`) rather than deleting historical records or operating unsafely.
- **FIFO reconciliation**: Verify and maintain `SUM(restock_history.remaining_quantity) === fish_inventory.quantity` in atomic `restock-fish` and `record-transaction` operations (using integer milli-units to eliminate float drift).
- **`delete-fish`**: Checks both `sales` and `restock_history` references inside a transaction before deletion, returning localized `BUSINESS.FISH_HAS_SALES` or `BUSINESS.FISH_HAS_RESTOCKS`.

---

## 10. Date & Reporting Consistency (`Asia/Karachi`)

- All business dates use **`Asia/Karachi` (UTC+05:00)** independently of the host OS timezone.
- Helper `src/shared/validation/timezone.js` computes:
  - `getBusinessToday(now = new Date())` → `'YYYY-MM-DD'` in `Asia/Karachi`.
  - `getBusinessDayUtcRange(dateStr)` → `{ startUtc, endUtc }` (`YYYY-MM-DD HH:MM:SS` UTC strings for `[date 00:00:00+05:00, nextDay 00:00:00+05:00)`).
  - `getRollingPeriodUtcRange(days, now)` → exact UTC `[startUtc, endUtc)` covering `days` business days inclusive of today (`week = 7`, `month = 30`, `year = 365`, `trends = 7|30|90|365`).
  - `getPreviousRollingPeriodUtcRange(days, now)` → immediately preceding `days` business days for period-over-period trend comparison.
- Applied identically across `get-dashboard-stats`, `get-today-sales`, `get-daily-report`, `get-sales-report`, `get-supplier-report`, `get-product-performance`, `get-sales-trends`, and `export-csv` (and `generateInvoiceNumber` uses `Asia/Karachi` business date!).
- Future dates relative to `getBusinessToday()` are rejected consistently on both `get-daily-report`, `export-csv('daily')`, and `Reports.jsx`.

---

## 11. Structured Errors, Log Sanitization & Localization

- **Serializable envelope**: `{ success: false, error, code, category, params?, fieldErrors? }` where `category` ∈ `['validation', 'business', 'auth', 'permission', 'security', 'config', 'receipt', 'operational', 'internal']`.
- **Log sanitization (`src/main/logger.js`)**: Recursively strips control characters/newlines from strings and redacts sensitive fields (`pin`, `currentPin`, `newPin`, `confirmPin`, `recoveryKey`, `hash`, `salt`, `password`, `token`, `secret`) before writing JSON log lines. Fixes `logSale()` call signature.
- **Renderer translation helper (`src/renderer/src/utils/errorMessages.js`)**: Translates any structured IPC failure or validation issue into the active language (EN or UR), maps nested `fieldErrors` cleanly to Mantine form errors, separates plain-text translations from JSX `<bdi dir="ltr">` rendering, and safely falls back for unknown codes or malformed responses.
- **Locale parity**: 100% key and `{{placeholder}}` parity between [en.json](file:///home/hk/Projects/SA-Fish-Plus-POS/src/renderer/src/locales/en.json) and [ur.json](file:///home/hk/Projects/SA-Fish-Plus-POS/src/renderer/src/locales/ur.json), enforced by automated tests.

---

## 12. Phased Implementation Roadmap & Verification

| Phase | Scope & Key Files | Verification Criteria |
| --- | --- | --- |
| **Phase 1 — Branch Checkpoint & Shared Core** | Create branch `feat/validation-security-overhaul` (preserving baseline working tree); add `src/shared/validation/{error-codes,errors,normalize,precision,primitives,timezone,config-schema,schemas,index}.js`, `scripts/run-tests.js`; update `package.json`, `eslint.config.mjs`. | Unit tests for normalization, phone, fixed-point precision, dates/timezone, CSV/LIKE sanitization, config & domain schemas pass under `node` and `ELECTRON_RUN_AS_NODE=1 electron`; `npm run lint` (on `src/` & `tests/`) and `npm run build:renderer` pass. |
| **Phase 2 — Config, File Access, Logger & Inventory PIN Auth** | Update `src/main/config.js`, `src/main/validation.js`, `src/main/logger.js`, `.gitignore`; add `src/main/file-access.js`, `src/main/inventory-auth.js`, `src/main/ipc-security.js`. | Automated security tests pass for config validation/corrupt preservation/prototype pollution, bounded session file allowlist/symlinks/replacement detection, OWASP scrypt PIN setup/weak-PIN rejection/rate limiting/concurrency/recovery/sessions/corruption handling, and log redaction. |
| **Phase 3 — Database Migrations, Hardened IPC, Exports & Receipts** | Update `src/main/database.js`, `src/main/ipc-handlers.js`, `src/main/workers/export-worker.js`, `src/main/receipt-printing.js`, `src/main/receipt-template.js`. | Integration tests with real SQLite + IPC handlers pass: backup-verified migrations, `PRAGMA foreign_keys = ON`, `update-supplier` regression, phone migration, atomic & idempotent `record-transaction` and `restock-fish`, concurrent sales/restocks, post-commit resilience, `Asia/Karachi` midnight/leap-year/OS-TZ reporting, CSV formula & numeric column preservation, strict read/pagination/export validation, authorization matrix enforcement. |
| **Phase 4 — Electron Hardening, Custom Protocol & Preload Sync** | Update `src/main/index.js`, `src/main/preload.js`, `src/renderer/index.html`, `src/types/electron.d.ts`, `src/renderer/src/hooks/useElectron.js`. | Static + runtime Electron security verification (sandboxed preload check, `app://` protocol handler, exact sender/frame guard, CSP headers, navigation/window-open/permission denials, receipt window isolation). |
| **Phase 5 — Renderer Alignment, PIN UI & EN/UR Localization** | Add `src/renderer/src/utils/errorMessages.js`, `src/renderer/src/hooks/useValidationConfig.js`, `src/renderer/src/components/InventoryPinGate.jsx`, `src/renderer/src/components/PinUnlockModal.jsx`; update `src/renderer/src/utils/validation.js`, `en.json`, `ur.json`, `Inventory.jsx`, `SupplierModal.jsx`, `Suppliers.jsx`, `Sales.jsx`, `Reports.jsx`, `Dashboard.jsx`, `ReceiptPrinterSettings.jsx`. | `errors-i18n.test.js` (100% EN/UR key & placeholder parity, RTL/fallback checks), full test suite + coverage report, `npm run lint`, `npm run build:renderer`. |
| **Phase 6 — Production Packaging & Final Verification** | Run `electron-builder` packaging check (verifying `src/shared/`, migrations, locales, preload, native modules inside package); verify final diff, commit history, and compile full implementation report. | Clean test suite with measured coverage, clean lint, clean renderer build, verified packaging output, honest documentation of any environment-specific runtime limits. |

---

## 13. Backward Compatibility, Rollback & Recovery Procedures

- **Intentional stricter behaviors documented**:
  - `restock-fish` now requires a valid existing `supplierId`.
  - Inventory endpoints, supplier mutations, sensitive reports/exports, and `update-config` now require an active main-process Inventory PIN session (minimum 6-digit PIN; hardcoded `'1234'` removed).
  - Read/report/pagination/export IPC handlers reject explicitly invalid arguments instead of silently clamping or defaulting (`undefined` still uses documented defaults).
  - `open-file` only opens session-authorized `.csv`/`.pdf` exports created by the app.
  - `update-config` rejects unknown keys, prototype-polluting keys, and main-process-managed keys (`window`, `backup`, `salesRetention`).
  - Unsupported decimal precision (e.g., >2 decimals for PKR, >3 decimals for kg, fractions for discrete units) is rejected instead of silently rounded.
- **Safe rollback & recovery**:
  - **Never** automatically overwrite a post-migration database with a pre-migration `.bak` file (which would discard subsequent sales/restocks).
  - Manual DB recovery: stop app, export any post-migration invoices/restocks first if needed, then inspect/restore `fish.db.pre-migration-*.bak`.
  - Config recovery: inspect preserved `config.json.corrupt-*.bak` and merge valid shop/printer fields into clean `config.json`.
  - Credential recovery: use the offline Recovery Key in-app; if `inventory-auth.json` is corrupted on disk, an OS administrator must manually inspect/remove `inventory-auth.json` with the app closed to re-trigger first-time PIN setup.

---

## 14. Acceptance Criteria & Completion Checklist

- [ ] Dedicated feature branch `feat/validation-security-overhaul` created with clean baseline checkpoint preserving pre-existing uncommitted user changes.
- [ ] Zero-dependency `src/shared/validation/` core operational in both Node/Electron main and Vite renderer builds.
- [ ] Sales (`record-transaction`) and restock (`restock-fish`) enforce main-process DB-backed idempotency, fixed-point integer precision, FIFO reconciliation, atomic transactions, and post-commit failure isolation.
- [ ] Explicit authorization matrix enforced in main process across Inventory, supplier mutations, sensitive reports/exports, and config updates while keeping ordinary POS sales frictionless.
- [ ] 6–12 digit Inventory PIN with weak-PIN rejection, OWASP-aligned async `scrypt` (`N=32768`), 128-bit recovery key, versioned credential store, independent serialized rate limiting, corruption detection, and idle + absolute session expiration.
- [ ] Electron hardened with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, custom `app://` production protocol, exact sender/frame/URL validation, strict production CSP, navigation/window/permission lockdown, and receipt window isolation.
- [ ] Config split between editable vs. system-managed keys, corrupt-file preservation, prototype-pollution protection, and resource limits.
- [ ] `open-file` bound to session-scoped, bounded, expiring allowlist with opaque `exportId`, symlink/file-identity verification, and validated `shell.openPath` handling.
- [ ] Ordered Unicode NFC normalization, code-point length enforcement, SQL `LIKE` escaping, HTML escaping, and spreadsheet-safe CSV formula neutralization (preserving numeric columns).
- [ ] Async backup-verified versioned DB migrations, `PRAGMA foreign_keys = ON`, `update-supplier` bug fixed, `delete-fish` restock guard added, non-destructive phone normalization, and maintenance-mode fallback for unresolvable orphans.
- [ ] Authoritative `Asia/Karachi` timezone boundaries applied consistently across dashboard, reports, analytics, invoice numbering, and CSV exports.
- [ ] Standardized serializable EN/UR error envelopes, log redaction, inline field errors, PIN setup/unlock/change/recovery UI, and 100% EN/UR key & placeholder parity.
- [ ] Portable automated test suite (`node:test`) with measured coverage passing across unit, integration, concurrency, security, migration, and i18n suites; `npm run lint`, `npm run build:renderer`, and `electron-builder` packaging verified.

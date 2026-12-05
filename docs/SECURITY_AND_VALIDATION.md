# SA-Fish-Plus-POS — Validation, Data Integrity & Security Architecture

This document records the authoritative architecture, security boundaries, financial precision policy, and operational contracts implemented in the full-stack validation and security overhaul (`feat/validation-security-overhaul`).

---

## 1. Centralized Validation & Sanitization Architecture

All shared validation, normalization, fixed-point arithmetic, timezone, and error-envelope logic lives in zero-dependency ES modules under `src/shared/validation/`:

- `src/shared/validation/error-codes.mjs` — 67 machine-readable error codes across 9 categories (`validation`, `business`, `auth`, `permission`, `security`, `config`, `receipt`, `operational`, `internal`) with English fallback templates.
- `src/shared/validation/errors.mjs` — Serializable `{ success: false, error, code, category, params?, fieldErrors? }` builders supporting nested/indexed paths (e.g., `items[0].quantity`, `shop.name`) and multi-issue entries.
- `src/shared/validation/normalize.mjs` — Ordered Unicode normalization (`NFC`, CRLF/CR → LF, tab/newline → space prior to control stripping on single-line fields, removal of C0/C1 controls & unsafe bidi overrides while preserving Urdu script, diacritics, ZWNJ `\u200C`, and ZWJ `\u200D`, code-point length counting, phone normalization, SQL `LIKE` wildcard escaping, CSV formula neutralization, log sanitization).
- `src/shared/validation/precision.mjs` — Fixed-point integer monetary (paisa) and unit-aware quantity arithmetic.
- `src/shared/validation/timezone.mjs` — Authoritative `Asia/Karachi` (UTC+05:00) business-date and SQLite UTC range calculations.
- `src/shared/validation/primitives.mjs` — Strict positive safe integer IDs, Gregorian calendar & leap-year checks, prototype-pollution/depth/key-count structural guards, and idempotency `requestId` checks.
- `src/shared/validation/config-schema.mjs` — Split renderer-editable vs. system-managed `config.json` schema with hard invariant bounds.
- `src/shared/validation/schemas.mjs` — Domain schemas for Fish, Suppliers, Restock, Sales Transactions, Pagination, Search, Reports, Exports, Receipt Printer Settings, PINs (6–12 digits, weak-PIN rejection), and 128-bit Recovery Keys.

Main-process CommonJS modules (`src/main/*.js`) load these modules natively via Electron 40 / Node 24+ `require(esm)`. Renderer ESM modules (`src/renderer/src/*`) import the exact same modules directly via Vite, eliminating duplicated validation rules.

---

## 2. IPC Authorization & Data-Exposure Matrix

Every IPC channel registered through `src/main/ipc-security.js` enforces:
1. Exact `webContents.id` verification against the registered main window (hidden receipt windows cannot invoke application IPC).
2. Exact main-frame check (`event.senderFrame === mainFrame`, rejecting subframes).
3. Exact trusted application origin (`http://localhost:5173` in development, `app://safish/` in production — `file://` is never trusted).
4. Database maintenance-mode write guard (`INTERNAL.DATABASE_MAINTENANCE_REQUIRED` if unresolved FK/integrity issues exist).
5. Redacted internal error mapping (raw SQLite errors, stack traces, and filesystem paths are logged securely via `src/main/logger.js` and never returned to the renderer).

| Sensitivity Tier | Channels | Policy |
| --- | --- | --- |
| **Auth Lifecycle (Public)** | `inventory-auth-status`, `inventory-pin-setup`, `inventory-pin-verify`, `inventory-pin-recover`, `inventory-pin-lock` | Rate-limited, serialized, zero secrets returned. |
| **POS Cashier Operations (Public)** | `get-config` (public subset only), `get-fish-list` (minimal selling fields), `check-stock`, `record-transaction`, `get-today-sales`, `get-dashboard-stats`, `get-low-stock-items`, `get-recent-activity`, `get-suppliers` (contact fields only when locked; wholesale spend totals hidden unless unlocked), `get-daily-report`, `export-csv('daily')`, `open-file` (caller's session exports only), `get-receipt-printers`, `save-receipt-printer`, `print-receipt`, `save-receipt-pdf` | Accessible without PIN friction for ordinary POS sales and daily shift checks. |
| **Protected Inventory & Supplier Mutations (PIN Required)** | `get-all-fish`, `search-fish`, `add-fish`, `update-fish`, `delete-fish`, `restock-fish`, `add-supplier`, `update-supplier`, `delete-supplier` | Requires active main-process Inventory PIN session. |
| **Protected Financial Reports & Settings (PIN Required)** | `get-inventory-report`, `get-supplier-report`, `get-sales-report`, `get-product-performance`, `get-sales-trends`, `export-csv` (`inventory`, `supplier`, `lifetime`, `performance`), `update-config`, `inventory-pin-change` | Requires active main-process Inventory PIN session. |

---

## 3. Financial Precision, Idempotency & Business Timezone

### Fixed-Point Precision Policy
- **Monetary values**: Integer **paisa** (`1 PKR = 100 paisa`, max 2 decimal places). Inputs with >2 decimal places are rejected (`VALIDATION.INVALID_PRECISION`) rather than silently rounded.
- **Weight units**: `kg` uses integer **grams / milli-kg** (max 3 decimal places); `gram` uses integer whole grams (0 decimals).
- **Discrete units (`piece`, `dozen`)**: Whole integers only (0 decimals; fractional inputs rejected with `VALIDATION.INTEGER_REQUIRED`).
- **Rounding & overflow**: Derived line totals, FIFO batch costs, and weighted-average cost (WAC) use BigInt-backed deterministic half-away-from-zero integer division. Aggregate single-transaction ceiling is `100,000,000.00` PKR (`10,000,000,000` paisa).
- **Dynamic selling prices**: Market prices are entered per sale, validated against live `config.json` `[minPrice, maxPrice]` and 2-decimal precision, and all line totals, subtotals, discount caps (`0 <= discount <= subtotal`), FIFO costs, profits, and invoice totals are authoritatively calculated in the main process.

### Transaction Idempotency
- `record-transaction` and `restock-fish` accept a stable `requestId` persisted atomically in `idempotency_keys(operation, request_key)` alongside a SHA-256 hash of the canonical normalized payload.
- Retries with the same `requestId` and payload return the original committed response without duplicating invoices, restocks, or stock deductions.
- Reusing a `requestId` with a different payload returns `VALIDATION.IDEMPOTENCY_CONFLICT`.
- Post-commit logging, activity feed inserts, and receipt printing execute inside isolated `try/catch` blocks so post-commit side-effect failures never report a committed sale or restock as failed.

### Authoritative Timezone (`Asia/Karachi`)
- SQLite stores UTC timestamps (`CURRENT_TIMESTAMP`).
- All business dates, invoice number prefixes (`INV-YYYYMMDD-XXXX`), "today" summaries, daily reports, rolling period filters (`week` = 7 days, `month` = 30 days, `year` = 365 days, `trends` = 7/30/90/365 days), and CSV exports convert explicit `Asia/Karachi` (UTC+05:00) calendar day boundaries into UTC `[startUtc, endUtc)` ranges, independent of host OS timezone settings.
- Future dates relative to the current `Asia/Karachi` business date are rejected consistently across renderer and main process.

---

## 4. Inventory PIN Hardening & Security Boundaries

- **Storage**: Stored in a dedicated `inventory-auth.json` file in `app.getPath('userData')` (`0o600` on POSIX, per-user `%APPDATA%` on Windows) — never inside `config.json` or `fish.db`.
- **Policy**: 6–12 digits (Urdu/Arabic-Indic numerals normalized to ASCII), weak PIN blocklist & sequence/repeat detection, zero hardcoded defaults.
- **Cryptography**: OWASP-aligned async `crypto.scrypt` (`N=32768, r=8, p=3, keylen=64, maxmem=256 MiB`) with versioned per-secret KDF metadata (`version: 2`), transparent rehashing of older/weaker PIN hashes on successful verification (preserving recovery key compatibility), 16-byte CSPRNG salts, and `crypto.timingSafeEqual`.
- **Recovery Key**: 128 bits of CSPRNG entropy encoded as 26-char Crockford Base32 (`XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX`), shown once on setup/recovery, stored only as a salted scrypt hash, rotated upon recovery.
- **Rate Limiting & Sessions**: Bounded single-lane async queue (max 10 pending ops), independent persisted lockout counters for PIN and recovery attempts, 15-minute idle timeout, 2-hour absolute lifetime, and immediate session invalidation on PIN change, recovery, manual lock, navigation, or window close.
- **Corrupted Store Protection**: Malformed or unreadable `inventory-auth.json` enters `AUTH.CREDENTIAL_STORE_CORRUPTED` and refuses silent reset or unauthorized reconfiguration.
- **Security Boundary Disclosure**: Local Inventory PIN authentication is an application-level access control for shared POS terminals. It does **not** defend against an attacker with OS administrator privileges or physical disk access to the computer.

---

## 5. Electron, Configuration, Export & Database Hardening

- **Electron**: `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `allowRunningInsecureContent: false`, custom privileged `app://safish/` protocol in production with strict HTTP CSP headers (`script-src 'self'; connect-src 'none'; frame-ancestors 'none'`), dev CSP isolated strictly to `NODE_ENV === 'development'`, global `web-contents-created` navigation/new-window/webview lockdown, default-deny permission handlers, and CSP meta header inside receipt HTML.
- **Config Lifecycle**: Renderer updates (`update-config`, PIN-protected) can only modify `shop`, `validation`, `stock`, `receiptPrinter`, `unitTypes`, and `dateFormat`; system-managed keys (`window`, `backup`, `salesRetention`) are rejected (`CONFIG.READONLY_KEY`). Prototype-polluting keys are rejected recursively. Malformed startup `config.json` is preserved as `config.json.corrupt-<timestamp>.bak` while safe defaults load in memory.
- **Export File Access**: `open-file` only opens `.csv`/`.pdf` files created during the current session in the bounded main-process allowlist (50 entries, 2-hr TTL, sender-bound), revalidating `lstat`, `realpath`, extension, and device/inode identity right before `shell.openPath()`. *(Note: an unavoidable OS-level TOCTOU window exists between `stat` and OS shell launch.)*
- **Database Migrations**: `PRAGMA foreign_keys = ON` verified on startup; awaited `db.backup()` + `PRAGMA integrity_check` verification before versioned transactional migrations (`v1` `suppliers.updated_at`, `v2` `idempotency_keys`, `v3` non-destructive phone normalization & nullable `restock_history.supplier_id` orphan cleanup); unresolvable FK violations lock writes in maintenance mode rather than deleting historical business records.

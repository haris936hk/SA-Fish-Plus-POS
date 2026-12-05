# Release Notes — Input Validation, Data Integrity & Security Overhaul

Branch: `feat/validation-security-overhaul` (branched from `main` @ `ccb4656`, baseline checkpoint `0d302e9`)

## Highlights

- **Centralized Zero-Dependency Validation (`src/shared/validation/`)**: Unified validation, Unicode NFC normalization (full English/Urdu + ZWNJ/ZWJ support), phone normalization (8–15 digits, Urdu/Arabic-Indic numerals), fixed-point monetary/quantity precision, and `Asia/Karachi` timezone logic shared by Electron main and Vite renderer.
- **Financial Integrity & Idempotency**: Fixed-point paisa & unit-aware quantity arithmetic, authoritative main-process totals/FIFO/WAC calculation, DB-backed idempotency (`idempotency_keys`) for `record-transaction` and `restock-fish`, multi-item atomic SQLite rollback, and isolated post-commit logging/printing.
- **Inventory PIN Authentication**: Removed hardcoded `INVENTORY_PIN = '1234'`. Implemented main-process 6–12 digit PIN authentication with OWASP `scrypt` (`N=32768, r=8, p=3`, transparent credential rehashing), 128-bit offline recovery key with rotation, independent persisted rate limiting, bounded auth concurrency, corruption detection, and idle + absolute session timeouts.
- **Electron & IPC Security Hardening**: Enabled `sandbox: true`, custom privileged `app://safish/` production protocol with HTTP CSP headers, exact sender/frame/origin verification (rejecting `file://`, subframes, and hidden receipt windows), global navigation/new-window/permission lockdown, session-scoped `open-file` export allowlist with file-identity checks, and strict `update-config` schema validation with prototype-pollution protection.
- **Database Integrity & Bug Fixes**: Enabled `PRAGMA foreign_keys = ON`, added async backup-verified versioned migrations (`v1`–`v3`), fixed the broken `update-supplier` SQL (`suppliers.updated_at` column mismatch), fixed `delete-fish` restock history guard, fixed broken `configData.data` lookup in `validation.js`, neutralized CSV formula injection (preserving numeric financial columns), escaped SQL `LIKE` wildcards, and redacted internal errors/logs.
- **Full English & Urdu Localization**: Standardized `{ success: false, error, code, category, params, fieldErrors }` contract with 100% EN/UR translation key and interpolation placeholder parity, aligned inline form errors, and RTL-safe rendering.

## Intentional Behavioral & Compatibility Changes

1. **Inventory PIN Required**: Hardcoded `'1234'` is removed; first launch requires setting a 6–12 digit strong PIN. Inventory management, supplier mutations, wholesale/multi-day reports & exports, and `update-config` enforce main-process PIN authorization. Ordinary POS sales (`Sales`, `Dashboard`, `Daily Sales` report/export, receipt printing/PDF) remain open for cashiers without PIN entry.
2. **Supplier Required on Restock**: `restock-fish` now enforces a valid existing `supplierId` in both renderer and main process (while preserving DB nullability and `ON DELETE SET NULL` for historical records).
3. **Strict IPC Argument Validation**: Read, search, pagination, report, analytics, and export IPC handlers apply defaults only when optional arguments are omitted (`undefined`) and reject explicitly invalid arguments instead of silently clamping or coercing.
4. **Strict Numeric Precision**: Excess decimal places (e.g., >2 decimals for PKR, >3 decimals for kg, fractional values for discrete units) are rejected with localized validation errors rather than silently rounded.
5. **Restricted `open-file` & `update-config`**: `open-file` only opens session-authorized `.csv`/`.pdf` exports created by the app; `update-config` rejects unknown, prototype-polluting, and system-managed (`window`, `backup`, `salesRetention`) keys.
6. **Consistent `Asia/Karachi` Reporting**: All daily reports, dashboard today totals, rolling windows, and exports use `Asia/Karachi` (UTC+05:00) boundaries consistently and reject future dates.

## Verification Status

### Automated Verification Completed (Headless Linux Host)
- **Unit, Integration, Security & Regression Tests**: `66/66` tests passed under Electron ABI (`npm test`) and `51/51` unit tests passed under host Node (`npm run test:unit`), with `87.26%` line / `89.40%` function coverage across measured modules.
- **Database & Financial Reconciliation**: Verified pre-migration backup (`PRAGMA integrity_check`), versioned migrations (`v1`–`v3`), `PRAGMA foreign_keys = ON`, zero FK violations, repeated startup idempotency, backup-failure abort cleanup, and exact value-for-value pre/post financial parity on an isolated copy of `database/fish.db`.
- **Automated Security Verification**: Verified sandboxed `preload.js` execution in an isolated `vm` context, `app://safish/` protocol path containment & CSP response headers inside packaged `app.asar`, IPC sender/frame/origin rejection (`file://`, subframes, unregistered windows), OWASP `scrypt` (`N=32768, r=8, p=3`) with v1→v2 transparent rehashing, rate limiting, and session file-access allowlist controls.
- **Lint, Renderer Build & Linux Unpacked Packaging**: `npm run lint` (`0` errors, `0` warnings), `npm run build:renderer`, and offline `electron-builder --linux dir` + packaged `app.asar` verification all passed.

### Pending Manual Graphical & Windows Acceptance Verification (Not Yet Performed)
> [!NOTE]
> The checks below require an interactive desktop GUI session, a Windows target machine, Microsoft Excel / LibreOffice Calc, and a physical thermal printer. None of these checks are marked passed until completed during manual acceptance testing.

- [ ] Graphical Electron runtime smoke test (`npm run dev` and packaged binary) confirming sandboxed preload execution, `app://safish/` loading, live CSP enforcement with zero console violations, and navigation/window/permission restrictions.
- [ ] Interactive English and Urdu (RTL) end-to-end UI workflows: first-time 6–12 digit PIN setup, weak-PIN rejection, Recovery Key acknowledgment, lock/unlock, PIN change, Recovery Key recovery, persisted lockout across app restart, Inventory, Suppliers, POS Sales, Dashboard, and protected Report tabs.
- [ ] CSV formula-neutralization and numeric column rendering verified in Microsoft Excel and LibreOffice Calc.
- [ ] Physical 58mm/80mm thermal receipt printing, PDF export save dialog, and `open-file` integration.
- [ ] Windows NSIS installer build (`npm run build`), upgrade over an existing `%APPDATA%\SAFISH PLUS POS\` profile, restart persistence, and NTFS per-user credential storage verification.


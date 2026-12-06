# SA-Fish-Plus-POS — Windows Installation, Upgrade, Backup & Recovery Guide

---

## 1. Windows Installation & Upgrade Procedure

### Pre-Upgrade Checklist (Existing Installations)
1. Close all running instances of **SAFISH PLUS POS**.
2. Back up the entire `%APPDATA%\SAFISH PLUS POS\` directory to an external drive or safe backup folder. At minimum, copy:
   - `fish.db` (and any `fish.db-wal` / `fish.db-shm` files if present)
   - `config.json`
3. Verify the copied backup `fish.db` is non-empty and readable before starting the installer.

### Installing / Upgrading on Windows
1. Run the packaged Windows NSIS installer built from `npm run build` (`dist-electron/SAFISH PLUS POS Setup *.exe`).
2. Launch **SAFISH PLUS POS** after installation finishes.
3. On first launch after upgrading from an older version:
   - The application automatically creates and verifies a pre-migration database backup (`fish.db.pre-migration-v<version>-<timestamp>.bak`) in `%APPDATA%\SAFISH PLUS POS\`.
   - Pending migrations through `v4` run automatically before the UI opens.
     - Adds `suppliers.updated_at` and backfills timestamps.
     - Adds the `idempotency_keys` table for duplicate-sale/restock protection.
     - Normalizes valid formatted supplier phone numbers into canonical compact digits while preserving any legacy unparseable text values untouched.
     - Adds a separate cost field for legacy stock without FIFO batches.
   - Verify Dashboard KPIs, POS Sales, Suppliers, and Daily Reports load cleanly.
4. **First-Time Inventory PIN Setup**:
   - The legacy hardcoded PIN (`1234`) has been removed.
   - Open **Inventory** (or any protected Report/Supplier edit action) to create a strong **6 to 12 digit PIN**.
   - **Record the one-time 26-character Recovery Key** displayed after setup in a secure offline location (e.g., locked cash register binder or owner's safe). It is never shown again.

---

## 2. Database Backup & Safe Rollback Procedure

> [!CAUTION]
> **Never blindly overwrite a post-upgrade `fish.db` with an older `.bak` file if any sales, restocks, or supplier edits were recorded after the upgrade.** Doing so will permanently discard post-upgrade business transactions.

### Routine Backup
- Close SAFISH PLUS POS cleanly (so SQLite WAL checkpoints into `fish.db`).
- Copy `%APPDATA%\SAFISH PLUS POS\fish.db` and `config.json` to secure offline storage.
- Do **not** include `inventory-auth.json` in shared or publicly accessible backups.

### Safe Rollback After an Upgrade
1. **If NO post-upgrade transactions were recorded**:
   - Close SAFISH PLUS POS.
   - Reinstall the previous application version.
   - Rename current `fish.db` to `fish.db.aborted-upgrade` (do not delete immediately).
   - Copy the backup created immediately before the upgrade to `fish.db` and remove stale `fish.db-wal` / `fish.db-shm` files if present.
   - Launch the previous version and confirm records match.
2. **If transactions WERE recorded after the upgrade**:
   - **Before rolling back**, export Daily Sales / Sales History / Supplier CSVs and copy the current `fish.db` to a separate archive folder (`fish.db.post-upgrade-<date>`).
   - Reconcile and re-enter or migrate those post-upgrade records explicitly; never silently discard them by restoring an older snapshot.

### Resolving Database Maintenance Mode
If startup detects unresolvable foreign-key orphans (e.g., legacy `sales.fish_id` pointing to a deleted product), the app automatically enters **maintenance read-only mode** (`INTERNAL.DATABASE_MAINTENANCE_REQUIRED`) to protect historical records:
1. Close the app and back up `fish.db`.
2. Inspect `logs/fish_shop.log` and run `PRAGMA foreign_key_check;` with a SQLite CLI tool on a copy of `fish.db`.
3. Repair missing parent references carefully without deleting historical invoices/sales, verify `PRAGMA foreign_key_check;` returns zero rows, replace `fish.db`, and restart.

---

## 3. Configuration Recovery (`config.json`)

If `config.json` contains malformed JSON or invalid values on startup:
- SAFISH PLUS POS preserves the original file untouched AND saves a diagnostic copy as `config.json.corrupt-<timestamp>.bak`.
- Safe defaults are loaded in memory without weakening security or validation bounds.
- To recover custom shop/printer settings: close the app, inspect `config.json.corrupt-<timestamp>.bak`, fix the invalid JSON/values (or copy valid `shop` and `receiptPrinter` fields into a clean `config.json`), and restart.

---

## 4. Inventory PIN & Credential Store Recovery

### Forgotten PIN (Using Recovery Key)
1. On the Inventory PIN lock screen, click **Forgot PIN? Use Recovery Key** (Urdu: **پن بھول گئے؟ ریکوری کلید استعمال کریں**).
2. Enter your saved 26-character Recovery Key and choose a new 6–12 digit PIN.
3. Save the newly rotated Recovery Key displayed upon completion.

### Corrupted `inventory-auth.json` or Lost Recovery Key (Administrator Recovery)
Because credential storage never silently resets itself when corrupted:
1. Close SAFISH PLUS POS completely.
2. As an OS administrator on the POS workstation, navigate to `%APPDATA%\SAFISH PLUS POS\` (or the repo root in development).
3. Inspect or move `inventory-auth.json` out of the folder (e.g., rename to `inventory-auth.json.corrupt.bak`).
4. Relaunch SAFISH PLUS POS, open **Inventory**, complete first-time PIN setup with a new strong 6–12 digit PIN, and securely store the newly issued Recovery Key.

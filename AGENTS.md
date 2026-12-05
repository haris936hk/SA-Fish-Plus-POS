# Repository Guidelines

## Project Structure & Module Organization

SAFISH PLUS POS is an Electron desktop app for fish inventory, sales, suppliers, and reporting.

- `src/main/` owns the Electron lifecycle, SQLite access, IPC handlers, printing, and export workers. The renderer calls the API exposed by `src/main/preload.js` through `useElectron.js`.
- `src/renderer/src/` contains React and Mantine views in `components/`, plus `hooks/`, `utils/`, `styles/`, and `locales/`. Update both `en.json` and `ur.json` when changing translatable UI text.
- `src/types/electron.d.ts` describes the preload API. Keep it in sync with API changes. `resources/` holds app icons, and `database/fish.db` is the development database.

## Build, Test, and Development Commands

- `npm ci` installs dependencies from the lockfile.
- `npm run dev` starts Vite on port 5173 and launches Electron when the server is ready.
- `npm run build:renderer` compiles the React app into `src/renderer/dist/`. `npm run build` also packages Electron into `dist-electron/`.
- `npm run lint` runs ESLint. `npm run lint:fix` applies available fixes, and `npm run format` rewrites files with Prettier.
- `npm run seed` clears existing records in `database/fish.db` and inserts mock data. Use it only with disposable development data.

## Coding Style & Naming Conventions

Use CommonJS in the main process and ES modules in the renderer. Use functional React components with PascalCase filenames such as `SupplierModal.jsx`. Name hooks with a `use` prefix and IPC channels in kebab-case, such as `record-transaction`. Follow Prettier’s two-space indentation, single quotes in JavaScript, double quotes in JSX attributes, semicolons, and no trailing commas.

## Testing Guidelines

The repository has no configured automated test suite or coverage threshold. Run lint and verify affected workflows in Electron. Exercise both successful and invalid inputs for IPC or validation changes. For UI changes, check English and Urdu, including right-to-left layout.

## Commit & Pull Request Guidelines

Use short, imperative commit subjects. Recent history uses the `feat:` prefix, so follow that pattern for features, for example `feat: Add supplier search`. Open PRs from a feature branch, summarize the change, record verification steps, link related issues when applicable, and include screenshots for visible UI changes.

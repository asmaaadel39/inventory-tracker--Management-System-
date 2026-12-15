# Architecture

This document explains how the app is built, for anyone who wants to change it or check how it works.

## Overview

```
Browser (public/)                       Server (Node.js + Express)                     Storage
─────────────────                       ──────────────────────────                     ───────
index.html, styles.css    ── fetch ──▶  src/app.js         REST API, uploads          data/inventory.db (SQLite)
js/main.js   tabs & routing             src/db.js          schema, migrations, data   uploads/ (receipts)
js/weeks.js  F5 F6 F14                  src/importer.js    Excel/CSV → rows (F8 F9)
js/payments.js F7                       src/categories.js  vendor & category rules    Anthropic API (optional)
js/analytics.js F10                     src/analytics.js   F10 calculations           ───────────────────────
js/plan.js   F12 F13                    src/planner.js     F12 plan, F14 alerts   ──▶ api.anthropic.com
js/data.js   F3 F4 F8 F9                src/ai.js          Claude + web search        (only with a key)
js/common.js helpers                    src/backup.js      F3 F4
                                        src/excel.js       F11 export
```

- **No build step:** the frontend is plain HTML, CSS and JavaScript modules served as they are.
- **No native modules:** SQLite comes from Node's built-in `node:sqlite` (Node 22.13+), so `npm install` works everywhere, including locked-down laptops and Codespaces.
- **Dependencies:** `express` (web server), `multer` (file uploads), `exceljs` (Excel and CSV), `adm-zip` (backups).

## Folder structure

```
inventory-tracker/
├── server.js             # entry point: settings, Node version check, start
├── src/                  # server code (see above)
├── public/               # browser code
├── scripts/
│   ├── seed-demo.js      # npm run demo: made-up data in demo-data/
│   └── make-sample.js    # npm run sample: rebuilds samples/ (test data)
├── samples/              # public test files used by docs/TEST_PLAN.md
├── test/                 # automated tests (node --test)
├── docs/                 # documentation and screenshots
├── data/  uploads/       # your data (git-ignored)
└── .devcontainer/        # GitHub Codespaces setup
```

## Data model

| Table | Holds | Key columns |
|---|---|---|
| `weeks` | One row per week | `week_date` (Monday), `note`, `import_id` (set if an import created it) |
| `items` | Week lines | `week_id`, `name`, `qty`, `price` (unit; negative = discount), `order_date`, `note`, `import_id` |
| `proofs` | Receipt files | `week_id`, `original_name`, `stored_name`, `mime`, `size` |
| `transactions` | Payments | `date`, `source`, `kind` (`expense` / `topup` / `balance`), `vendor`, `category`, `description`, `amount`, `balance_after`, `reference`, `remarks`, `import_id` |
| `water_deliveries` | Water | `date`, `pcs`, `amount`, `import_id` |
| `imports` | Import history | `file_name`, `file_hash` (SHA-256), `summary` (JSON) |
| `market_checks` | F13 results | `created_at`, `kind` (`prices` / `news`), `payload` (JSON), `model`, `searches` |
| `plans` | F12 snapshots | `quarter`, `created_at`, `data` (JSON numbers), `ai` (JSON recommendations or null), `model` |

The schema is created on start, and older databases are upgraded automatically with `ALTER TABLE … ADD COLUMN`, so data is never lost.

## API reference

All routes are JSON unless noted. Errors return `{ "error": "message" }` with a 4xx/5xx status.

| Method & path | Function | Notes |
|---|---|---|
| `GET /api/status` | – | `{ ai: { enabled, model }, version }` |
| `GET /api/weeks` · `POST /api/weeks` · `GET/PUT/DELETE /api/weeks/:id` | F5 | Body `{ date, note?, items: [{ name, qty, price, date?, note? }] }` |
| `POST /api/weeks/:id/proofs` · `GET/DELETE /api/proofs/:id` | F2 F6 | Multipart `files` (max 10 × 15 MB) |
| `GET /api/transactions` · `POST /api/transactions` · `DELETE /api/transactions/:id` | F7 | Body `{ date, source, kind, amount, vendor?, description?, reference? }` |
| `POST /api/import/preview` → `POST /api/import/commit { token }` | F8 | Multipart `file` (.xlsx/.csv, ≤25 MB); the preview token lasts 30 min |
| `GET /api/imports` · `DELETE /api/imports/:id` | F8 | History and undo |
| `POST /api/analyze` | F9 | Multipart `file` → `{ analytics, sheets, token }`; the token can be committed like an import |
| `GET /api/analytics?year=` | F10 | `year` = `YYYY` or `all` |
| `GET /api/export.xlsx?currency=` | F11 | Excel file |
| `GET /api/backup` · `POST /api/restore` | F3 F4 | Zip file / multipart `file` |
| `GET /api/market` · `POST /api/market/check { items: [] }` | F13 | 503 without a key; 429 within 10 min of the last check |
| `GET /api/plan?quarter=` · `POST /api/plan/save { quarter }` · `POST /api/plan/recommend { quarter }` | F12 | `quarter` like `2027-Q1` |
| `GET /api/prices/usual` | F14 | `{ [itemKey]: { name, usual, last, count } }` |

## Key design decisions

- **Recognise sheets by their headings, not their position.** Real spreadsheets drift over time. The importer (`src/importer.js`) searches the first 15 rows for a heading row and maps columns by meaning.
- **Duplicates are skipped by comparing content.** Each row's date, name, quantity and amount form a key, and only rows beyond those already stored are added. Re-importing an updated file is therefore safe.
- **Calculations are reproducible.** The plan (F12) is pure arithmetic on stored data, documented in [FUNCTIONS.md](FUNCTIONS.md#f12-quarterly-optimization-plan) and checked by hand in `samples/plan-check-2026-Q4.md`. Claude writes the recommendations *around* these numbers but never changes them.
- **AI output is checked, not trusted.** Prices without a link from the actual search results are dropped. JSON answers are validated before they are saved.
- **The key stays on the server.** The browser only learns whether AI is on.

## Security notes

- Set `APP_USER` / `APP_PASSWORD` to require a login whenever the app is reachable by others (`HOST=0.0.0.0`), and put it behind HTTPS.
- Uploaded receipts are stored under random names, served with their stored content type and `X-Content-Type-Options: nosniff`, and limited to images and PDF.
- Restores extract only files that match the app's own naming pattern; paths inside the zip are never trusted.
- Everything the browser shows from stored data is escaped before display.

## Extending

- **Categories and vendors:** edit the rules in `src/categories.js` (first match wins).
- **New sheet layout:** add a detection rule in `detect()` and a parser in `src/importer.js`, then a test in `test/import.test.js`.
- **Price sites:** set `MARKET_DOMAINS`.

## Tests

`npm test` runs every file in `test/` with Node's built-in test runner. Each test starts its own in-memory database and temporary folders, and the Anthropic API is replaced by a stub, so tests are free and need no key. [TEST_PLAN.md](TEST_PLAN.md) maps each test case to its automated test.

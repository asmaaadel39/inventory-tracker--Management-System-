# Functions

This is the specification of everything Inventory Tracker does. Each function has an ID (F1–F14). The [test plan](TEST_PLAN.md) refers to these IDs, and the [user guide](USER_GUIDE.md) explains how to use them.

| Area | Functions |
|------|-----------|
| A. Data storage | [F1 Database](#f1-database) · [F2 Receipt storage](#f2-receipt-storage) · [F3 Backup](#f3-backup) · [F4 Restore](#f4-restore) |
| B. Daily work | [F5 Weekly inventory](#f5-weekly-inventory) · [F6 Payment proof](#f6-payment-proof) · [F7 Payments ledger](#f7-payments-ledger) |
| C. Files in, analytics out | [F8 Import](#f8-import) · [F9 Quick analysis](#f9-quick-analysis) · [F10 Analytics](#f10-analytics) · [F11 Excel export](#f11-excel-export) |
| D. Optimization | [F12 Quarterly optimization plan](#f12-quarterly-optimization-plan) · [F13 Market watch](#f13-market-watch) · [F14 Price alerts](#f14-price-alerts) |

Functions **F12 (written recommendations)** and **F13** use the Anthropic API and need an API key. The app works fully without one: those parts then show a clear "AI is off" message, and F12 still produces its plan with calculated numbers and rule-based recommendations. See [AI_SETUP.md](AI_SETUP.md).

---

## A. Data storage

### F1 Database
**Purpose:** keep everything in one place that survives restarts.

- All data is stored in one SQLite file: `data/inventory.db`. You can change the location with `DATA_DIR`.
- Tables: `weeks`, `items`, `proofs`, `transactions` (payments), `water_deliveries`, `imports`, `market_checks`, `plans`.
- Every save happens straight away. There is no "save" button to forget.
- The folder is excluded from Git, so your data is never uploaded to GitHub.

### F2 Receipt storage
**Purpose:** keep payment proof next to the numbers it proves.

- Receipt files are saved in `uploads/` (`UPLOAD_DIR`) under random names. Their original name, type and size are stored in the `proofs` table.
- Accepted: JPG, PNG, WEBP, GIF, HEIC and PDF, up to 15 MB each and 10 at a time. Anything else is refused.
- When a week is deleted, its receipt files are deleted too.

### F3 Backup
**Purpose:** one file that contains everything, so nothing is lost if a computer or Codespace is replaced.

- **Data → Backup → Download backup** creates `inventory-backup-YYYY-MM-DD.zip`. It contains:
  - `inventory.db`, a consistent snapshot made with SQLite `VACUUM INTO` (safe while the app is running)
  - `uploads/…`, every receipt file
  - `backup.json`, which identifies the file as an Inventory Tracker backup and records the date and the row counts
- API: `GET /api/backup`.

### F4 Restore
**Purpose:** put a backup back.

- **Data → Backup → Restore** accepts a backup `.zip`. It **replaces all current data** with the backup, so the button asks for a second click to confirm.
- Before anything is changed, the file is checked: it must be a zip, contain `backup.json` from this app and contain a readable `inventory.db` with the expected tables. If any check fails, nothing changes.
- Data is copied table by table inside one database transaction. If anything fails half-way, the whole restore is cancelled.
- Receipt files are restored to `uploads/`. Only files with the app's own naming pattern are extracted; anything else in the zip is ignored.
- Backups from older versions of the app work too: columns they don't have get their default values.
- API: `POST /api/restore` (multipart field `file`).

---

## B. Daily work

### F5 Weekly inventory
**Purpose:** record what was bought each week and let the app do the arithmetic.

- A week has a start date (Monday), items and notes. Each item has a **name**, **quantity** and **unit price**.
- **Line total = quantity × unit price.** The week total is the sum of the lines, and the month total is the sum of that month's weeks. Totals update as you type.
- Changes save automatically about half a second after you stop typing.
- Rules: quantity must be 0 or more. A negative price is allowed and means a discount. Empty rows are ignored.
- **Copy items from previous week** adds last week's items that aren't on this week yet, ready for you to change the quantities.
- Imported weeks (F8) can hold several orders. Their items are grouped under "Order · date" headings.

### F6 Payment proof
**Purpose:** make sure every week has proof of payment.

- Drop receipts onto a week, or click to choose them. Images show as thumbnails and PDFs as a "PDF" tile, and you can click either to open it.
- Weeks you entered yourself with no receipt get a **red dot** and count towards **Weeks missing proof**. Weeks imported from Excel get a grey ring instead, because the receipts for historical data usually live elsewhere.

### F7 Payments ledger
**Purpose:** one list for every payment, whatever paid for it.

- Three types: **Payment** (money out), **Cash received** (a petty cash top-up) and **Cash count** (the amount you actually counted).
- **Vendor and category are filled in automatically** from the vendor and description, using rules in `src/categories.js`. For example, "Careem to the bank" becomes vendor *Careem*, category *Transport & delivery*.
- **Petty cash on hand** is calculated from every petty cash entry: start from the last cash count, add cash received and subtract payments.
- Filter by year and source, and search vendor, description, receipt number or remarks.

---

## C. Files in, analytics out

### F8 Import
**Purpose:** bring in months or years of existing Excel records.

- Accepts `.xlsx` and `.csv`. An old `.xls` file gets a message explaining how to save it as `.xlsx`.
- Each sheet is recognised by its **column headings**, so the column order doesn't matter:

| Sheet type | Headings it looks for | Becomes |
|---|---|---|
| Purchased items | Date · Item · Quantity · Unit price and/or Total, or just Price | Items, grouped into weeks starting on Monday |
| Card payments | Date · Receipt number · Company · Purpose · Total | Payments (Debit card) |
| Petty cash | Date · Description · Cash (Out) · Cash (In) · Balance | Payments (Petty cash) |
| Water deliveries | Date · PCS · Amount · Balance | Water deliveries |
| Other payments | Date · Description or Company · Amount | Payments (source = sheet name) |

- **Real-world quirks it handles:**
  - two layouts in one items sheet: a formula unit price with the line total in Total, or an empty Total with the line total in the "Unit price" column
  - order **subtotal** rows followed by fees and a grand total
  - free delivery rows with a price of 0 (skipped)
  - discounts, stored as negative amounts
  - petty cash received but typed in **Cash (Out)**
  - **Cash (In)** holding the new balance instead of the amount received: the amount is taken from the description ("gives me 500") and the balance is kept as a cash count
  - "Opening / Remaining balance" rows, kept as balance checkpoints and not counted as new money
- **Order check:** for every written order total, the importer compares it with the sum of the item lines above it. Differences of more than 0.05 are listed in the preview as *"orders where the items don't add up to the written total"*.
- **Preview first:** nothing is saved until you click **Import**.
- **No duplicates:** each row is compared with what is already stored (date, name, quantity and amount), and only new rows are added. Importing the same file twice adds nothing.
- **Undo:** every import is recorded in the import history and can be removed in one click.
- API: `POST /api/import/preview`, `POST /api/import/commit`, `GET /api/imports`, `DELETE /api/imports/:id`.

### F9 Quick analysis
**Purpose:** get analytics on any file without changing your data, for example a supplier's statement or a colleague's sheet.

- **Data → Quick analysis**: drop an `.xlsx` or `.csv` file. The app reads it exactly as F8 would, builds the full analytics from **that file only**, and shows them on the page.
- Nothing is saved. To keep the data, click **Save into the app**, which runs the normal import (F8) for the same file.
- API: `POST /api/analyze` (multipart field `file`).

### F10 Analytics
**Purpose:** turn the stored data into findings.

- **What stands out:** plain-language findings, such as the busiest month, the biggest item, the share of fees, the largest price rise, the top vendor, petty cash count differences, water use and the comparison with the same months last year.
- **Key figures:** purchases (items + fees) with the number of orders and average order; average per month; all payments; fees paid and discounts saved.
- **Charts:** payments per month by source; purchases per month; spending by category; spending by vendor; petty cash balance over time; water bottles per month.
- **Tables:** most bought items (by money or quantity); price changes (items bought 3+ times whose unit price moved 5% or more, comparing the average of the first two purchases with the average of the last two); petty cash count differences; largest payments; **price alerts** (F14).
- **Same product, different names:** a name that is a shorter form of exactly one other name is counted with it, for example "Oat milk" and "Oat milk 1L Organic". If the short name could match more than one item, they stay separate.
- Filter by year, or show all years.
- API: `GET /api/analytics?year=YYYY|all`.

### F11 Excel export
**Purpose:** a report anyone can open in Excel.

- **Export to Excel** downloads a workbook with these sheets: *Monthly totals* (with a grand-total formula), *Weekly summary* (with proof status), *All items* (line totals as live formulas), *Payments* and *Water deliveries*.
- API: `GET /api/export.xlsx?currency=AED`.

---

## D. Optimization

### F12 Quarterly optimization plan
**Purpose:** every quarter, plan the coming quarter's purchasing and **aim to spend less than the quarter before**, using your own history and current market prices.

**Which quarters:**
- **Target quarter:** by default, the quarter after the latest purchase in the data. You can choose another one.
- **Baseline:** the quarter before the target. If it has no purchases, the most recent quarter that has some is used, and the plan says so.
- **Same quarter last year:** used, when it exists, to adjust quantities for the season.

**How the numbers are calculated (all in your currency):**

| Step | Formula |
|---|---|
| Planned quantity per item | Baseline quantity × season factor. Season factor = (item quantity in the target quarter last year ÷ item quantity in the baseline quarter last year), limited to 0.5–1.5. It's 1 if last year has no data |
| Current unit price | The unit price paid at the item's most recent purchase |
| Expected item cost | Planned quantity × current unit price |
| Expected fees | Baseline fees × (expected item cost ÷ baseline item cost) |
| **Expected spend** | Sum of expected item costs + expected fees |
| Saving: cheaper market price | When a verified market price (F13, up to 30 days old) is at least 3% below the current unit price: (current unit price − market price) × planned quantity |
| Saving: fewer orders | When the baseline had more orders than weeks (13): (baseline orders − 13) × (baseline fees ÷ baseline orders) |
| **Identified savings** | Sum of all savings |
| **Target budget** | Expected spend − identified savings |
| Change vs baseline | (Target budget − baseline spend) ÷ baseline spend |

**Also listed (not counted as savings):** items whose unit price rose 5% or more, as candidates to negotiate or replace.

**Recommendations:**
- **With an API key:** click **Write recommendations with Claude**. The app sends Claude:
  - the plan numbers and top items
  - the savings it found
  - the latest market research (F13)
  - the baseline quarter's spending per category

  Claude can also run up to 3 web searches for current market context. It returns a summary, concrete actions (each with an estimated saving and effort level), risks and its sources. Recommendations about administration and automation are included where they help, for example a standing order or a monthly report.
- **Without an API key:** the app writes rule-based recommendations from the savings it found, with the same numbers, and says that adding a key gives written recommendations based on market research.

**Plan history (plan vs actual):** every time you save a plan or generate recommendations, the plan is stored. For each stored plan, the history shows the target and what was actually spent in that quarter (or "in progress"), so you can see from quarter to quarter whether spending is going down.

**API:** `GET /api/plan?quarter=YYYY-Qn`, `POST /api/plan/save`, `POST /api/plan/recommend`.

### F13 Market watch
**Purpose:** compare what you pay with current retail prices, and follow market news that affects them.

- **Plan → Market watch** suggests your top 8 items by spend over the last two quarters. You can tick up to 12.
- **Check market prices** (needs an API key) makes two requests to Claude with web search:
  1. **Prices:** searches only the price sites (default `carrefouruae.com` and `talabat.com`, which you can change with `MARKET_DOMAINS`) for each item. Up to 8 searches.
  2. **News:** 3 to 5 recent news items about consumer and grocery prices in your country. Up to 3 searches.
- **Every price must have a source.** A price is kept only if its link is one of the pages the web search actually returned. Otherwise it's dropped, so made-up prices can't appear. Each kept price shows the store, the product matched, the pack size, the date checked and a link.
- Results are saved (`market_checks`), so the page shows the last check without paying again. Checks are limited to one every 10 minutes.
- Prices are **indicative**. Talabat prices can differ by store and area, and offers change daily.
- API: `GET /api/market`, `POST /api/market/check`.

### F14 Price alerts
**Purpose:** notice price rises when they happen, not months later.

- **Usual price** of an item = the median unit price of its previous 5 purchases (at least 2 are needed).
- **Alert** when a purchase is **10% or more above its usual price**, or 10% or more above a verified market price (F13, up to 30 days old).
- **Where alerts show:**
  - **Weeks:** while you type a price, a warning under the line, e.g. *"Usual price 103.04 · this is 16% more"*.
  - **Analytics → Price alerts:** purchases in the last 90 days of data that triggered an alert, newest first.
- API: `GET /api/prices/usual`.

---

## Settings

| Variable | Default | Used by |
|---|---|---|
| `PORT`, `HOST` | `3000`, `127.0.0.1` | Server |
| `APP_USER`, `APP_PASSWORD` | not set | Optional login prompt |
| `DATA_DIR`, `UPLOAD_DIR` | `./data`, `./uploads` | F1, F2 |
| `ANTHROPIC_API_KEY` | **empty** | F12 recommendations, F13 |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | F12, F13 |
| `MARKET_DOMAINS` | `carrefouruae.com,talabat.com` | F13 price search |
| `MARKET_CITY`, `MARKET_COUNTRY`, `MARKET_TIMEZONE` | `Dubai`, `AE`, `Asia/Dubai` | F13 search location |

Settings can be put in a `.env` file in the project folder (copy `.env.example`), set in your terminal, or added as **Codespaces secrets**.

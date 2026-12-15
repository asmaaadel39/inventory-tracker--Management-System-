# User guide

A step-by-step guide for anyone using Inventory Tracker. No coding knowledge is needed.

**Contents:** [1. Start the app](#1-start-the-app) · [2. The screen](#2-the-screen) · [3. Weekly routine](#3-weekly-routine) · [4. Bring in old Excel files](#4-bring-in-old-excel-files) · [5. Analyse any file](#5-analyse-any-file) · [6. Analytics](#6-analytics) · [7. Quarterly optimization routine](#7-quarterly-optimization-routine) · [8. Backups](#8-backups) · [9. Troubleshooting](#9-troubleshooting)

---

## 1. Start the app

### Option A: in your browser with GitHub Codespaces (no installation, works on locked laptops)
1. Open the repository on github.com and click **Code → Codespaces → Create codespace on main**. The first time takes 1–2 minutes.
2. The app usually starts by itself. If it doesn't, click in the **Terminal** at the bottom and **type** (don't paste):
   ```
   npm install
   npm start
   ```
3. When you see `Inventory Tracker running at http://127.0.0.1:3000`, click **Open in Browser**. You can also open the **Ports** tab and click the 🌐 globe icon next to port 3000.
4. Next time, open the **same** codespace from **Code → Codespaces** and run `npm start`.

> Your data lives inside the codespace. Deleting the codespace deletes the data, so make a backup first ([section 8](#8-backups)). Stop the codespace when you're done (**⋯ → Stop codespace**) to save your free monthly hours.

### Option B: on your own computer
1. Install [Node.js](https://nodejs.org) version **22.13 or newer** (the "LTS" download).
2. Download or clone the repository, open a terminal in its folder, and run:
   ```
   npm install
   npm start
   ```
3. Open **http://localhost:3000**.

### Just want to look around?
Run `npm run demo` to start the app with made-up data, in a separate demo folder. Your real data is not touched.

---

## 2. The screen

| Tab | What it's for |
|---|---|
| **Weeks** | This week's items, totals and payment proof |
| **Payments** | Card payments, petty cash, cash received and cash counts |
| **Analytics** | Charts and findings about your spending |
| **Plan** | Market prices, next quarter's optimization plan and recommendations |
| **Data** | Import Excel files, analyse a file without saving it, backup and restore |

At the top right: **currency**, **Export to Excel** and **+ New week**.

---

## 3. Weekly routine

1. Click **+ New week**. The date is today. Change it to the Monday of the week if needed.
2. Type each item: **name**, **quantity**, **unit price**. Press **Enter** to jump to the next line.
   - Tip: **Copy items from previous week** fills in last week's items. You then only change the quantities.
   - A discount is a line with a negative price, e.g. `-10`.
3. Totals calculate themselves: each line, the week, and the month on the left.
4. If a price is unusually high, a warning appears under the line: *"Usual price 14.50 · this is 21% more"*.
5. Drop the **payment receipt** (photo, screenshot or PDF) onto **Payment proof**. The red dot next to the week disappears.
6. Petty cash or card payments that aren't weekly items go in **Payments → Add a payment**:
   - **Payment:** money out. The category is filled in for you.
   - **Cash received:** a petty cash top-up.
   - **Cash count:** after counting the cash box, enter what you counted. The app compares it with its calculation.

Everything saves automatically. *"All changes saved"* confirms it.

---

## 4. Bring in old Excel files

1. **Data → Import**: drop an `.xlsx` or `.csv` file. Old `.xls` files must first be saved as `.xlsx` in Excel (**File → Save As**).
2. Read the **preview**:
   - which sheets were recognised and as what
   - how many rows, the dates and the totals
   - notes about quirks the app corrected, e.g. cash received typed in the wrong column
   - **orders whose items don't add up to the written total**: worth checking in the original file
3. Click **Import**. Item lines are grouped into weeks starting on Monday.
4. Made a mistake? **Import history → Undo import** removes everything that import added.

Importing an updated version of the same file later adds **only the new rows**.

The column headings each sheet type needs are listed in [FUNCTIONS.md › F8](FUNCTIONS.md#f8-import).

---

## 5. Analyse any file

To see analytics for a file **without adding it to your data** (a supplier statement, a colleague's sheet):

1. **Data → Quick analysis**: drop the file.
2. The analytics for that file appear on the page.
3. To keep it, click **Save into the app**.

---

## 6. Analytics

Choose a year at the top (or **All years**).

- **What stands out:** findings in plain sentences.
- **Payments per month, by source:** card and petty cash. **Show as table** lists the numbers.
- **Purchases per month:** from your weekly items, including fees.
- **Spending by category and by vendor.**
- **Most bought items:** switch between **by money spent** and **by quantity**.
- **Price changes and price alerts:** what got more expensive, and when.
- **Petty cash balance:** the calculated balance over time. Dots mark cash counts that didn't match, and the table explains each one.
- **Water bottles** and **largest payments.**

Hover over (or tap) any bar or dot to see its exact numbers.

---

## 7. Quarterly optimization routine

The **Plan** tab helps you **spend a little less every quarter**. Do this in the last week of each quarter:

1. **Check your data is complete.** All weeks of the quarter are entered or imported.
2. **Plan → Market watch → Check market prices** *(needs an API key, see [AI_SETUP.md](AI_SETUP.md))*. Tick the items to check (your top items are pre-selected). The app looks up current prices at Carrefour and Talabat, with a link for each, plus recent price news.
3. **Read the plan for next quarter:**
   - **Baseline:** what you spent this quarter.
   - **Expected spend:** what next quarter costs if nothing changes (quantities adjusted for the season, current prices).
   - **Savings found:** cheaper market prices for the same items, and fewer delivery fees by combining small orders.
   - **Target budget:** expected spend minus the savings, and how it compares with this quarter.
   - **Items to watch:** items whose price keeps rising.
4. **Recommendations:**
   - with a key: **Write recommendations with Claude** gives a summary, concrete actions with savings and effort, and risks, based on your numbers and the market research
   - without a key: rule-based recommendations are shown
5. Click **Save plan**. It appears in **Plan history**.
6. **At the end of the next quarter,** Plan history shows the **actual** spend next to the target. You can see whether spending went down, and plan the next quarter from there.

---

## 8. Backups

- **Data → Backup → Download backup** gives you one `.zip` file with all data and receipts. Do this **monthly**, and always before deleting a codespace.
- **Restore** puts a backup back. It **replaces** all current data, so you'll need to click twice to confirm.
- **Export to Excel** is a readable report. It's not a backup: it can't be restored and doesn't contain receipts.

---

## 9. Troubleshooting

| You see | What to do |
|---|---|
| `npm star` or a message about a *one-time password* after `npm install` | A hidden character came with a copied command. **Type** `npm install` by hand |
| `node: bad option` or *"Node.js 22.13 or newer is needed"* | Your Node.js is too old. In Codespaces run `nvm install 22`, then `npm install` and `npm start` |
| *"address already in use"* | The app is already running in another terminal. Open port 3000 from the **Ports** tab, or stop the other terminal with **Ctrl+C** |
| The page says *"Could not reach the server"* | The app has stopped. Run `npm start` again |
| *"AI is off"* on the Plan tab | No API key is set. That's fine; see [AI_SETUP.md](AI_SETUP.md) to switch AI on |
| *"The Anthropic API key was not accepted"* | Check or replace the key ([AI_SETUP.md](AI_SETUP.md)) |
| Pictures missing in the README on GitHub | The `docs` folder wasn't uploaded. Upload it with its `.png` files |
| Everything is gone after opening a new codespace | Each codespace has its own data. Restore your latest backup (Data → Backup → Restore) |

# Test plan

This plan checks every function in [FUNCTIONS.md](FUNCTIONS.md). Each test says **why** it matters, **how** to run it by hand, and **what you should see**. Most tests are also automated: run `npm test` (T33) to check them all at once.

## Test data

Use the made-up sample files in the `samples/` folder, so you never need real company data to test:

| File | What's in it |
|---|---|
| `samples/sample-purchases-2026.xlsx` | Jul–Dec 2026: 30 orders on 4 sheets (items, card receipts, petty cash, water deliveries). It includes every quirk the importer handles: two layouts, subtotals, free delivery, a discount, two wrong order totals, a top-up typed in Cash (Out), a balance typed in Cash (In) and carried-forward balances |
| `samples/sample-items.csv` | Three weekly orders in January 2027, in a plain Date, Item, Qty, Price layout |
| `samples/plan-check-2026-Q4.md` | Hand-worked numbers for the Q1 2027 plan (T25–T26), to check the calculation by hand |

To recreate the sample files: `npm run sample`.

**Before each section, start from an empty app** unless a test says otherwise. Either delete the `data` and `uploads` folders while the app is stopped, or start it on a temporary folder:

```bash
DATA_DIR=/tmp/test-data UPLOAD_DIR=/tmp/test-uploads npm start
```

## Summary

| # | Test | Function | Automated |
|---|---|---|---|
| T1 | Data survives a restart | F1 | ✓ |
| T2 | Backup file | F3 | ✓ |
| T3 | Restore a backup | F4 | ✓ |
| T4 | Wrong file refused on restore | F4 | ✓ |
| T5 | Week totals | F5 | ✓ |
| T6 | Bad input refused | F5 | ✓ |
| T7 | Receipt upload | F2, F6 | ✓ |
| T8 | Unsupported receipt refused | F2 | ✓ |
| T9 | Automatic vendor and category | F7 | ✓ |
| T10 | Petty cash on hand | F7 | ✓ |
| T11 | Import the sample workbook | F8 | ✓ |
| T12 | Wrong order totals flagged | F8 | ✓ |
| T13 | No duplicates on re-import | F8 | ✓ |
| T14 | Undo an import | F8 | ✓ |
| T15 | Petty cash quirks and cash count check | F8, F10 | ✓ |
| T16 | Files that can't be imported | F8 | ✓ |
| T17 | Quick analysis saves nothing | F9 | ✓ |
| T18 | Save after quick analysis | F9 | ✓ |
| T19 | CSV file | F8, F9 | ✓ |
| T20 | Unreadable file | F9 | ✓ |
| T21 | Analytics figures | F10 | ✓ |
| T22 | Price changes | F10 | ✓ |
| T23 | Excel export | F11 | ✓ |
| T24 | App without an API key | F12, F13 | ✓ |
| T25 | Quarterly plan numbers | F12 | ✓ |
| T26 | "Fewer orders" saving | F12 | ✓ |
| T27 | Market watch with an API key | F13 | ✓ (simulated API) + by hand |
| T28 | Invalid API key | F13 | ✓ (simulated API) |
| T29 | Recommendations written by Claude | F12 | ✓ (simulated API) + by hand |
| T30 | Plan vs actual | F12 | ✓ |
| T31 | Price alerts | F14 | ✓ |
| T32 | Phone screen | All | By hand |
| T33 | Automated test suite | All | ✓ |

"Simulated API" means the automated test replaces Anthropic's server with fixed answers. It checks the app's own logic without needing a key or paying for searches.

---

## A. Data storage

### T1 · Data survives a restart · F1
**Why:** nothing you enter should depend on the app staying open.
1. Start the app. On **Weeks**, click **+ New week** and add *Rice 5kg*, quantity 2, price 10.50.
2. Stop the app (**Ctrl+C**) and start it again (`npm start`).

**Expected:** the week is still there with *Rice 5kg*, 2 × 10.50 = 21.00.
**Automated:** `test/storage.test.js` › *data survives reopening the database*

### T2 · Backup file · F3
**Why:** one file must contain everything needed to rebuild the app.
1. Import the sample workbook (T11) and attach a receipt to any week (T7).
2. Go to **Data → Backup** and click **Download backup**.
3. Open the downloaded zip.

**Expected:** a file named `inventory-backup-<today>.zip` containing `backup.json`, `inventory.db` and `uploads/` with the receipt.
**Automated:** `test/storage.test.js` › *backup and restore*

### T3 · Restore a backup · F4
**Why:** a backup is only useful if it comes back exactly.
1. After T2, delete a few weeks and payments.
2. **Data → Backup → Restore**: choose the zip from T2. Click **Restore** twice to confirm.

**Expected:** a message with the restored counts. The deleted weeks and payments are back, the receipt opens, and Analytics shows the same figures as before (T21).
**Automated:** `test/storage.test.js` › *backup and restore*

### T4 · Wrong file refused on restore · F4
**Why:** restoring the wrong file must never wipe your data.
1. Try to restore `samples/sample-purchases-2026.xlsx`, then any random `.zip` file.

**Expected:** *"This is not an Inventory Tracker backup."* Your data is unchanged.
**Automated:** `test/storage.test.js` › *restore refuses files that are not backups*

---

## B. Daily work

### T5 · Week totals · F5
**Why:** the automatic arithmetic is the core of the app.
1. New week. Add *Rice* 2 × 10.50 and *Oil* 3 × 4.

**Expected:** line totals 21.00 and 12.00; week total **33.00**. The month total in the left list and in the header increases by 33.00.
**Automated:** `test/api.test.js` › *creates a week and calculates the total*

### T6 · Bad input refused · F5
**Why:** wrong numbers must never be saved silently.
1. Type quantity `-1`, or price `abc`.

**Expected:** the status line says *"Not saved: …"* with the reason. Reloading the page shows the last good values.
**Automated:** `test/api.test.js` › *rejects bad input*

### T7 · Receipt upload · F2, F6
**Why:** every manually entered week needs its proof.
1. On a week you created, drop a PDF and a phone photo (JPG) onto **Payment proof**.

**Expected:** a PDF tile and a photo thumbnail appear; clicking each one opens it. The red dot next to the week turns dark ("proof attached"), and **Weeks missing proof** goes down by 1.
**Automated:** `test/api.test.js` › *updates, uploads proof, exports and deletes*

### T8 · Unsupported receipt refused · F2
1. Try to upload an `.html` or `.exe` file as proof.

**Expected:** *"… is not supported. Upload an image (JPG, PNG, WEBP, HEIC) or a PDF."* Nothing is added.
**Automated:** `test/api.test.js` › *updates, uploads proof, exports and deletes*

### T9 · Automatic vendor and category · F7
1. **Payments → Add a payment**: Payment, Petty cash, description *"Careem to the bank"*, amount 45.50.

**Expected:** the new row shows vendor **Careem** and category **Transport & delivery**.
**Automated:** `test/import.test.js` › *manual payments get a category automatically*

### T10 · Petty cash on hand · F7
1. In an empty app, add: Cash count 100 → Cash received 500 → Payment 120 (petty cash).

**Expected:** **Petty cash on hand (calculated)** shows **480.00**.
**Automated:** `test/storage.test.js` › *petty cash on hand*

---

## C. Files in, analytics out

### T11 · Import the sample workbook · F8
**Why:** proves every sheet layout is recognised.
1. **Data → Import**: drop `samples/sample-purchases-2026.xlsx`.

**Expected preview:**

| Sheet | Recognised as | Rows |
|---|---|---|
| Items Purchase | Purchased items | **221** item lines, 6 Jul – 28 Dec 2026, 7,135.13 |
| Reception Debit Card | Card payments (Debit card) | **30**, 7,135.13 |
| Petty Cash | Petty cash ledger | **19**, 1,210.50 spent |
| Al AIN-WATER | Water deliveries | **12**, 294.00 worth of bottles |

"Ready to add: 221 item lines, 49 payments, 12 water deliveries."

2. Click **Import**.

**Expected:** *"Imported 221 item lines into 26 new weeks, 49 payments and 12 water deliveries."* The **Weeks** tab lists 26 weeks from 6 Jul to 28 Dec 2026, each with a grey "imported" ring.
**Automated:** `test/sample.test.js` › *sample workbook: preview and import*

### T12 · Wrong order totals flagged · F8
**Why:** catches typing mistakes that a spreadsheet hides.
1. In the T11 preview, open *"2 orders where the items don't add up"*.

**Expected:**

| Order date | Items add up to | Written total | Difference |
|---|---|---|---|
| 9 Nov 2026 | 303.69 | 315.69 | 12.00 |
| 14 Dec 2026 | 257.94 | 253.44 | −4.50 |

No other order is flagged, including the ones with a subtotal row or free delivery.
**Automated:** `test/sample.test.js` › *sample workbook: preview and import*

### T13 · No duplicates on re-import · F8
1. After T11, import the same file again.

**Expected:** a warning that the file was already imported, and *"Everything in this file is already in the app."* There's no Import button, and the totals don't change.
**Automated:** `test/sample.test.js` › *sample workbook: preview and import*

### T14 · Undo an import · F8
1. **Data → Import history → Undo import** (click twice).

**Expected:** the 26 imported weeks, 49 payments and 12 water deliveries disappear. Weeks you created yourself stay.
**Automated:** `test/import.test.js` › *preview → import → analytics → re-import skips duplicates → undo*

### T15 · Petty cash quirks and cash count check · F8, F10
**Why:** the petty cash sheet mixes up columns, as real ones often do.
1. After T11, open **Analytics** (year 2026).

**Expected:**
- **Petty cash balance** card: calculated balance **869.50**. Cash received **2,000.00**: four top-ups of 500, including one typed in Cash (Out) and one with the balance in Cash (In).
- One count difference: **2 Sep 2026**, calculated **972.50**, counted **952.50**, difference **−20.00**.
- The two "Remaining Balance" rows match the calculation, so they're not listed.

**Automated:** `test/sample.test.js` › *sample analytics*

### T16 · Files that can't be imported · F8
1. Try to import a `.xls` file, a `.pdf` file and a workbook whose sheets have no recognisable headings.

**Expected:**
- `.xls`: a message explaining how to save it as `.xlsx`.
- `.pdf`: *"Please upload an Excel workbook (.xlsx) or a CSV file."*
- The workbook: each sheet shown as *"Not recognised – skipped"*, and nothing to import.

**Automated:** `test/storage.test.js` › *import refuses unsupported files*

### T17 · Quick analysis saves nothing · F9
**Why:** you can look at any file without touching your records.
1. In an empty app, **Data → Quick analysis**: drop `samples/sample-purchases-2026.xlsx`.

**Expected:** full analytics for the file on the page (purchases **7,135.13**, as in T21). The **Weeks** and **Payments** tabs are still empty, and the import history is empty.
**Automated:** `test/storage.test.js` › *quick analysis saves nothing until asked*

### T18 · Save after quick analysis · F9
1. After T17, click **Save into the app**.

**Expected:** the same result as T11: 26 weeks, 49 payments and 12 water deliveries, and one entry in the import history.
**Automated:** `test/storage.test.js` › *quick analysis saves nothing until asked*

### T19 · CSV file · F8, F9
1. Quick analysis (or Import) with `samples/sample-items.csv`.

**Expected:** recognised as *Purchased items*, with **8** item lines and 3 orders in January 2027, totalling **512.58**. Arabica coffee beans 1kg shows 3 purchases.
**Automated:** `test/storage.test.js` › *CSV files*

### T20 · Unreadable file · F9
1. Quick analysis with a text file renamed to `.xlsx`.

**Expected:** *"This file could not be read. Check that it is a real Excel (.xlsx) or CSV file."* Nothing is saved.
**Automated:** `test/storage.test.js` › *import refuses unsupported files*

### T21 · Analytics figures · F10
1. After T11, **Analytics**, year 2026.

**Expected:**

| Figure | Value |
|---|---|
| Purchases (items + fees) | **7,135.13** from **30** orders |
| Fees paid | **171.90**, with **10.00** saved in discounts |
| All payments | **8,345.63** from **42** payments |
| Water | **28** bottles, 294.00, 10.50 per bottle |
| Busiest month | **November** (five weekly orders) |

**Automated:** `test/sample.test.js` › *sample analytics*

### T22 · Price changes · F10
**Expected** in **Analytics → Price changes**:

| Item | Change |
|---|---|
| Arabica coffee beans 1kg | ▲ **12%** (92.00 → 103.04) |
| Mixed nuts 300g | ▲ **8%** |
| Sparkling water 6x330ml | ▲ **5%** |

No other items are listed.
**Automated:** `test/sample.test.js` › *sample analytics*

### T23 · Excel export · F11
1. After T11, click **Export to Excel**. Open the file.

**Expected:** sheets *Monthly totals*, *Weekly summary*, *All items*, *Payments* and *Water deliveries*. The *Monthly totals* grand total is **7,135.13**, and the *All items* line totals are formulas (=D×E).
**Automated:** `test/api.test.js` › *updates, uploads proof, exports and deletes*; `test/sample.test.js` › *export*

---

## D. Optimization

### T24 · App without an API key · F12, F13
**Why:** the free version must work fully without a key.
1. Start the app with no `ANTHROPIC_API_KEY` set. Import the sample (T11). Open **Plan**.

**Expected:**
- A notice: *"AI is off. Add an Anthropic API key to check market prices and get written recommendations (see docs/AI_SETUP.md)."*
- **Check market prices** and **Write recommendations with Claude** are disabled.
- The plan numbers (T25) and **rule-based recommendations** are shown.
- Every other tab works normally.

**Automated:** `test/plan.test.js` › *works without an API key*

### T25 · Quarterly plan numbers · F12
**Why:** the plan must be traceable to the formulas in FUNCTIONS.md.
1. After T11, open **Plan**. The quarter shows **Q1 2027**, with baseline **Q4 2026**.

**Expected** (worked out by hand in `samples/plan-check-2026-Q4.md`):

| Figure | Value |
|---|---|
| Baseline · Q4 2026 | **3,690.68**: 17 orders, fees 121.20 |
| Expected Q1 2027 at current prices | **3,700.68**: items 3,579.48 + fees 121.20 |
| Savings found | **28.52** (1 saving) |
| Target budget · Q1 2027 | **3,672.16**, ▼ 0.5% vs baseline |
| Items to watch | Arabica coffee beans 1kg ▲12% · Mixed nuts 300g ▲8% · Sparkling water 6x330ml ▲5% |

In **Plan by item**, every row's Expected equals Planned qty × Unit price, e.g. coffee 13 × 103.04 = 1,339.52.

**Automated:** `test/plan.test.js` › *plan numbers follow the formulas*

### T26 · "Fewer orders" saving · F12
**Why:** the sample's Q4 has 17 orders in 13 weeks. Four small top-up orders each paid a delivery fee.

**Expected:**
- **Savings found** lists *Combine orders: 17 orders in 13 weeks; 4 extra × 7.13 fees per order* = **28.52**.
- The first recommendation is *"Combine small orders"*, saving ≈ 28.52.
- Choose **Q4 2026** instead (baseline Q3 2026, with 13 orders): there is **no** such saving.

**Automated:** `test/plan.test.js` › *plan numbers follow the formulas*

### T27 · Market watch with an API key · F13
**By hand (costs a few searches):**
1. Set `ANTHROPIC_API_KEY` ([AI_SETUP.md](AI_SETUP.md)) and restart. Open **Plan → Market watch** and click **Check market prices**.

**Expected:**
- Within about a minute, a price table for the ticked items.
- In **Plan**, items with a cheaper market price (at least 3% below what you paid) now show a saving, and the target budget goes down by the same amount. Each found price has a store (Carrefour or Talabat), the product matched, the pack size, the date and a working link.
- Items with no match show *"not found"*, never a guessed price.
- 3–5 news items, each with a source link.
- Clicking again within 10 minutes says *"Checked a moment ago"* instead of searching again.

**Automated (simulated API):** `test/plan.test.js` › *market watch keeps only prices with a real source*. The simulated answer includes one price whose link wasn't in the search results. That price must be dropped.

### T28 · Invalid API key · F13
1. Set `ANTHROPIC_API_KEY=wrong-key`, restart, and click **Check market prices**.

**Expected:** *"The Anthropic API key was not accepted. Check ANTHROPIC_API_KEY."* Nothing is saved, and the rest of the app keeps working.
**Automated:** `test/plan.test.js` › *clear error for a rejected key*

### T29 · Recommendations written by Claude · F12
1. With a key, after T27, click **Write recommendations with Claude**.

**Expected:**
- A summary and 3–6 actions. Each action has an estimated saving (or "—"), an effort level (low, medium or high) and an explanation tied to your numbers and market findings.
- Risks and sources are listed.
- The plan is saved in **Plan history** with the date.

**Automated (simulated API):** `test/plan.test.js` › *recommendations are saved with the plan*

### T30 · Plan vs actual · F12
**Why:** shows whether spending really goes down from quarter to quarter.
1. After T11, choose quarter **Q4 2026** in Plan (baseline Q3 2026) and click **Save plan**.

**Expected:** **Plan history** shows Q4 2026 with target **3,444.45** (Q3 2026 had no savings to find), actual **3,690.68**, and *"over target by 246.23"*. While the quarter is still running, it says *"In progress"* first.
**Automated:** `test/plan.test.js` › *plan vs actual*

### T31 · Price alerts · F14
1. After T11, open a new week and add *Arabica coffee beans 1kg*, quantity 1, price 120.

**Expected:**
- Under the line: *"Usual price 103.04 · this is 16% more"*.
- **Analytics → Price alerts** lists the Arabica coffee beans 1kg purchases of **5, 12 and 19 Oct 2026** at 103.04, each **12%** above the usual 92.00. After that, the usual price catches up with the new price, so later purchases aren't flagged.

**Automated:** `test/plan.test.js` › *price alerts*

---

## General

### T32 · Phone screen · All
1. Open each tab in a phone-size window (≈390 px wide), or on a phone.

**Expected:** nothing is cut off or overlapping, tables turn into labelled rows, and every button can be tapped.

### T33 · Automated test suite · All
```bash
npm test
```
**Expected:** every test passes (`# fail 0`).

## Reporting a problem

Note the test number, what you did, what you expected and what you saw, plus a screenshot. Open an issue on the repository with these details.

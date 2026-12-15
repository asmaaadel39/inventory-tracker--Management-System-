// Builds the public sample workbook used by the test plan (docs/TEST_PLAN.md).
// All figures are made up. Run:  node scripts/make-sample.js
// Output: samples/sample-purchases-2026.xlsx and samples/sample-items.csv
const path = require('node:path');
const fs = require('node:fs');
const ExcelJS = require('exceljs');

const OUT = path.join(__dirname, '..', 'samples');
const d = (s) => new Date(`${s}T00:00:00Z`);
const iso = (dt) => dt.toISOString().slice(0, 10);
const r2 = (n) => Math.round(n * 100) / 100;

// Products: name, base unit price, weekly quantity pattern, Q4 price change
const PRODUCTS = [
  ['Arabica coffee beans 1kg', 92.0, [1, 1, 1, 1], 0.12],   // +12% in Q4 → price alert / plan
  ['Oat milk 1L', 14.5, [4, 3, 4, 3], 0.0],
  ['Sparkling water 6x330ml', 18.0, [2, 2, 3, 2], 0.05],
  ['Dark chocolate bar 40g', 4.5, [6, 6, 6, 6], 0.0],
  ['Mixed nuts 300g', 32.0, [1, 0, 1, 0], 0.08],
  ['Green tea 25 bags', 12.75, [1, 0, 0, 1], 0.0],
  ['Kitchen towels 4 rolls', 14.95, [1, 1, 0, 1], 0.0],
  ['Bananas 1kg', 7.5, [2, 2, 2, 2], 0.0],
];

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const wb = new ExcelJS.Workbook();

  // ---------- Items Purchase: 26 weekly orders, Jul–Dec 2026 ----------
  const items = wb.addWorksheet(' Items Purchase');
  items.addRow(['Date', 'Item Name', 'Quantity', 'Unit Price', 'Total Price', 'Remarks']);
  const orders = []; // for the card sheet
  const start = d('2026-07-06');
  for (let w = 0; w < 26; w++) {
    const day = new Date(start.getTime() + w * 7 * 86400000);
    const q4 = day >= d('2026-10-01');
    const lines = PRODUCTS.map(([name, price, pattern, rise]) => ({ name, qty: pattern[w % 4], unit: r2(price * (q4 ? 1 + rise : 1)) }))
      .filter((l) => l.qty > 0);
    let sum = 0;
    if (!q4) {
      // Layout 1 (Jul–Sep): date on its own row, unit price is a formula =Total/Qty, Total holds the line total
      items.addRow([day]);
      for (const l of lines) {
        const total = r2(l.unit * l.qty);
        const row = items.addRow([null, l.name, l.qty, null, total]);
        row.getCell(4).value = { formula: `E${row.number}/C${row.number}`, result: l.unit };
        sum += total;
      }
      items.addRow([null, 'Service fee', null, { formula: 'E1', result: 0 }, 3.9]); // fee line
      sum += 3.9;
      items.addRow([null, null, null, null, r2(sum)]); // written order total
    } else {
      // Layout 2 (Oct–Dec): "Unit Price" column holds the LINE total, subtotal → fees → grand total
      items.addRow([day]);
      for (const l of lines) { const total = r2(l.unit * l.qty); items.addRow([null, l.name, l.qty, total]); sum += total; }
      items.addRow([null, null, null, r2(sum)]); // subtotal (items only)
      items.addRow([null, 'Delivery fee', null, w % 2 ? 0 : 5.49]); // free delivery on odd weeks
      items.addRow([null, 'Service fee', null, 3.9]);
      sum += (w % 2 ? 0 : 5.49) + 3.9;
      if (w === 20) { items.addRow([null, 'discount', null, -10]); sum -= 10; }
      // Two deliberate mistakes in the written total (weeks 18 and 23) → flagged on import
      const written = w === 18 ? r2(sum + 12) : w === 23 ? r2(sum - 4.5) : r2(sum);
      items.addRow([null, null, null, written]);
    }
    items.addRow([]);
    orders.push({ date: day, total: r2(sum) });
    // Small mid-week top-up orders in some Q4 weeks: these pay full delivery fees (→ "combine orders" saving)
    if ([14, 16, 19, 22].includes(w)) {
      const thu = new Date(day.getTime() + 3 * 86400000);
      items.addRow([thu]);
      items.addRow([null, 'Bananas 1kg', 2, 15]);
      items.addRow([null, 'Delivery fee', null, 5.49]);
      items.addRow([null, 'Service fee', null, 3.9]);
      items.addRow([null, null, null, 24.39]);
      items.addRow([]);
      orders.push({ date: thu, total: 24.39 });
    }
  }

  // ---------- Reception Debit Card: one receipt per order ----------
  const card = wb.addWorksheet('Reception Debit Card');
  card.addRow(['Date', 'Receipt number', 'Company', 'Purpose', 'Total', 'Remarks']);
  orders.forEach((o, i) => card.addRow([o.date, `"S-${1000 + i}"`, i % 3 === 2 ? 'Noon' : 'Talabat', 'office supplies ', o.total]));

  // ---------- Petty Cash: monthly top-ups, typical quirks ----------
  const petty = wb.addWorksheet('Petty Cash');
  petty.addRow(['Date', 'Description', 'Category', 'Cash (Out)', 'Cash (In)', 'Running Balance']);
  const P = (date, desc, out, inn, remark) => petty.addRow([date ? d(date) : null, desc, null, out ?? null, inn ?? null, null, remark ?? null]);
  P('2026-07-01', 'Opening Balance from June', null, 100);
  P('2026-07-02', 'Manager gave cash for petty cash', null, 500);
  P('2026-07-09', 'Katrina Store - birthday cake', 120);
  P('2026-07-15', 'Careem to the bank', 35);
  P('2026-07-20', 'Al Ain Water- top up', 100);
  P('2026-07-28', 'Plants Maintenance', 150);
  P(null, 'Remaining Balance from July', null, 195);                      // matches: 100+500-120-35-100-150 = 195
  P('2026-08-03', 'Manager gives me 500', 500);                           // money IN typed in the OUT column
  P('2026-08-12', 'Careem Delivery to Ministry', 42.5);
  P('2026-08-25', 'Farewell gift', 180);
  P(null, 'Remaining Balance from August', null, 472.5);                  // matches
  P('2026-09-02', 'Manager gives me 500', null, 952.5, 'counted cash: 452.50 + 500'); // IN holds the new balance (count was 452.50 → −20)
  P('2026-09-10', 'Al Ain Water- top up', 100);
  P('2026-09-18', 'Plants Maintenance', 150);
  P('2026-10-05', 'Credit for calls', 50);
  P('2026-10-21', 'Careem to the bank', 38);
  P('2026-11-09', 'Katrina Store - EID sweets', 95);
  P('2026-12-01', 'Manager gives me 500', null, 500);
  P('2026-12-14', 'Plants Maintenance', 150);

  // ---------- Al Ain Water: deliveries from a prepaid balance ----------
  const water = wb.addWorksheet('Al AIN-WATER');
  water.addRow(['Al Ain Water']);
  water.addRow(['Prepaid water account']);
  water.addRow(['Date ', 'PCS', 'Amount', 'Balance']);
  water.addRow(['TOP-UP CASH', null, null, 100]);
  ['2026-07-13', '2026-07-27', '2026-08-10', '2026-08-24', '2026-09-07', '2026-09-21', '2026-10-05', '2026-10-19', '2026-11-02', '2026-11-16', '2026-11-30', '2026-12-14']
    .forEach((s, i) => { const pcs = i % 3 === 0 ? 3 : 2; water.addRow([d(s), pcs, r2(pcs * 10.5), null]); });

  const xlsxPath = path.join(OUT, 'sample-purchases-2026.xlsx');
  await wb.xlsx.writeFile(xlsxPath);

  // ---------- A plain CSV for the CSV / quick analysis test ----------
  const csv = ['Date,Item,Qty,Price',
    '2027-01-04,Arabica coffee beans 1kg,1,103.04', '2027-01-04,Oat milk 1L,4,14.50', '2027-01-04,Bananas 1kg,2,7.50',
    '2027-01-11,Arabica coffee beans 1kg,1,103.04', '2027-01-11,Oat milk 1L,3,14.50', '2027-01-11,Dark chocolate bar 40g,6,4.50',
    '2027-01-18,Arabica coffee beans 1kg,1,105.00', '2027-01-18,Oat milk 1L,4,14.50'].join('\n') + '\n';
  fs.writeFileSync(path.join(OUT, 'sample-items.csv'), csv);
  console.log(`Wrote ${xlsxPath} and samples/sample-items.csv`);
}

main().catch((e) => { console.error(e); process.exit(1); });

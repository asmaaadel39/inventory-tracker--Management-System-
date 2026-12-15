// Import + analytics tests with a small workbook that mimics real-world sheet quirks.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { parseWorkbook } = require('../src/importer');

let server, base, tmp, xlsx;
const d = (s) => new Date(`${s}T00:00:00Z`);

async function makeWorkbook() {
  const wb = new ExcelJS.Workbook();
  const items = wb.addWorksheet(' Items Purchase');
  items.addRow(['Date', 'Item Name', 'Quantity', 'Unit Price', 'Total Price', 'Remarks']);
  // layout 1: unit price is a formula, total holds the line total
  items.addRow([d('2025-03-03'), 'Coffee beans', 2, { formula: 'E3/C3', result: 50 }, 100]);
  items.addRow([null, 'Milk', 1, { formula: 'E4/C4', result: 6 }, 6]);
  items.addRow([]);
  // layout 2: "unit price" column holds the line total, subtotal, then fees, then grand total
  items.addRow([d('2025-03-10'), null, null, null, null]);
  items.addRow([null, 'Chocolate bar', 3, 12, null]);
  items.addRow([null, null, null, 12, null]);           // subtotal
  items.addRow([null, 'delivery fee', null, 0, null]);   // free delivery, skipped
  items.addRow([null, 'Service fee', null, 3, null]);
  items.addRow([null, 'discount', null, -5, null]);
  items.addRow([null, null, null, 10, null]);           // grand total
  items.addRow([null, 'Water 6x', 1, 9, null]);          // new order right after a total
  items.addRow([null, null, null, 20, null]);           // wrong written total → reported

  const card = wb.addWorksheet('Reception Debit Card');
  card.addRow(['Date', 'Receipt number', 'Company', 'Purpose', 'Total', 'Remarks']);
  card.addRow([d('2025-03-03'), 123, 'Talabat', 'office supplies ', 106]);
  card.addRow([d('2025-03-10'), '"N-1"', 'Noon', 'office supplies', 19]);

  const petty = wb.addWorksheet('Petty Cash');
  petty.addRow(['Date', 'Description', 'Category', 'Cash (Out)', 'Cash (In)', 'Running Balance']);
  petty.addRow([d('2025-03-01'), 'Opening Balance from last year', 'Initial Float', null, 20]);
  petty.addRow([d('2025-03-02'), 'Manager gave cash for petty cash', null, null, 500]);
  petty.addRow([d('2025-03-05'), 'Katrina Store - birthday cake', null, 120]);
  petty.addRow([null, 'Remaining Balance from March', null, null, 400]);
  petty.addRow([d('2025-04-01'), 'Mr.Torben gives me 500', null, 500]);           // money in typed as "out"
  petty.addRow([d('2025-04-02'), 'Al Ain Water- top up', null, 100]);
  petty.addRow([d('2025-04-09'), 'Mr.Torben gives me 500', null, null, 810]);     // "in" holds the new balance

  const water = wb.addWorksheet('Al AIN-WATER');
  water.addRow(['Al Ain Water']);
  water.addRow(['Date ', 'PCS', 'Amount', 'Balance']);
  water.addRow(['TOP-UP CASH', null, null, 100]);
  water.addRow([d('2025-03-03'), 2, 21, 79]);
  water.addRow([d('2025-04-07'), 1, 10.5, 68.5]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-imp-'));
  xlsx = await makeWorkbook();
  const app = createApp({ db: openDb(':memory:'), uploadDir: tmp });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('parses every sheet layout and handles the quirks', async () => {
  const p = await parseWorkbook(xlsx);
  const types = Object.fromEntries(p.sheets.map((s) => [s.name, s.type]));
  assert.deepEqual(types, { 'Items Purchase': 'items', 'Reception Debit Card': 'card', 'Petty Cash': 'petty', 'Al AIN-WATER': 'water' });

  const lines = p.items.map((i) => [i.name, i.qty, Math.round(i.qty * i.price * 100) / 100]);
  assert.deepEqual(lines, [['Coffee beans', 2, 100], ['Milk', 1, 6], ['Chocolate bar', 3, 12], ['Service fee', 1, 3], ['discount', 1, -5], ['Water 6x', 1, 9]]);
  const itemsSheet = p.sheets.find((s) => s.type === 'items');
  assert.equal(itemsSheet.mismatchCount, 1, 'only the wrong total is reported');
  assert.deepEqual(itemsSheet.mismatches[0], { date: '2025-03-10', lines: 9, written: 20 });

  const petty = p.transactions.filter((t) => t.source === 'Petty cash').map((t) => [t.kind, t.amount, t.balanceAfter]);
  assert.deepEqual(petty, [['balance', 20, null], ['topup', 500, null], ['expense', 120, null], ['balance', 400, null], ['topup', 500, null], ['expense', 100, null], ['topup', 500, 810]]);
  const cake = p.transactions.find((t) => /cake/.test(t.description));
  assert.equal(cake.vendor, 'Katrina Store');
  assert.equal(cake.category, 'Celebrations & gifts');
  assert.equal(p.transactions.find((t) => t.vendor === 'Noon').reference, 'N-1');
  assert.deepEqual(p.water.map((w) => [w.date, w.pcs, w.amount]), [['2025-03-03', 2, 21], ['2025-04-07', 1, 10.5]]);
});

test('preview → import → analytics → re-import skips duplicates → undo', async () => {
  const send = async () => {
    const fd = new FormData();
    fd.append('file', new Blob([xlsx]), 'Petty_Cash_2025.xlsx');
    return (await fetch(`${base}/api/import/preview`, { method: 'POST', body: fd })).json();
  };
  const pv = await send();
  assert.deepEqual(pv.new, { items: 6, transactions: 9, water: 2 });
  const done = await (await fetch(`${base}/api/import/commit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: pv.token }) })).json();
  assert.equal(done.weeksCreated, 2);

  const weeks = await (await fetch(`${base}/api/weeks`)).json();
  assert.deepEqual(weeks.map((w) => w.date).sort(), ['2025-03-03', '2025-03-10']);
  assert.ok(weeks.every((w) => w.imported));

  const a = await (await fetch(`${base}/api/analytics?year=2025`)).json();
  assert.equal(a.purchases.total, 125);
  assert.equal(a.purchases.fees, 3);
  assert.equal(a.purchases.discounts, -5);
  assert.equal(a.payments.total, 345); // 106 + 19 card, 120 + 100 petty
  // 20 → +500 → −120 = 400 (count matches) → +500 → −100 = 800, counted 810 after the next +500 → 1300 vs 810
  assert.equal(a.payments.pettyChecks.length, 1);
  assert.equal(a.payments.pettyBalance, 810);
  assert.equal(a.water.pcs, 3);

  const again = await send();
  assert.deepEqual(again.new, { items: 0, transactions: 0, water: 0 });
  assert.ok(again.alreadyImported);

  const list = await (await fetch(`${base}/api/imports`)).json();
  assert.equal((await fetch(`${base}/api/imports/${list[0].id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await (await fetch(`${base}/api/weeks`)).json()).length, 0);
  assert.equal((await (await fetch(`${base}/api/transactions`)).json()).length, 0);
});

test('manual payments get a category automatically', async () => {
  const res = await fetch(`${base}/api/transactions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: '2026-01-05', source: 'Petty cash', kind: 'expense', description: 'Careem to the ministry', amount: '45.5' }),
  });
  assert.equal(res.status, 201);
  const t = await res.json();
  assert.equal(t.vendor, 'Careem');
  assert.equal(t.category, 'Transport & delivery');
  assert.equal((await fetch(`${base}/api/transactions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: '2026-01-05', source: 'Petty cash', kind: 'expense', amount: -3 }) })).status, 400);
});

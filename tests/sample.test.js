// Test plan T11, T12, T13, T15, T21, T22, T23 — using the public sample workbook.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { startApp, SAMPLE_XLSX } = require('./helpers');

let t;
before(async () => { t = await startApp(); });
after(() => t.close());

test('sample workbook: preview and import (T11, T12, T13)', async () => {
  const pv = (await t.upload('/api/import/preview', SAMPLE_XLSX)).data;
  const sheets = Object.fromEntries(pv.sheets.map((s) => [s.name, s]));
  assert.equal(sheets['Items Purchase'].type, 'items');
  assert.equal(sheets['Items Purchase'].rows, 221);
  assert.equal(sheets['Items Purchase'].total, 7135.13);
  assert.equal(sheets['Items Purchase'].from, '2026-07-06');
  assert.equal(sheets['Items Purchase'].to, '2026-12-28');
  assert.equal(sheets['Reception Debit Card'].rows, 30);
  assert.equal(sheets['Petty Cash'].rows, 19);
  assert.equal(sheets['Petty Cash'].total, 1210.5);
  assert.equal(sheets['Al AIN-WATER'].rows, 12);
  assert.deepEqual(pv.new, { items: 221, transactions: 49, water: 12 });

  // T12: exactly the two deliberate mistakes
  assert.deepEqual(sheets['Items Purchase'].mismatches, [
    { date: '2026-11-09', lines: 303.69, written: 315.69 },
    { date: '2026-12-14', lines: 257.94, written: 253.44 },
  ]);

  const done = await t.json('POST', '/api/import/commit', { token: pv.token });
  assert.deepEqual(done.data, { id: done.data.id, items: 221, transactions: 49, water: 12, weeksCreated: 26 });
  const weeks = (await t.json('GET', '/api/weeks')).data;
  assert.equal(weeks.length, 26);
  assert.equal(weeks.at(-1).date, '2026-07-06');
  assert.equal(weeks[0].date, '2026-12-28');
  assert.ok(weeks.every((w) => w.imported));

  // T13: importing again adds nothing
  const again = (await t.upload('/api/import/preview', SAMPLE_XLSX)).data;
  assert.deepEqual(again.new, { items: 0, transactions: 0, water: 0 });
  assert.ok(again.alreadyImported);
  assert.equal((await t.json('POST', '/api/import/commit', { token: again.token })).status, 409);
});

test('sample analytics (T15, T21, T22)', async () => {
  const a = (await t.json('GET', '/api/analytics?year=2026')).data;
  // T21
  assert.equal(a.purchases.total, 7135.13);
  assert.equal(a.purchases.orders, 30);
  assert.equal(a.purchases.fees, 171.9);
  assert.equal(a.purchases.discounts, -10);
  assert.equal(a.payments.total, 8345.63);
  assert.equal(a.payments.count, 42);
  assert.equal(a.water.pcs, 28);
  assert.equal(a.water.amount, 294);
  assert.equal(a.water.perBottle, 10.5);
  const busiest = [...a.purchases.monthly].sort((x, y) => y.total - x.total)[0];
  assert.equal(busiest.month, '2026-11');
  // T15
  assert.equal(a.payments.pettyBalance, 869.5);
  assert.equal(a.payments.cashReceived, 2000);
  assert.deepEqual(a.payments.pettyChecks.map((c) => [c.date, c.expected, c.counted, c.diff]), [['2026-09-02', 972.5, 952.5, -20]]);
  // T22
  assert.deepEqual(a.purchases.priceChanges.map((c) => [c.name, Math.round(c.change), c.firstUnit, c.lastUnit]), [
    ['Arabica coffee beans 1kg', 12, 92, 103.04],
    ['Mixed nuts 300g', 8, 32, 34.56],
    ['Sparkling water 6x330ml', 5, 18, 18.9],
  ]);
});

test('export (T23)', async () => {
  const res = await fetch(`${t.base}/api/export.xlsx?currency=AED`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await res.arrayBuffer()));
  assert.deepEqual(wb.worksheets.map((s) => s.name), ['Monthly totals', 'Weekly summary', 'All items', 'Payments', 'Water deliveries']);
  const monthly = wb.getWorksheet('Monthly totals');
  const grand = monthly.getRow(monthly.rowCount);
  assert.equal(grand.getCell(1).value, 'Grand total');
  assert.match(grand.getCell(3).value.formula, /^SUM\(C2:C\d+\)$/);
  const months = [];
  monthly.eachRow((row, i) => { if (i > 1 && i < monthly.rowCount) months.push(row.getCell(3).value); });
  assert.equal(Math.round(months.reduce((a, b) => a + b, 0) * 100) / 100, 7135.13);
  assert.match(wb.getWorksheet('All items').getRow(2).getCell(6).value.formula, /^D2\*E2$/);
});

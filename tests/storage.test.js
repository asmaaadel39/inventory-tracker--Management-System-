// Test plan T1, T2, T3, T4, T10, T16, T17, T18, T19, T20.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const AdmZip = require('adm-zip');
const { startApp, SAMPLE_XLSX, SAMPLE_CSV } = require('./helpers');

const PDF = Buffer.from('%PDF-1.4\n% test receipt\n');

test('data survives reopening the database (T1)', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'inv-db-')), 'inventory.db');
  let t = await startApp({ dbFile: file });
  await t.json('POST', '/api/weeks', { date: '2026-12-14', items: [{ name: 'Rice 5kg', qty: 2, price: 10.5 }] });
  t.close();
  t = await startApp({ dbFile: file });
  const weeks = (await t.json('GET', '/api/weeks')).data;
  assert.equal(weeks.length, 1);
  assert.deepEqual(weeks[0].items.map((i) => [i.name, i.qty, i.price]), [['Rice 5kg', 2, 10.5]]);
  assert.equal(weeks[0].total, 21);
  t.close();
});

test('backup and restore (T2, T3)', async () => {
  const t = await startApp();
  await t.importFile(SAMPLE_XLSX);
  const week = (await t.json('GET', '/api/weeks')).data[0];
  const fd = new FormData();
  fd.append('files', new Blob([PDF], { type: 'application/pdf' }), 'receipt.pdf');
  await fetch(`${t.base}/api/weeks/${week.id}/proofs`, { method: 'POST', body: fd });
  const before = (await t.json('GET', '/api/analytics?year=2026')).data;

  // T2: the backup file
  const res = await fetch(`${t.base}/api/backup`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition'), /inventory-backup-\d{4}-\d{2}-\d{2}\.zip/);
  const zipBuf = Buffer.from(await res.arrayBuffer());
  const zip = new AdmZip(zipBuf);
  const names = zip.getEntries().map((e) => e.entryName);
  assert.ok(names.includes('backup.json') && names.includes('inventory.db'));
  assert.equal(names.filter((n) => n.startsWith('uploads/')).length, 1);
  const manifest = JSON.parse(zip.readAsText('backup.json'));
  assert.equal(manifest.app, 'inventory-tracker');
  assert.equal(manifest.counts.items, 221);

  // T3: delete things, then restore
  for (const w of (await t.json('GET', '/api/weeks')).data.slice(0, 5)) await t.json('DELETE', `/api/weeks/${w.id}`);
  const tx = (await t.json('GET', '/api/transactions')).data;
  await t.json('DELETE', `/api/transactions/${tx[0].id}`);
  assert.equal(fs.readdirSync(t.tmp).length, 0, 'the receipt was deleted with its week');

  const restored = await t.upload('/api/restore', zipBuf, 'backup.zip');
  assert.equal(restored.status, 200);
  assert.equal(restored.data.counts.weeks, 26);
  assert.equal(restored.data.receipts, 1);
  const after = (await t.json('GET', '/api/analytics?year=2026')).data;
  assert.equal(after.purchases.total, before.purchases.total);
  assert.equal(after.payments.total, before.payments.total);
  const restoredWeek = (await t.json('GET', `/api/weeks/${week.id}`)).data;
  assert.equal(restoredWeek.proofs.length, 1);
  const file = await fetch(`${t.base}/api/proofs/${restoredWeek.proofs[0].id}`);
  assert.equal(file.status, 200);
  assert.equal(Buffer.from(await file.arrayBuffer()).toString(), PDF.toString());
  t.close();
});

test('restore refuses files that are not backups (T4)', async () => {
  const t = await startApp();
  await t.json('POST', '/api/weeks', { date: '2026-12-14', items: [{ name: 'Rice', qty: 1, price: 5 }] });
  const notZip = await t.upload('/api/restore', SAMPLE_XLSX);
  assert.equal(notZip.status, 400);
  assert.equal(notZip.data.error, 'This is not an Inventory Tracker backup.');
  const other = new AdmZip(); other.addFile('hello.txt', Buffer.from('hi'));
  const otherZip = await t.upload('/api/restore', other.toBuffer(), 'other.zip');
  assert.equal(otherZip.status, 400);
  assert.equal((await t.json('GET', '/api/weeks')).data.length, 1, 'data unchanged');
  t.close();
});

test('petty cash on hand (T10)', async () => {
  const t = await startApp();
  const add = (kind, amount) => t.json('POST', '/api/transactions', { date: '2026-12-01', source: 'Petty cash', kind, amount, description: 'test' });
  await add('balance', 100); await add('topup', 500); await add('expense', 120);
  const a = (await t.json('GET', '/api/analytics?year=all')).data;
  assert.equal(a.payments.pettyBalance, 480);
  t.close();
});

test('import refuses unsupported files (T16, T20)', async () => {
  const t = await startApp();
  const xls = await t.upload('/api/import/preview', Buffer.from('old'), 'old.xls');
  assert.equal(xls.status, 400);
  assert.match(xls.data.error, /Save As/);
  const pdf = await t.upload('/api/import/preview', PDF, 'receipt.pdf');
  assert.equal(pdf.data.error, 'Please upload an Excel workbook (.xlsx) or a CSV file.');
  const fake = await t.upload('/api/analyze', Buffer.from('just text, not a workbook'), 'fake.xlsx');
  assert.equal(fake.status, 400);
  assert.match(fake.data.error, /could not be read/);

  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('Notes').addRow(['Hello', 'World']);
  const unrecognised = (await t.upload('/api/import/preview', Buffer.from(await wb.xlsx.writeBuffer()), 'notes.xlsx')).data;
  assert.equal(unrecognised.sheets[0].type, null);
  assert.equal(unrecognised.sheets[0].label, 'Not recognised – skipped');
  assert.deepEqual(unrecognised.new, { items: 0, transactions: 0, water: 0 });
  t.close();
});

test('quick analysis saves nothing until asked (T17, T18)', async () => {
  const t = await startApp();
  const r = await t.upload('/api/analyze', SAMPLE_XLSX);
  assert.equal(r.status, 200);
  assert.equal(r.data.analytics.purchases.total, 7135.13);
  assert.equal((await t.json('GET', '/api/weeks')).data.length, 0);
  assert.equal((await t.json('GET', '/api/transactions')).data.length, 0);
  assert.equal((await t.json('GET', '/api/imports')).data.length, 0);
  // T18: save into the app with the same token
  const saved = await t.json('POST', '/api/import/commit', { token: r.data.token });
  assert.equal(saved.status, 201);
  assert.equal(saved.data.weeksCreated, 26);
  assert.equal((await t.json('GET', '/api/imports')).data.length, 1);
  t.close();
});

test('CSV files (T19)', async () => {
  const t = await startApp();
  const r = (await t.upload('/api/analyze', SAMPLE_CSV)).data;
  assert.equal(r.sheets[0].type, 'items');
  assert.equal(r.sheets[0].rows, 8);
  assert.equal(r.analytics.purchases.total, 512.58);
  assert.equal(r.analytics.purchases.orders, 3);
  const coffee = r.analytics.purchases.topBySpend.find((p) => p.name === 'Arabica coffee beans 1kg');
  assert.equal(coffee.orders, 3);
  t.close();
});

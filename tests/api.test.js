// API tests using Node's built-in test runner. Run with: npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

let server, base, tmp;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
  const app = createApp({ db: openDb(':memory:'), uploadDir: tmp });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const json = (method, url, body) => fetch(base + url, {
  method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
});

test('creates a week and calculates the total', async () => {
  const res = await json('POST', '/api/weeks', {
    date: '2026-12-07',
    items: [{ name: 'Rice 5kg', qty: 10, price: 25.5 }, { name: 'Oil', qty: '4', price: '12,25' }, { name: '', qty: '', price: '' }],
  });
  assert.equal(res.status, 201);
  const w = await res.json();
  assert.equal(w.items.length, 2, 'blank rows are skipped');
  assert.equal(w.total, 304);
});

test('rejects bad input', async () => {
  assert.equal((await json('POST', '/api/weeks', { date: '2026-02-30' })).status, 400);
  assert.equal((await json('POST', '/api/weeks', { date: '2026-12-01', items: [{ name: 'x', qty: -1, price: 1 }] })).status, 400);
  assert.equal((await json('POST', '/api/weeks', { date: '2026-12-01', items: [{ name: 'x', qty: 'abc', price: 1 }] })).status, 400);
});

test('updates, uploads proof, exports and deletes', async () => {
  const w = await (await json('POST', '/api/weeks', { date: '2026-12-14', items: [] })).json();

  const up = await (await json('PUT', `/api/weeks/${w.id}`, { note: 'Supplier A', items: [{ name: 'Sugar', qty: 2, price: 7 }] })).json();
  assert.equal(up.total, 14);
  assert.equal(up.date, '2026-12-14');

  const fd = new FormData();
  fd.append('files', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'receipt.pdf');
  const withProof = await (await fetch(`${base}/api/weeks/${w.id}/proofs`, { method: 'POST', body: fd })).json();
  assert.equal(withProof.proofs.length, 1);
  assert.equal(withProof.proofs[0].name, 'receipt.pdf');

  const file = await fetch(`${base}/api/proofs/${withProof.proofs[0].id}`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'application/pdf');

  const bad = new FormData();
  bad.append('files', new Blob(['hi'], { type: 'text/html' }), 'x.html');
  assert.equal((await fetch(`${base}/api/weeks/${w.id}/proofs`, { method: 'POST', body: bad })).status, 400);

  const xlsx = await fetch(`${base}/api/export.xlsx?currency=AED`);
  assert.equal(xlsx.status, 200);
  const bytes = Buffer.from(await xlsx.arrayBuffer());
  assert.equal(bytes.subarray(0, 2).toString(), 'PK', 'xlsx is a zip file');

  assert.equal((await fetch(`${base}/api/weeks/${w.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(`${base}/api/weeks/${w.id}`)).status, 404);
  assert.equal(fs.readdirSync(tmp).length, 0, 'proof files are removed with the week');
});

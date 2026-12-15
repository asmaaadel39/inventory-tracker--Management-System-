// Shared helpers for the tests: a fresh app on an in-memory database and a temp upload folder.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createAi } = require('../src/ai');

const SAMPLE_XLSX = path.join(__dirname, '..', 'samples', 'sample-purchases-2026.xlsx');
const SAMPLE_CSV = path.join(__dirname, '..', 'samples', 'sample-items.csv');

async function startApp({ ai, dbFile = ':memory:' } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-test-'));
  const db = openDb(dbFile);
  const app = createApp({ db, uploadDir: tmp, ai: ai || createAi({ apiKey: '' }) });
  let server;
  await new Promise((r) => { server = app.listen(0, r); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const json = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, data };
  };
  const upload = async (url, file, name, field = 'file') => {
    const fd = new FormData();
    fd.append(field, new Blob([Buffer.isBuffer(file) ? file : fs.readFileSync(file)]), name || path.basename(file));
    const res = await fetch(base + url, { method: 'POST', body: fd });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const importFile = async (file, name) => {
    const pv = await upload('/api/import/preview', file, name);
    const done = await json('POST', '/api/import/commit', { token: pv.data.token });
    return { preview: pv.data, result: done.data };
  };
  const close = () => { server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); };
  return { base, db, tmp, json, upload, importFile, close };
}

module.exports = { startApp, SAMPLE_XLSX, SAMPLE_CSV };

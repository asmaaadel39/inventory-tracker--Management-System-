// F3 Backup and F4 Restore: one zip file with the database snapshot and every receipt.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const AdmZip = require('adm-zip');

const APP = 'inventory-tracker';
// Insert order matters (parents before children)
const TABLES = ['imports', 'weeks', 'items', 'proofs', 'transactions', 'water_deliveries', 'market_checks', 'plans'];
// Receipt files are always stored as <uuid>.<ext>; nothing else is ever extracted
const RECEIPT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif|heic|pdf)$/i;

class BackupError extends Error { constructor(msg) { super(msg); this.status = 400; } }

const tmpFile = (ext) => path.join(os.tmpdir(), `inv-${crypto.randomUUID()}${ext}`);
const tableNames = (db, schema) => new Set(db.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table'`).all().map((r) => r.name));
const columns = (db, schema, table) => db.prepare(`PRAGMA ${schema}.table_info(${table})`).all().map((c) => c.name);
const counts = (db, schema = 'main') => {
  const have = tableNames(db, schema);
  return Object.fromEntries(TABLES.filter((t) => have.has(t)).map((t) => [t, db.prepare(`SELECT COUNT(*) AS n FROM ${schema}.${t}`).get().n]));
};

function receiptFiles(uploadDir) {
  if (!fs.existsSync(uploadDir)) return [];
  return fs.readdirSync(uploadDir).filter((f) => RECEIPT_RE.test(f) && fs.statSync(path.join(uploadDir, f)).isFile());
}

/** Returns a Buffer with the backup zip. */
function createBackup(db, uploadDir, version) {
  const snap = tmpFile('.db');
  try {
    db.prepare('VACUUM INTO ?').run(snap); // consistent copy, safe while the app runs
    const zip = new AdmZip();
    zip.addLocalFile(snap, '', 'inventory.db');
    const files = receiptFiles(uploadDir);
    for (const f of files) zip.addLocalFile(path.join(uploadDir, f), 'uploads/');
    const manifest = { app: APP, format: 1, version, createdAt: new Date().toISOString(), counts: counts(db), receipts: files.length };
    zip.addFile('backup.json', Buffer.from(JSON.stringify(manifest, null, 2)));
    return zip.toBuffer();
  } finally {
    fs.rmSync(snap, { force: true });
  }
}

/** Replaces all data with the backup's. Throws BackupError (nothing changed) if the file isn't valid. */
function restoreBackup(db, uploadDir, buffer) {
  let zip, manifest;
  try {
    zip = new AdmZip(buffer);
    manifest = JSON.parse(zip.readAsText('backup.json') || 'null');
  } catch { throw new BackupError('This is not an Inventory Tracker backup.'); }
  const dbEntry = zip.getEntry('inventory.db');
  if (!manifest || manifest.app !== APP || !dbEntry) throw new BackupError('This is not an Inventory Tracker backup.');

  const tmp = tmpFile('.db');
  fs.writeFileSync(tmp, dbEntry.getData());
  let attached = false;
  try {
    try { db.prepare("ATTACH DATABASE ? AS bk").run(tmp); attached = true; } catch { throw new BackupError('The database inside this backup could not be read.'); }
    let have;
    try { have = tableNames(db, 'bk'); } catch { throw new BackupError('The database inside this backup could not be read.'); }
    if (!have.has('weeks') || !have.has('items')) throw new BackupError('The database inside this backup is missing its tables.');

    db.exec('BEGIN');
    try {
      for (const t of [...TABLES].reverse()) db.exec(`DELETE FROM main.${t}`);
      for (const t of TABLES) {
        if (!have.has(t)) continue;
        const mainCols = new Set(columns(db, 'main', t));
        const cols = columns(db, 'bk', t).filter((c) => mainCols.has(c)).map((c) => `"${c}"`).join(', ');
        if (cols) db.exec(`INSERT INTO main.${t} (${cols}) SELECT ${cols} FROM bk.${t}`);
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw new BackupError(`Restore cancelled, nothing was changed (${e.message}).`); }
  } finally {
    if (attached) db.exec('DETACH DATABASE bk');
    fs.rmSync(tmp, { force: true });
  }

  // Receipts: replace the app's receipt files with the backup's
  fs.mkdirSync(uploadDir, { recursive: true });
  for (const f of receiptFiles(uploadDir)) fs.rmSync(path.join(uploadDir, f), { force: true });
  let restored = 0;
  for (const e of zip.getEntries()) {
    if (e.isDirectory || !e.entryName.startsWith('uploads/')) continue;
    const name = e.entryName.slice('uploads/'.length);
    if (!RECEIPT_RE.test(name)) continue; // never trust other paths
    fs.writeFileSync(path.join(uploadDir, name), e.getData());
    restored++;
  }
  return { counts: counts(db), receipts: restored, backupDate: manifest.createdAt };
}

module.exports = { createBackup, restoreBackup, BackupError };

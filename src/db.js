// Database layer: SQLite via Node's built-in `node:sqlite` module (no native build needed).
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

function columnExists(db, table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
}

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS imports (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      file_name    TEXT NOT NULL,
      file_hash    TEXT NOT NULL,
      summary      TEXT NOT NULL DEFAULT '{}',   -- JSON: what was added
      imported_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS weeks (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      week_date   TEXT NOT NULL,              -- YYYY-MM-DD (week starting)
      note        TEXT NOT NULL DEFAULT '',
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS items (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      week_id   INTEGER NOT NULL REFERENCES weeks(id) ON DELETE CASCADE,
      position  INTEGER NOT NULL DEFAULT 0,
      name      TEXT NOT NULL DEFAULT '',
      qty       REAL NOT NULL DEFAULT 0,
      price     REAL NOT NULL DEFAULT 0      -- unit price (negative for discounts)
    );

    CREATE TABLE IF NOT EXISTS proofs (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      week_id        INTEGER NOT NULL REFERENCES weeks(id) ON DELETE CASCADE,
      original_name  TEXT NOT NULL,
      stored_name    TEXT NOT NULL UNIQUE,
      mime           TEXT NOT NULL,
      size           INTEGER NOT NULL,
      uploaded_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Money movements: card receipts, petty cash spending, cash received, counted balances
    CREATE TABLE IF NOT EXISTS transactions (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      date           TEXT NOT NULL,
      source         TEXT NOT NULL,              -- e.g. "Debit card", "Petty cash"
      kind           TEXT NOT NULL CHECK (kind IN ('expense','topup','balance')),
      vendor         TEXT NOT NULL DEFAULT '',
      category       TEXT NOT NULL DEFAULT '',
      description    TEXT NOT NULL DEFAULT '',
      amount         REAL NOT NULL,
      balance_after  REAL,                       -- cash counted right after a top-up, if recorded
      reference      TEXT NOT NULL DEFAULT '',
      remarks        TEXT NOT NULL DEFAULT '',
      import_id      INTEGER REFERENCES imports(id) ON DELETE SET NULL,
      created_at     TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS water_deliveries (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      date       TEXT NOT NULL,
      pcs        REAL NOT NULL,
      amount     REAL NOT NULL,
      import_id  INTEGER REFERENCES imports(id) ON DELETE SET NULL
    );

    -- F13 market watch results and F12 saved plans
    CREATE TABLE IF NOT EXISTS market_checks (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      kind        TEXT NOT NULL CHECK (kind IN ('prices','news')),
      payload     TEXT NOT NULL,
      model       TEXT NOT NULL DEFAULT '',
      searches    INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS plans (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      quarter     TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      data        TEXT NOT NULL,
      ai          TEXT,
      model       TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_items_week  ON items(week_id);
    CREATE INDEX IF NOT EXISTS idx_proofs_week ON proofs(week_id);
    CREATE INDEX IF NOT EXISTS idx_tx_date     ON transactions(date);
  `);

  // Migrations for databases created by version 1.0
  const add = (table, column, def) => { if (!columnExists(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`); };
  add('items', 'order_date', 'TEXT');
  add('items', 'note', "TEXT NOT NULL DEFAULT ''");
  add('items', 'import_id', 'INTEGER');
  add('weeks', 'import_id', 'INTEGER');
  return db;
}

const round2 = (n) => Math.round(n * 100) / 100;

function createRepo(db) {
  const q = {
    allWeeks: db.prepare('SELECT * FROM weeks ORDER BY week_date DESC, id DESC'),
    oneWeek: db.prepare('SELECT * FROM weeks WHERE id = ?'),
    weekByDate: db.prepare('SELECT * FROM weeks WHERE week_date = ? ORDER BY id LIMIT 1'),
    itemsFor: db.prepare('SELECT name, qty, price, order_date, note, import_id FROM items WHERE week_id = ? ORDER BY position, id'),
    maxPos: db.prepare('SELECT COALESCE(MAX(position), -1) AS p FROM items WHERE week_id = ?'),
    proofsFor: db.prepare('SELECT id, original_name, mime, size, uploaded_at FROM proofs WHERE week_id = ? ORDER BY id'),
    insertWeek: db.prepare('INSERT INTO weeks (week_date, note, import_id) VALUES (?, ?, ?)'),
    updateWeek: db.prepare("UPDATE weeks SET week_date = ?, note = ?, updated_at = datetime('now') WHERE id = ?"),
    deleteWeek: db.prepare('DELETE FROM weeks WHERE id = ?'),
    clearItems: db.prepare('DELETE FROM items WHERE week_id = ?'),
    insertItem: db.prepare('INSERT INTO items (week_id, position, name, qty, price, order_date, note, import_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    insertProof: db.prepare('INSERT INTO proofs (week_id, original_name, stored_name, mime, size) VALUES (?, ?, ?, ?, ?)'),
    oneProof: db.prepare('SELECT * FROM proofs WHERE id = ?'),
    deleteProof: db.prepare('DELETE FROM proofs WHERE id = ?'),
    storedNamesForWeek: db.prepare('SELECT stored_name FROM proofs WHERE week_id = ?'),

    allItemLines: db.prepare(`SELECT i.name, i.qty, i.price, COALESCE(i.order_date, w.week_date) AS date, w.week_date
                              FROM items i JOIN weeks w ON w.id = i.week_id`),
    allTx: db.prepare('SELECT * FROM transactions ORDER BY date, id'),
    oneTx: db.prepare('SELECT * FROM transactions WHERE id = ?'),
    insertTx: db.prepare(`INSERT INTO transactions (date, source, kind, vendor, category, description, amount, balance_after, reference, remarks, import_id)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    deleteTx: db.prepare('DELETE FROM transactions WHERE id = ?'),
    allWater: db.prepare('SELECT * FROM water_deliveries ORDER BY date, id'),
    insertWater: db.prepare('INSERT INTO water_deliveries (date, pcs, amount, import_id) VALUES (?, ?, ?, ?)'),

    insertImport: db.prepare('INSERT INTO imports (file_name, file_hash, summary) VALUES (?, ?, ?)'),
    allImports: db.prepare('SELECT * FROM imports ORDER BY id DESC'),
    importByHash: db.prepare('SELECT * FROM imports WHERE file_hash = ?'),
    oneImport: db.prepare('SELECT * FROM imports WHERE id = ?'),
  };

  const tx = (fn) => {
    db.exec('BEGIN');
    try { const r = fn(); db.exec('COMMIT'); return r; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  const hydrate = (w) => {
    const items = q.itemsFor.all(w.id).map((i) => ({
      name: i.name, qty: i.qty, price: i.price,
      date: i.order_date || null, note: i.note || '', importId: i.import_id || null,
    }));
    const total = items.reduce((a, i) => a + i.qty * i.price, 0);
    return {
      id: w.id,
      date: w.week_date,
      note: w.note,
      imported: !!w.import_id,
      createdAt: w.created_at,
      updatedAt: w.updated_at,
      items,
      total: round2(total),
      proofs: q.proofsFor.all(w.id).map((p) => ({
        id: p.id, name: p.original_name, type: p.mime, size: p.size, uploadedAt: p.uploaded_at,
      })),
    };
  };

  const writeItems = (weekId, items) => {
    q.clearItems.run(weekId);
    items.forEach((it, i) => q.insertItem.run(weekId, i, it.name, it.qty, it.price, it.date || null, it.note || '', it.importId || null));
  };

  const txOut = (t) => ({
    id: t.id, date: t.date, source: t.source, kind: t.kind, vendor: t.vendor, category: t.category,
    description: t.description, amount: t.amount, balanceAfter: t.balance_after, reference: t.reference,
    remarks: t.remarks, importId: t.import_id,
  });

  // Keys used to skip rows that are already in the database (so re-importing an updated file only adds new rows)
  const itemKey = (date, name, qty, line) => `${date}|${String(name).trim().toLowerCase().replace(/\s+/g, ' ')}|${qty}|${round2(line)}`;
  const txKey = (t) => `${t.source}|${t.date}|${t.kind}|${round2(t.amount)}|${String(t.description).trim().toLowerCase().replace(/\s+/g, ' ')}`;
  const waterKey = (w) => `${w.date}|${w.pcs}|${round2(w.amount)}`;
  const counter = (keys) => { const m = new Map(); for (const k of keys) m.set(k, (m.get(k) || 0) + 1); return m; };
  // From `rows`, keep only those beyond what already exists (multiset difference)
  const onlyNew = (rows, keyFn, existing) => {
    const have = counter(existing);
    return rows.filter((r) => {
      const k = keyFn(r), n = have.get(k) || 0;
      if (n > 0) { have.set(k, n - 1); return false; }
      return true;
    });
  };

  return {
    listWeeks: () => q.allWeeks.all().map(hydrate),
    getWeek: (id) => { const w = q.oneWeek.get(id); return w ? hydrate(w) : null; },
    createWeek: ({ date, note = '', items = [] }) => tx(() => {
      const id = Number(q.insertWeek.run(date, note, null).lastInsertRowid);
      writeItems(id, items);
      return id;
    }),
    updateWeek: (id, { date, note, items }) => tx(() => {
      const w = q.oneWeek.get(id);
      if (!w) return false;
      q.updateWeek.run(date ?? w.week_date, note ?? w.note, id);
      if (items) writeItems(id, items);
      return true;
    }),
    deleteWeek: (id) => tx(() => {
      const files = q.storedNamesForWeek.all(id).map((r) => r.stored_name);
      const { changes } = q.deleteWeek.run(id);
      return changes ? files : null;
    }),
    addProof: (weekId, f) => Number(q.insertProof.run(weekId, f.originalName, f.storedName, f.mime, f.size).lastInsertRowid),
    getProof: (id) => q.oneProof.get(id) || null,
    deleteProof: (id) => q.deleteProof.run(id).changes > 0,

    // ---- transactions ----
    listTransactions: () => q.allTx.all().map(txOut),
    addTransaction: (t) => {
      const id = Number(q.insertTx.run(t.date, t.source, t.kind, t.vendor || '', t.category || '', t.description || '',
        t.amount, t.balanceAfter ?? null, t.reference || '', t.remarks || '', null).lastInsertRowid);
      return txOut(q.oneTx.get(id));
    },
    deleteTransaction: (id) => q.deleteTx.run(id).changes > 0,

    // ---- raw data for analytics ----
    itemLines: () => q.allItemLines.all(),
    water: () => q.allWater.all(),

    // ---- market watch (F13) and plans (F12) ----
    addMarketCheck: (kind, payload, model, searches) => Number(db.prepare('INSERT INTO market_checks (kind, payload, model, searches) VALUES (?, ?, ?, ?)')
      .run(kind, JSON.stringify(payload), model || '', searches || 0).lastInsertRowid),
    latestMarket: (kind) => {
      const r = db.prepare('SELECT * FROM market_checks WHERE kind = ? ORDER BY id DESC LIMIT 1').get(kind);
      return r ? { id: r.id, createdAt: r.created_at, model: r.model, searches: r.searches, ...JSON.parse(r.payload) } : null;
    },
    savePlan: (quarter, data, ai, model) => Number(db.prepare('INSERT INTO plans (quarter, data, ai, model) VALUES (?, ?, ?, ?)')
      .run(quarter, JSON.stringify(data), ai ? JSON.stringify(ai) : null, model || '').lastInsertRowid),
    listPlans: () => db.prepare('SELECT * FROM plans ORDER BY id DESC').all()
      .map((r) => ({ id: r.id, quarter: r.quarter, createdAt: r.created_at, model: r.model, data: JSON.parse(r.data), ai: r.ai ? JSON.parse(r.ai) : null })),

    // ---- imports ----
    listImports: () => q.allImports.all().map((i) => ({ id: i.id, fileName: i.file_name, importedAt: i.imported_at, summary: JSON.parse(i.summary) })),
    findImportByHash: (hash) => q.importByHash.get(hash) || null,

    /** Count how many parsed rows are new vs already stored. */
    planImport(parsed) {
      const existingItems = q.allItemLines.all().map((r) => itemKey(r.date, r.name, r.qty, r.qty * r.price));
      const newItems = onlyNew(parsed.items, (r) => itemKey(r.date, r.name, r.qty, r.qty * r.price), existingItems);
      const newTx = onlyNew(parsed.transactions, txKey, q.allTx.all().map(txKey));
      const newWater = onlyNew(parsed.water, waterKey, q.allWater.all().map(waterKey));
      return { items: newItems, transactions: newTx, water: newWater };
    },

    /** Write a planned import inside one transaction. Items are grouped into weeks (Monday start). */
    commitImport({ fileName, fileHash, plan, weekOf }) {
      return tx(() => {
        const summary = { items: plan.items.length, transactions: plan.transactions.length, water: plan.water.length, weeksCreated: 0 };
        const importId = Number(q.insertImport.run(fileName, fileHash, '{}').lastInsertRowid);
        const byWeek = new Map();
        for (const it of plan.items) {
          const wk = weekOf(it.date);
          if (!byWeek.has(wk)) byWeek.set(wk, []);
          byWeek.get(wk).push(it);
        }
        for (const [wk, list] of byWeek) {
          let week = q.weekByDate.get(wk);
          if (!week) {
            const id = Number(q.insertWeek.run(wk, '', importId).lastInsertRowid);
            week = { id }; summary.weeksCreated++;
          }
          let pos = q.maxPos.get(week.id).p + 1;
          for (const it of list) q.insertItem.run(week.id, pos++, it.name, it.qty, it.price, it.date, it.note || '', importId);
        }
        for (const t of plan.transactions) {
          q.insertTx.run(t.date, t.source, t.kind, t.vendor, t.category, t.description, t.amount, t.balanceAfter ?? null, t.reference, t.remarks, importId);
        }
        for (const w of plan.water) q.insertWater.run(w.date, w.pcs, w.amount, importId);
        db.prepare('UPDATE imports SET summary = ? WHERE id = ?').run(JSON.stringify(summary), importId);
        return { id: importId, ...summary };
      });
    },

    /** Remove everything an import added. Returns false if the import does not exist. */
    undoImport(id) {
      return tx(() => {
        if (!q.oneImport.get(id)) return false;
        db.prepare('DELETE FROM items WHERE import_id = ?').run(id);
        db.prepare('DELETE FROM transactions WHERE import_id = ?').run(id);
        db.prepare('DELETE FROM water_deliveries WHERE import_id = ?').run(id);
        // weeks the import created that are now empty
        db.prepare(`DELETE FROM weeks WHERE import_id = ?
                    AND NOT EXISTS (SELECT 1 FROM items WHERE week_id = weeks.id)
                    AND NOT EXISTS (SELECT 1 FROM proofs WHERE week_id = weeks.id)`).run(id);
        db.prepare('DELETE FROM imports WHERE id = ?').run(id);
        return true;
      });
    },
  };
}

module.exports = { openDb, createRepo };

// Express application: REST API + static frontend.
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { createRepo } = require('./db');
const { parseWeekBody, parseTransactionBody } = require('./validate');
const { parseWorkbook } = require('./importer');
const { buildAnalytics } = require('./analytics');
const { classify } = require('./categories');
const { createAi } = require('./ai');
const { createBackup, restoreBackup } = require('./backup');
const planner = require('./planner');
const { openDb, createRepo: makeRepo } = require('./db');
const VERSION = require('../package.json').version;
const { buildWorkbook } = require('./excel');

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'application/pdf']);
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/heic': '.heic', 'application/pdf': '.pdf' };
const MAX_FILE_MB = 15;

function basicAuth(user, pass) {
  const expected = Buffer.from(`${user}:${pass}`);
  return (req, res, next) => {
    const [scheme, encoded] = (req.headers.authorization || '').split(' ');
    const given = scheme === 'Basic' && encoded ? Buffer.from(encoded, 'base64') : Buffer.alloc(0);
    if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) return next();
    res.set('WWW-Authenticate', 'Basic realm="Inventory Tracker"').status(401).send('Authentication required');
  };
}

// Monday of the week a date falls in (YYYY-MM-DD)
function weekStart(date) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

function createApp({ db, uploadDir, auth, ai = createAi({ apiKey: '' }) } = {}) {
  const repo = createRepo(db);
  fs.mkdirSync(uploadDir, { recursive: true });

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    next();
  });
  if (auth?.user && auth?.pass) app.use(basicAuth(auth.user, auth.pass));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (req, file, cb) => cb(null, crypto.randomUUID() + (EXT[file.mimetype] || '')),
    }),
    limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 10 },
    fileFilter: (req, file, cb) => {
      if (ALLOWED_TYPES.has(file.mimetype)) return cb(null, true);
      const err = new Error(`"${file.originalname}" is not supported. Upload an image (JPG, PNG, WEBP, HEIC) or a PDF.`);
      err.status = 400;
      cb(err);
    },
  });

  const idParam = (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) { res.status(400).json({ error: 'Invalid id.' }); return null; }
    return id;
  };
  const removeFile = (name) => fs.promises.unlink(path.join(uploadDir, path.basename(name))).catch(() => {});

  // ---- Weeks ----
  app.get('/api/weeks', (req, res) => res.json(repo.listWeeks()));

  app.get('/api/weeks/:id', (req, res) => {
    const id = idParam(req, res); if (!id) return;
    const w = repo.getWeek(id);
    w ? res.json(w) : res.status(404).json({ error: 'Week not found.' });
  });

  app.post('/api/weeks', (req, res) => {
    const { value, error } = parseWeekBody(req.body);
    if (error) return res.status(400).json({ error });
    const id = repo.createWeek(value);
    res.status(201).json(repo.getWeek(id));
  });

  app.put('/api/weeks/:id', (req, res) => {
    const id = idParam(req, res); if (!id) return;
    const { value, error } = parseWeekBody(req.body, { partial: true });
    if (error) return res.status(400).json({ error });
    if (!repo.updateWeek(id, value)) return res.status(404).json({ error: 'Week not found.' });
    res.json(repo.getWeek(id));
  });

  app.delete('/api/weeks/:id', async (req, res) => {
    const id = idParam(req, res); if (!id) return;
    const files = repo.deleteWeek(id);
    if (!files) return res.status(404).json({ error: 'Week not found.' });
    await Promise.all(files.map(removeFile));
    res.status(204).end();
  });

  // ---- Payment proofs ----
  app.post('/api/weeks/:id/proofs', (req, res, next) => {
    const id = idParam(req, res); if (!id) return;
    if (!repo.getWeek(id)) return res.status(404).json({ error: 'Week not found.' });
    upload.array('files', 10)(req, res, (err) => {
      if (err) {
        (req.files || []).forEach((f) => removeFile(f.filename));
        if (err instanceof multer.MulterError) {
          err.status = 400;
          if (err.code === 'LIMIT_FILE_SIZE') err.message = `Each file must be under ${MAX_FILE_MB} MB.`;
        }
        return next(err);
      }
      if (!req.files?.length) return res.status(400).json({ error: 'No file received.' });
      for (const f of req.files) {
        repo.addProof(id, { originalName: f.originalname.slice(0, 255), storedName: f.filename, mime: f.mimetype, size: f.size });
      }
      res.status(201).json(repo.getWeek(id));
    });
  });

  app.get('/api/proofs/:id', (req, res) => {
    const id = idParam(req, res); if (!id) return;
    const p = repo.getProof(id);
    if (!p) return res.status(404).json({ error: 'File not found.' });
    const disposition = req.query.download ? 'attachment' : 'inline';
    res.set('Content-Type', p.mime);
    res.set('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(p.original_name)}`);
    res.sendFile(path.join(uploadDir, path.basename(p.stored_name)), (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'File is missing on disk.' });
    });
  });

  app.delete('/api/proofs/:id', async (req, res) => {
    const id = idParam(req, res); if (!id) return;
    const p = repo.getProof(id);
    if (!p) return res.status(404).json({ error: 'File not found.' });
    repo.deleteProof(id);
    await removeFile(p.stored_name);
    res.status(204).end();
  });

  // ---- Payments (card, petty cash, cash received, balance counts) ----
  app.get('/api/transactions', (req, res) => res.json(repo.listTransactions()));

  app.post('/api/transactions', (req, res) => {
    const { value, error } = parseTransactionBody(req.body);
    if (error) return res.status(400).json({ error });
    if (value.kind === 'expense' && (!value.vendor || !value.category)) {
      const auto = classify(`${value.vendor} ${value.description}`, value.vendor);
      value.vendor ||= auto.vendor; value.category ||= auto.category;
    }
    if (value.kind === 'topup') value.category ||= 'Cash received';
    if (value.kind === 'balance') value.category ||= 'Balance check';
    res.status(201).json(repo.addTransaction(value));
  });

  app.delete('/api/transactions/:id', (req, res) => {
    const id = idParam(req, res); if (!id) return;
    repo.deleteTransaction(id) ? res.status(204).end() : res.status(404).json({ error: 'Payment not found.' });
  });

  // ---- Import from Excel: 1) preview, 2) confirm ----
  const previews = new Map(); // token -> { parsed, fileName, hash, expires }
  const xlsxUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
      if (/\.(xlsx|csv)$/i.test(file.originalname)) return cb(null, true);
      const err = new Error(/\.xls$/i.test(file.originalname)
        ? 'This is an old .xls file. Open it in Excel and use File → Save As → Excel Workbook (.xlsx), then upload that.'
        : 'Please upload an Excel workbook (.xlsx) or a CSV file.');
      err.status = 400; cb(err);
    },
  });

  // Reads an uploaded workbook and keeps it for 30 minutes so it can be committed later
  async function readUpload(req, res) {
    if (!req.file) { res.status(400).json({ error: 'No file received.' }); return null; }
    let parsed;
    try { parsed = await parseWorkbook(req.file.buffer, req.file.originalname); }
    catch { res.status(400).json({ error: 'This file could not be read. Check that it is a real Excel (.xlsx) or CSV file.' }); return null; }
    for (const [k, v] of previews) if (v.expires < Date.now()) previews.delete(k);
    const hash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    const token = crypto.randomUUID();
    previews.set(token, { parsed, fileName: req.file.originalname, hash, expires: Date.now() + 30 * 60 * 1000 });
    return { parsed, hash, token };
  }
  const withUpload = (handler) => (req, res, next) => {
    xlsxUpload.single('file')(req, res, async (err) => {
      if (err) { if (err instanceof multer.MulterError) err.status = 400; return next(err); }
      try { await handler(req, res); } catch (e) { next(e); }
    });
  };

  app.post('/api/import/preview', withUpload(async (req, res) => {
    const u = await readUpload(req, res); if (!u) return;
    const plan = repo.planImport(u.parsed);
    const same = repo.findImportByHash(u.hash);
    res.json({
      token: u.token, fileName: req.file.originalname, sheets: u.parsed.sheets,
      found: { items: u.parsed.items.length, transactions: u.parsed.transactions.length, water: u.parsed.water.length },
      new: { items: plan.items.length, transactions: plan.transactions.length, water: plan.water.length },
      alreadyImported: same ? { id: same.id, importedAt: same.imported_at } : null,
    });
  }));

  // F9 Quick analysis: analytics for the file only, in a throwaway in-memory database
  app.post('/api/analyze', withUpload(async (req, res) => {
    const u = await readUpload(req, res); if (!u) return;
    const tmp = openDb(':memory:');
    try {
      const tmpRepo = makeRepo(tmp);
      tmpRepo.commitImport({ fileName: req.file.originalname, fileHash: u.hash, plan: tmpRepo.planImport(u.parsed), weekOf: weekStart });
      const analytics = buildAnalytics(tmpRepo, 'all');
      analytics.alerts = planner.priceAlerts(tmpRepo);
      res.json({ token: u.token, fileName: req.file.originalname, sheets: u.parsed.sheets, analytics,
        found: { items: u.parsed.items.length, transactions: u.parsed.transactions.length, water: u.parsed.water.length } });
    } finally { tmp.close(); }
  }));

  app.post('/api/import/commit', (req, res) => {
    const p = previews.get(req.body?.token);
    if (!p) return res.status(400).json({ error: 'This preview has expired. Please upload the file again.' });
    previews.delete(req.body.token);
    const plan = repo.planImport(p.parsed);
    if (!plan.items.length && !plan.transactions.length && !plan.water.length) {
      return res.status(409).json({ error: 'Everything in this file is already in the app. Nothing new to import.' });
    }
    const result = repo.commitImport({ fileName: p.fileName, fileHash: p.hash, plan, weekOf: weekStart });
    res.status(201).json(result);
  });

  app.get('/api/imports', (req, res) => res.json(repo.listImports()));

  app.delete('/api/imports/:id', (req, res) => {
    const id = idParam(req, res); if (!id) return;
    repo.undoImport(id) ? res.status(204).end() : res.status(404).json({ error: 'Import not found.' });
  });

  // ---- Analytics ----
  app.get('/api/analytics', (req, res) => {
    const year = /^\d{4}$/.test(String(req.query.year)) ? String(req.query.year) : 'all';
    const a = buildAnalytics(repo, year);
    a.alerts = planner.priceAlerts(repo);
    res.json(a);
  });

  // ---- Status ----
  app.get('/api/status', (req, res) => res.json({ ai: { enabled: ai.enabled, model: ai.enabled ? ai.model : null }, version: VERSION }));

  // ---- F3 / F4 Backup and restore ----
  app.get('/api/backup', (req, res, next) => {
    try {
      const buf = createBackup(db, uploadDir, VERSION);
      const today = new Date().toISOString().slice(0, 10);
      res.set('Content-Type', 'application/zip');
      res.set('Content-Disposition', `attachment; filename="inventory-backup-${today}.zip"`);
      res.send(buf);
    } catch (e) { next(e); }
  });
  const zipUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024 * 1024, files: 1 } });
  app.post('/api/restore', (req, res, next) => {
    zipUpload.single('file')(req, res, (err) => {
      if (err) { if (err instanceof multer.MulterError) err.status = 400; return next(err); }
      if (!req.file) return res.status(400).json({ error: 'No file received.' });
      try { res.json(restoreBackup(db, uploadDir, req.file.buffer)); } catch (e) { next(e); }
    });
  });

  // ---- F13 Market watch ----
  app.get('/api/market', (req, res) => res.json(planner.marketState(repo, ai)));
  app.post('/api/market/check', async (req, res, next) => {
    try { res.json(await planner.runMarketCheck(repo, ai, req.body?.items)); } catch (e) { next(e); }
  });

  // ---- F12 Quarterly optimization plan ----
  const planResponse = (quarter) => {
    const plan = planner.computePlan(repo, quarter);
    const history = planner.planHistory(repo);
    if (plan.empty) return { plan, history, ai: { enabled: ai.enabled, model: ai.enabled ? ai.model : null } };
    const saved = repo.listPlans().find((p) => p.quarter === plan.target && p.ai);
    return {
      plan, history, ai: { enabled: ai.enabled, model: ai.enabled ? ai.model : null },
      recommendations: saved ? { ...saved.ai, savedAt: saved.createdAt } : planner.ruleRecommendations(plan, ai.enabled),
    };
  };
  const quarterParam = (q) => (/^\d{4}-Q[1-4]$/.test(String(q || '')) ? String(q) : null);
  app.get('/api/plan', (req, res) => res.json(planResponse(quarterParam(req.query.quarter))));
  app.post('/api/plan/save', (req, res) => {
    const plan = planner.computePlan(repo, quarterParam(req.body?.quarter));
    if (plan.empty) return res.status(400).json({ error: plan.message });
    repo.savePlan(plan.target, plan, null, '');
    res.status(201).json(planResponse(plan.target));
  });
  app.post('/api/plan/recommend', async (req, res, next) => {
    try {
      const plan = planner.computePlan(repo, quarterParam(req.body?.quarter));
      if (plan.empty) return res.status(400).json({ error: plan.message });
      const rec = await planner.aiRecommendations(repo, ai, plan);
      repo.savePlan(plan.target, plan, rec, ai.model);
      res.status(201).json(planResponse(plan.target));
    } catch (e) { next(e); }
  });

  // ---- F14 usual prices for the Weeks editor ----
  app.get('/api/prices/usual', (req, res) => res.json(planner.usualPrices(repo)));

  // ---- Excel export ----
  app.get('/api/export.xlsx', async (req, res, next) => {
    try {
      const currency = String(req.query.currency || 'AED').replace(/[^A-Z]/gi, '').slice(0, 5).toUpperCase() || 'AED';
      const buf = await buildWorkbook(repo.listWeeks(), currency, repo.listTransactions(), repo.water());
      const today = new Date().toISOString().slice(0, 10);
      res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.set('Content-Disposition', `attachment; filename="Inventory ${today}.xlsx"`);
      res.send(Buffer.from(buf));
    } catch (e) { next(e); }
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500 && !err.public) console.error(err);
    res.status(status).json({ error: status >= 500 && !err.public ? 'Something went wrong on the server.' : err.message });
  });

  return app;
}

module.exports = { createApp, weekStart };

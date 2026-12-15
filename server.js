// Entry point: checks Node.js, reads settings (.env optional), starts the server.
const fs = require('node:fs');
const path = require('node:path');

// 1. Node.js 22.13+ is needed for the built-in SQLite module
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`\nNode.js 22.13 or newer is needed (you have ${process.versions.node}).`);
  console.error('In GitHub Codespaces run:  nvm install 22   then  npm install  and  npm start');
  console.error('On your computer: install the LTS version from https://nodejs.org\n');
  process.exit(1);
}

// 2. Optional .env file (KEY=value lines). Settings already set in the environment win.
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined && value !== '') process.env[m[1]] = value;
  }
}

// 3. Hide Node's "SQLite is experimental" notice
process.removeAllListeners('warning');
process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.warn(w); });

const { openDb } = require('./src/db');
const { createApp } = require('./src/app');
const { createAi } = require('./src/ai');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');

const db = openDb(path.join(DATA_DIR, 'inventory.db'));
const ai = createAi();
const app = createApp({
  db,
  uploadDir: UPLOAD_DIR,
  auth: { user: process.env.APP_USER, pass: process.env.APP_PASSWORD },
  ai,
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Inventory Tracker running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(ai.enabled
    ? `AI features: on (model ${ai.model})`
    : 'AI features: off. Add ANTHROPIC_API_KEY to switch on market watch and written recommendations (docs/AI_SETUP.md).');
  if (!process.env.APP_PASSWORD && HOST !== '127.0.0.1' && HOST !== 'localhost') {
    console.warn('Warning: the app is reachable from your network without a password. Set APP_USER and APP_PASSWORD.');
  }
});

const shutdown = () => server.close(() => { db.close(); process.exit(0); });
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

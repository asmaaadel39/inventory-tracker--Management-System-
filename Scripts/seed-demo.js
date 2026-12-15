// Fills a separate demo database with made-up data and starts the app on it, so you can try
// everything (or take screenshots) without touching your real data.
//   Usage:  npm run demo      then open http://localhost:3000
// Your real data in ./data is not used or changed.
const path = require('node:path');
const fs = require('node:fs');
const { openDb, createRepo } = require('../src/db');

const DATA_DIR = path.join(__dirname, '..', 'demo-data');
fs.rmSync(DATA_DIR, { recursive: true, force: true });
const repo = createRepo(openDb(path.join(DATA_DIR, 'inventory.db')));

let seed = 42;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const iso = (d) => d.toISOString().slice(0, 10);

const PRODUCTS = [
  ['Arabica coffee beans 1kg', 92, 0.25], ['Oat milk 1L', 14.5, 0.7], ['Sparkling water 6x330ml', 18, 0.6],
  ['Dark chocolate bar 40g', 4.5, 0.8], ['Protein bar peanut 45g', 16.5, 0.7], ['Mixed nuts 300g', 32, 0.35],
  ['Green tea 25 bags', 12.75, 0.3], ['Kitchen towels 4 rolls', 14.95, 0.4], ['Bananas 1kg', 7.5, 0.6],
  ['Greek yogurt drink 225ml', 6.6, 0.5], ['Cola zero 6x330ml', 12, 0.6], ['Dish soap 750ml', 9.25, 0.2],
  ['A4 paper 500 sheets', 22.9, 0.15], ['Garbage bags 30 pcs', 8.95, 0.25], ['Apples 1kg', 8.25, 0.5],
];

const start = new Date(Date.UTC(2025, 0, 6));
const end = new Date();
let price = Object.fromEntries(PRODUCTS.map(([n, p]) => [n, p]));
let pettyBal = 0;
repo.addTransaction({ date: iso(start), source: 'Petty cash', kind: 'balance', category: 'Balance carried forward', description: 'Opening balance', amount: 150 });
pettyBal = 150;

for (let d = new Date(start); d < end; d.setUTCDate(d.getUTCDate() + 7)) {
  const date = iso(d);
  if (d.getUTCDate() <= 7 && rnd() < 0.5) Object.keys(price).forEach((k) => { if (rnd() < 0.15) price[k] = +(price[k] * (1 + (rnd() - 0.3) * 0.2)).toFixed(2); });
  const items = PRODUCTS.filter(([, , p]) => rnd() < p).map(([n]) => ({ name: n, qty: 1 + Math.floor(rnd() * 4), price: price[n], date }));
  items.push({ name: 'Service fee', qty: 1, price: 3.9, date });
  repo.createWeek({ date, items });
  const total = items.reduce((a, i) => a + i.qty * i.price, 0);
  repo.addTransaction({ date, source: 'Debit card', kind: 'expense', vendor: pick(['Quickmart', 'Quickmart', 'Shopline']), category: 'Office supplies & pantry', description: 'Weekly order', amount: +total.toFixed(2), reference: String(400000 + Math.floor(rnd() * 99999)) });
  if (d.getUTCDate() <= 7) {
    repo.addTransaction({ date, source: 'Petty cash', kind: 'topup', category: 'Cash received', description: 'Monthly petty cash top-up', amount: 500 });
    pettyBal += 500;
  }
  const spends = [['Corner Bakery', 'Office supplies & pantry', 'Pastries for the team', 30, 90], ['Water Co.', 'Drinking water', 'Water bottles', 21, 21], ['Green Care', 'Plants', 'Plants maintenance', 150, 150], ['City Taxi', 'Transport & delivery', 'Taxi to the bank', 25, 60], ['Corner Bakery', 'Celebrations & gifts', 'Birthday cake', 90, 160]];
  for (const [vendor, category, description, lo, hi] of spends) {
    if (rnd() < (hi > 100 ? 0.12 : 0.35)) {
      const amount = +(lo + rnd() * (hi - lo)).toFixed(2);
      repo.addTransaction({ date, source: 'Petty cash', kind: 'expense', vendor, category, description, amount });
      pettyBal -= amount;
    }
  }
  if (rnd() < 0.08) { // an occasional cash count that is slightly off
    const counted = +(pettyBal + (rnd() - 0.5) * 30).toFixed(2);
    repo.addTransaction({ date, source: 'Petty cash', kind: 'balance', category: 'Balance check', description: 'Cash count', amount: counted });
    pettyBal = counted;
  }
}
// Water deliveries: roughly weekly
const { DatabaseSync } = require('node:sqlite');
const raw = new DatabaseSync(path.join(DATA_DIR, 'inventory.db'));
const ins = raw.prepare('INSERT INTO water_deliveries (date, pcs, amount) VALUES (?, ?, ?)');
for (let d = new Date(start); d < end; d.setUTCDate(d.getUTCDate() + 7)) {
  if (rnd() < 0.8) { const pcs = 1 + Math.floor(rnd() * 3); ins.run(iso(d), pcs, pcs * 10.5); }
}
raw.close();
console.log('Demo data created (made-up figures). Starting the app on it…');
process.env.DATA_DIR = DATA_DIR;
process.env.UPLOAD_DIR = path.join(__dirname, '..', 'demo-uploads');
require('../server');

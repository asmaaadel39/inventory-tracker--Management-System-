// Computes the Analytics page from what is stored. Everything is calculated on request,
// so new weeks, payments and imports show up immediately.
const round2 = (n) => Math.round(n * 100) / 100;
const FEE_RE = /\b(fees?|vat|tax|shipping|delivery|dekiver|service charge|tips?)\b/i;
const DISCOUNT_RE = /\b(discount|promo|voucher|coupon|refund)\b/i;

const monthOf = (d) => d.slice(0, 7);
const yearOf = (d) => d.slice(0, 4);
const itemKey = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function sumBy(rows, keyFn, valFn) {
  const m = new Map();
  for (const r of rows) { const k = keyFn(r); m.set(k, (m.get(k) || 0) + valFn(r)); }
  return m;
}
const toList = (m, limit) => [...m].map(([name, value]) => ({ name, value: round2(value) }))
  .sort((a, b) => b.value - a.value).slice(0, limit);

function monthsBetween(a, b) {
  const out = [];
  let [y, m] = a.split('-').map(Number);
  const [y2, m2] = b.split('-').map(Number);
  while (y < y2 || (y === y2 && m <= m2)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}

// Line kind: item, fee or discount
const kindOf = (name, price) => (price < 0 || DISCOUNT_RE.test(name) ? 'discount' : FEE_RE.test(name) ? 'fee' : 'item');

/**
 * Groups purchase rows into products. Names written differently are merged when one is a
 * shorter form of exactly one other ("Oat milk" → "Oat milk 1L Organic"). Returns
 * [{ key, name, names: Map, rows }] with rows sorted by date. Rows need { name, date }.
 */
function groupProducts(rows) {
  const groups = new Map();
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const k = itemKey(r.name);
    if (!k) continue;
    const g = groups.get(k) || { key: k, tokens: new Set(k.split(' ')), names: new Map(), rows: [] };
    g.names.set(r.name, (g.names.get(r.name) || 0) + 1);
    g.rows.push(r);
    groups.set(k, g);
  }
  const list = [...groups.values()].sort((a, b) => a.tokens.size - b.tokens.size);
  const parent = new Map();
  const root = (k) => { while (parent.has(k)) k = parent.get(k); return k; };
  const contains = (big, small) => [...small].every((t) => big.has(t));
  for (const g of list) {
    if (g.tokens.size < 2) continue;
    const cands = list.filter((o) => o !== g && o.tokens.size > g.tokens.size && contains(o.tokens, g.tokens));
    if (!cands.length) continue;
    const nested = cands.every((c, i) => i === 0 || contains(c.tokens, cands[i - 1].tokens));
    if (nested) parent.set(g.key, cands[0].key);
  }
  const prod = new Map();
  for (const g of list) {
    const k = root(g.key);
    const p = prod.get(k) || { key: k, names: new Map(), rows: [], aliases: new Set() };
    for (const [n, c] of g.names) p.names.set(n, (p.names.get(n) || 0) + c);
    p.rows.push(...g.rows); p.aliases.add(g.key);
    prod.set(k, p);
  }
  return [...prod.values()].map((p) => {
    p.rows.sort((a, b) => a.date.localeCompare(b.date));
    p.name = [...p.names].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
    return p;
  });
}

function years(repo) {
  const s = new Set();
  repo.itemLines().forEach((r) => s.add(yearOf(r.date)));
  repo.listTransactions().forEach((t) => s.add(yearOf(t.date)));
  repo.water().forEach((w) => s.add(yearOf(w.date)));
  return [...s].sort().reverse();
}

function purchases(lines) {
  const rows = lines.map((r) => ({ ...r, line: r.qty * r.price, kind: kindOf(r.name, r.price) }));
  const items = rows.filter((r) => r.kind === 'item');
  const total = rows.reduce((a, r) => a + r.line, 0);
  const fees = rows.filter((r) => r.kind === 'fee').reduce((a, r) => a + r.line, 0);
  const discounts = rows.filter((r) => r.kind === 'discount').reduce((a, r) => a + r.line, 0);
  const orders = new Set(rows.map((r) => r.date)).size;

  const monthly = new Map();
  for (const r of rows) {
    const m = monthOf(r.date);
    const o = monthly.get(m) || { month: m, items: 0, fees: 0, discounts: 0, total: 0, orders: new Set() };
    o[r.kind === 'item' ? 'items' : r.kind === 'fee' ? 'fees' : 'discounts'] += r.line;
    o.total += r.line; o.orders.add(r.date);
    monthly.set(m, o);
  }

  const prod = groupProducts(items);
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const products = prod.map((p) => {
    p.rows.sort((a, b) => a.date.localeCompare(b.date));
    const spend = p.rows.reduce((a, r) => a + r.line, 0);
    const qty = p.rows.reduce((a, r) => a + r.qty, 0);
    const prices = p.rows.filter((r) => r.qty > 0 && r.price > 0);
    const edge = prices.length >= 4 ? 2 : 1; // average two purchases at each end when possible, to smooth one-off prices
    const firstUnit = prices.length ? avg(prices.slice(0, edge).map((r) => r.price)) : null;
    const lastUnit = prices.length ? avg(prices.slice(-edge).map((r) => r.price)) : null;
    return {
      name: p.name, spend: round2(spend), qty: round2(qty), orders: new Set(p.rows.map((r) => r.date)).size,
      avgUnit: qty ? round2(spend / qty) : 0,
      firstUnit: firstUnit === null ? null : round2(firstUnit), lastUnit: lastUnit === null ? null : round2(lastUnit),
      firstDate: prices[0]?.date || null, lastDate: prices.at(-1)?.date || null,
      change: firstUnit ? round2(((lastUnit - firstUnit) / firstUnit) * 100) : null,
      variants: p.names.size,
    };
  });

  return {
    total: round2(total), items: round2(total - fees - discounts), fees: round2(fees), discounts: round2(discounts),
    orders, lines: items.length, avgOrder: orders ? round2(total / orders) : 0, uniqueItems: products.length,
    monthly: [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month))
      .map((o) => ({ month: o.month, items: round2(o.items), fees: round2(o.fees), discounts: round2(o.discounts), total: round2(o.total), orders: o.orders.size })),
    topBySpend: [...products].sort((a, b) => b.spend - a.spend).slice(0, 12),
    topByQty: [...products].sort((a, b) => b.qty - a.qty).slice(0, 12),
    priceChanges: products.filter((p) => p.orders >= 3 && p.change !== null && Math.abs(p.change) >= 5 && p.firstDate !== p.lastDate)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 10),
  };
}

function payments(allTx, year) {
  const inYear = (t) => year === 'all' || yearOf(t.date) === year;
  const tx = allTx.filter(inYear);
  const spend = tx.filter((t) => t.kind === 'expense');
  const sources = [...new Set(allTx.map((t) => t.source))].sort((a, b) => (a === 'Debit card' ? -1 : b === 'Debit card' ? 1 : a.localeCompare(b)));

  const monthly = new Map();
  for (const t of spend) {
    const m = monthOf(t.date);
    const o = monthly.get(m) || { month: m, total: 0, bySource: {} };
    o.total += t.amount; o.bySource[t.source] = (o.bySource[t.source] || 0) + t.amount;
    monthly.set(m, o);
  }

  // Petty cash running balance, using counted balances as checkpoints
  const petty = allTx.filter((t) => t.source === 'Petty cash');
  let bal = null;
  const series = [], checks = [];
  for (const t of petty) {
    if (t.kind === 'balance') {
      if (bal !== null && Math.abs(bal - t.amount) > 0.01) checks.push({ date: t.date, expected: round2(bal), counted: round2(t.amount), diff: round2(t.amount - bal), note: [t.description, t.remarks].filter(Boolean).join(' · ') });
      bal = t.amount;
    } else if (t.kind === 'topup') {
      bal = (bal ?? 0) + t.amount;
      if (t.balanceAfter != null && Math.abs(bal - t.balanceAfter) > 0.01) {
        checks.push({ date: t.date, expected: round2(bal), counted: round2(t.balanceAfter), diff: round2(t.balanceAfter - bal), note: [t.description, t.remarks].filter(Boolean).join(' · ') });
        bal = t.balanceAfter;
      }
    } else bal = (bal ?? 0) - t.amount;
    series.push({ date: t.date, balance: round2(bal) });
  }
  // keep the last point of each day
  const daily = [...series.reduce((m, p) => m.set(p.date, p), new Map()).values()];

  return {
    total: round2(spend.reduce((a, t) => a + t.amount, 0)),
    count: spend.length,
    sources,
    bySource: toList(sumBy(spend, (t) => t.source, (t) => t.amount)),
    byVendor: toList(sumBy(spend, (t) => t.vendor || 'Other', (t) => t.amount), 10),
    byCategory: toList(sumBy(spend, (t) => t.category || 'Other', (t) => t.amount), 10),
    monthly: [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month))
      .map((o) => ({ month: o.month, total: round2(o.total), bySource: Object.fromEntries(Object.entries(o.bySource).map(([k, v]) => [k, round2(v)])) })),
    cashReceived: round2(tx.filter((t) => t.kind === 'topup' && t.source === 'Petty cash').reduce((a, t) => a + t.amount, 0)),
    pettyBalance: bal === null ? null : round2(bal),
    pettySeries: daily.filter((p) => year === 'all' || yearOf(p.date) === year),
    pettyChecks: checks.filter((c) => year === 'all' || yearOf(c.date) === year),
    largest: [...spend].sort((a, b) => b.amount - a.amount).slice(0, 5)
      .map((t) => ({ date: t.date, source: t.source, vendor: t.vendor, description: t.description, amount: t.amount })),
  };
}

function water(rows) {
  const monthly = new Map();
  for (const w of rows) {
    const m = monthOf(w.date);
    const o = monthly.get(m) || { month: m, pcs: 0, amount: 0 };
    o.pcs += w.pcs; o.amount += w.amount;
    monthly.set(m, o);
  }
  const pcs = rows.reduce((a, w) => a + w.pcs, 0);
  const amount = rows.reduce((a, w) => a + w.amount, 0);
  return {
    deliveries: rows.length, pcs, amount: round2(amount), perBottle: pcs ? round2(amount / pcs) : 0,
    monthly: [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month)).map((o) => ({ ...o, amount: round2(o.amount) })),
  };
}

function insights(p, pay, wat, prevTotal, yearLabel) {
  const out = [];
  const money = (n) => `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
  if (p.monthly.length >= 2) {
    const top = [...p.monthly].sort((a, b) => b.total - a.total)[0];
    out.push(`Your busiest month for purchases was ${monthName(top.month)}, at ${money(top.total)} across ${top.orders} orders.`);
  }
  if (p.topBySpend[0] && p.items > 0) {
    const t = p.topBySpend[0];
    out.push(`“${t.name}” is the biggest single item: ${money(t.spend)} (${Math.round((t.spend / p.items) * 100)}% of item spending), bought ${t.orders} times.`);
  }
  if (p.fees > 0 && p.items > 0) out.push(`Delivery and service fees added ${money(p.fees)} — ${((p.fees / p.items) * 100).toFixed(1)}% on top of the items themselves.${p.discounts < 0 ? ` Discounts saved ${money(-p.discounts)}.` : ''}`);
  const rise = p.priceChanges.find((c) => c.change > 0);
  if (rise) out.push(`“${rise.name}” went up ${rise.change}% in unit price, from ${money(rise.firstUnit)} to ${money(rise.lastUnit)}.`);
  if (pay.byVendor[0] && pay.total > 0) out.push(`${pay.byVendor[0].name} takes ${Math.round((pay.byVendor[0].value / pay.total) * 100)}% of all payments (${money(pay.byVendor[0].value)}).`);
  if (pay.pettyChecks.length) {
    const net = pay.pettyChecks.reduce((a, c) => a + c.diff, 0);
    out.push(`The petty cash count differed from the calculated balance ${pay.pettyChecks.length} time${pay.pettyChecks.length > 1 ? 's' : ''} (net ${net >= 0 ? '+' : ''}${money(net)}). See the balance checks below.`);
  }
  if (wat.pcs) out.push(`${wat.pcs} water bottles were delivered${yearLabel ? ` in ${yearLabel}` : ''}, about ${(wat.pcs / Math.max(wat.monthly.length, 1)).toFixed(1)} per month.`);
  if (prevTotal) {
    const ch = ((p.total - prevTotal) / prevTotal) * 100;
    out.push(`Purchases are ${ch >= 0 ? 'up' : 'down'} ${Math.abs(ch).toFixed(0)}% compared with the same months of the previous year.`);
  }
  return out;
}

function buildAnalytics(repo, year = 'all') {
  const allYears = years(repo);
  const y = year === 'all' || !allYears.includes(year) ? 'all' : year;
  const inYear = (d) => y === 'all' || yearOf(d) === y;
  const lines = repo.itemLines().filter((r) => inYear(r.date));
  const p = purchases(lines);
  const pay = payments(repo.listTransactions(), y);
  const wat = water(repo.water().filter((w) => inYear(w.date)));

  // Same months of the previous year, for comparison
  let prevTotal = null;
  if (y !== 'all' && p.monthly.length) {
    const prevYear = String(Number(y) - 1);
    const months = new Set(p.monthly.map((m) => `${prevYear}${m.month.slice(4)}`));
    const prev = repo.itemLines().filter((r) => months.has(monthOf(r.date)));
    if (prev.length) prevTotal = round2(prev.reduce((a, r) => a + r.qty * r.price, 0));
  }

  const allMonths = [...p.monthly.map((m) => m.month), ...pay.monthly.map((m) => m.month), ...wat.monthly.map((m) => m.month)].sort();
  const span = allMonths.length ? monthsBetween(allMonths[0], allMonths.at(-1)) : [];
  return {
    year: y, years: allYears, months: span, previousYearTotal: prevTotal,
    purchases: p, payments: pay, water: wat,
    insights: insights(p, pay, wat, prevTotal, y === 'all' ? '' : y),
  };
}

module.exports = { buildAnalytics, groupProducts, kindOf, itemKey, round2 };

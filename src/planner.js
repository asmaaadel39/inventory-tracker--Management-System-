// F12 quarterly optimization plan, F13 market watch, F14 price alerts.
// All plan numbers come from the formulas in docs/FUNCTIONS.md; Claude only writes recommendations around them.
const { groupProducts, kindOf, itemKey, round2 } = require('./analytics');
const { extractJson, isVerifiedUrl, AiError } = require('./ai');

const WEEKS_PER_QUARTER = 13;
const MARKET_MAX_AGE_DAYS = 30;
const MARKET_COOLDOWN_MIN = 10;

// ---------- quarter helpers ----------
const pad = (n) => String(n).padStart(2, '0');
const quarterOf = (date) => `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
const parseQ = (q) => { const m = /^(\d{4})-Q([1-4])$/.exec(q || ''); return m ? { y: +m[1], n: +m[2] } : null; };
const shiftQ = (q, k) => { const { y, n } = parseQ(q); const i = y * 4 + (n - 1) + k; return `${Math.floor(i / 4)}-Q${(i % 4) + 1}`; };
const quarterLabel = (q) => { const { y, n } = parseQ(q); return `Q${n} ${y}`; };
const quarterStart = (q) => { const { y, n } = parseQ(q); return `${y}-${pad((n - 1) * 3 + 1)}-01`; };
const quarterEnd = (q) => { const s = quarterStart(shiftQ(q, 1)); const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sum = (a, f = (x) => x) => a.reduce((t, x) => t + f(x), 0);
const sqlDate = (s) => new Date(/Z$|T/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
const daysAgo = (s) => (Date.now() - sqlDate(s).getTime()) / 86400000;

function purchaseRows(repo) {
  return repo.itemLines().map((r) => ({ name: r.name, qty: r.qty, price: r.price, date: r.date, line: r.qty * r.price, kind: kindOf(r.name, r.price) }));
}

// ---------- market data (F13) ----------
function recentMarket(repo) {
  const m = repo.latestMarket('prices');
  return m && daysAgo(m.createdAt) <= MARKET_MAX_AGE_DAYS ? m : null;
}

/** Cheapest verified market price for a product, or null. */
function marketPriceFor(product, market) {
  if (!market) return null;
  const keys = new Set([...product.aliases, itemKey(product.name)]);
  const found = (market.items || []).filter((i) => i.price > 0 && i.url && keys.has(itemKey(i.item)));
  if (!found.length) return null;
  const best = found.sort((a, b) => a.price - b.price)[0];
  return { price: best.price, store: best.store, product: best.product, pack: best.pack, url: best.url, checkedAt: market.createdAt };
}

// ---------- F12 plan ----------
function computePlan(repo, requestedQuarter) {
  const rows = purchaseRows(repo);
  if (!rows.length) return { empty: true, message: 'Add or import some purchases first: the plan is built from your history.' };
  const latest = rows.map((r) => r.date).sort().at(-1);
  const target = parseQ(requestedQuarter) ? requestedQuarter : shiftQ(quarterOf(latest), 1);
  let baseQ = shiftQ(target, -1);
  let note = null;
  const inQ = (q) => (r) => quarterOf(r.date) === q;
  let base = rows.filter(inQ(baseQ));
  if (!base.length) {
    const earlier = [...new Set(rows.map((r) => quarterOf(r.date)))].filter((q) => q < target).sort();
    if (!earlier.length) return { empty: true, target, targetLabel: quarterLabel(target), message: `There are no purchases before ${quarterLabel(target)} to plan from.` };
    note = `There are no purchases in ${quarterLabel(baseQ)}, so ${quarterLabel(earlier.at(-1))} is used as the baseline.`;
    baseQ = earlier.at(-1);
    base = rows.filter(inQ(baseQ));
  }
  const lyTarget = shiftQ(target, -4), lyBase = shiftQ(baseQ, -4);
  const prevQ = shiftQ(baseQ, -1);
  const baseItems = base.filter((r) => r.kind === 'item');
  const baseItemCost = sum(baseItems, (r) => r.line);
  const baseFees = sum(base.filter((r) => r.kind === 'fee'), (r) => r.line);
  const baseDiscounts = sum(base.filter((r) => r.kind === 'discount'), (r) => r.line);
  const baseSpend = sum(base, (r) => r.line);
  const baseOrders = new Set(base.map((r) => r.date)).size;
  const market = recentMarket(repo);

  const products = groupProducts(rows.filter((r) => r.kind === 'item'));
  const items = [], watch = [], savings = [];
  for (const p of products) {
    const inBase = p.rows.filter((r) => quarterOf(r.date) === baseQ);
    if (!inBase.length) continue;
    const baseQty = sum(inBase, (r) => r.qty);
    const lyT = sum(p.rows.filter((r) => quarterOf(r.date) === lyTarget), (r) => r.qty);
    const lyB = sum(p.rows.filter((r) => quarterOf(r.date) === lyBase), (r) => r.qty);
    const season = lyT > 0 && lyB > 0 ? Math.min(1.5, Math.max(0.5, lyT / lyB)) : 1;
    const priced = p.rows.filter((r) => r.price > 0 && r.qty > 0 && r.date <= quarterEnd(baseQ));
    const current = priced.length ? priced.at(-1).price : 0;
    const planned = round2(baseQty * season);
    const expected = planned * current;
    const mk = marketPriceFor(p, market);
    let saving = 0;
    if (mk && mk.price <= current * 0.97) {
      saving = (current - mk.price) * planned;
      savings.push({ type: 'market', item: p.name, saving: round2(saving), current: round2(current), market: mk.price, store: mk.store, url: mk.url, planned });
    }
    // Price-rise watch: first price in the last two quarters vs current
    const window = priced.filter((r) => [prevQ, baseQ].includes(quarterOf(r.date)));
    if (window.length >= 2) {
      const first = window[0].price, change = round2(((current - first) / first) * 100);
      if (change >= 5) watch.push({ item: p.name, from: round2(first), to: round2(current), change: round2(change), since: window[0].date });
    }
    items.push({ name: p.name, baseQty: round2(baseQty), season: round2(season), planned, unit: round2(current), expected: round2(expected), market: mk, saving: round2(saving) });
  }
  items.sort((a, b) => b.expected - a.expected);

  const expectedItems = sum(items, (i) => i.planned * i.unit);
  const expectedFees = baseItemCost > 0 ? baseFees * (expectedItems / baseItemCost) : 0;
  const expectedSpend = expectedItems + expectedFees;
  if (baseOrders > WEEKS_PER_QUARTER) {
    const extra = baseOrders - WEEKS_PER_QUARTER, perOrder = baseFees / baseOrders;
    savings.push({ type: 'orders', saving: round2(extra * perOrder), orders: baseOrders, weeks: WEEKS_PER_QUARTER, extra, feePerOrder: round2(perOrder) });
  }
  savings.sort((a, b) => b.saving - a.saving);
  const identified = sum(savings, (s) => s.saving);
  const targetBudget = expectedSpend - identified;

  return {
    empty: false,
    target, targetLabel: quarterLabel(target), period: { from: quarterStart(target), to: quarterEnd(target) },
    baseline: {
      quarter: baseQ, label: quarterLabel(baseQ), spend: round2(baseSpend), itemCost: round2(baseItemCost), fees: round2(baseFees),
      discounts: round2(baseDiscounts), orders: baseOrders, weeks: WEEKS_PER_QUARTER, note,
    },
    seasonal: rows.some((r) => quarterOf(r.date) === lyTarget),
    items, expectedItems: round2(expectedItems), expectedFees: round2(expectedFees), expectedSpend: round2(expectedSpend),
    savings, identifiedSavings: round2(identified), targetBudget: round2(targetBudget),
    changePct: baseSpend > 0 ? round2(((targetBudget - baseSpend) / baseSpend) * 100) : null,
    watch: watch.sort((a, b) => b.change - a.change),
    market: market ? { checkedAt: market.createdAt, matched: items.filter((i) => i.market).length } : null,
  };
}

/** Recommendations without AI, from the plan's own numbers. */
function ruleRecommendations(plan, aiEnabled) {
  const f = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const actions = [];
  for (const s of plan.savings) {
    if (s.type === 'market') actions.push({ title: `Buy ${s.item} at ${s.store}`, detail: `${s.store} lists it at ${f(s.market)} against the ${f(s.current)} you paid last. For the planned ${s.planned} units that is about ${f(s.saving)} less this quarter.`, saving: s.saving, effort: 'low' });
    if (s.type === 'orders') actions.push({ title: 'Combine small orders', detail: `${plan.baseline.label} had ${s.orders} orders in ${s.weeks} weeks, each paying about ${f(s.feePerOrder)} in fees. Ordering once a week saves about ${f(s.saving)}.`, saving: s.saving, effort: 'low' });
  }
  for (const w of plan.watch.slice(0, 3)) actions.push({ title: `Watch the price of ${w.item}`, detail: `Up ${Math.round(w.change)}% (from ${f(w.from)} to ${f(w.to)}) since ${day(w.since)}. Ask the supplier for a better price or compare alternatives.`, saving: null, effort: 'medium' });
  if (!plan.market) actions.push({ title: 'Compare prices with the market', detail: aiEnabled ? 'Run Market watch to find cheaper sources for your top items.' : 'Add an Anthropic API key (docs/AI_SETUP.md) and run Market watch to find cheaper sources for your top items.', saving: null, effort: 'low' });
  actions.push({ title: 'Keep the weekly routine automated', detail: `Use “Copy items from previous week” and the planned quantities (about ${f(plan.expectedItems / 13)} worth of items a week) as a standing order, and save this plan to compare with the actual spend at quarter end.`, saving: null, effort: 'low' });
  const summary = plan.identifiedSavings > 0
    ? `Planned spend for ${plan.targetLabel} is ${f(plan.expectedSpend)} at current prices. The savings found bring the target to ${f(plan.targetBudget)}${plan.changePct !== null ? `, ${plan.changePct <= 0 ? `${Math.abs(plan.changePct)}% below` : `${plan.changePct}% above`} ${plan.baseline.label}` : ''}.`
    : `Planned spend for ${plan.targetLabel} is ${f(plan.expectedSpend)} at current prices. No savings were found yet${plan.market ? '' : '. Market prices have not been checked'}.`;
  return { source: 'rules', summary, actions, risks: plan.watch.length ? [`${plan.watch.length} item(s) are getting more expensive.`] : [], sources: [] };
}

/** Plan vs actual for every saved plan (latest snapshot per quarter). */
function planHistory(repo) {
  const rows = purchaseRows(repo);
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set();
  return repo.listPlans().filter((p) => (seen.has(p.quarter) ? false : seen.add(p.quarter))).map((p) => {
    const inQ = rows.filter((r) => quarterOf(r.date) === p.quarter);
    const actual = inQ.length ? round2(sum(inQ, (r) => r.line)) : null;
    const finished = today > quarterEnd(p.quarter);
    return {
      id: p.id, quarter: p.quarter, label: quarterLabel(p.quarter), savedAt: p.createdAt, withAi: !!p.ai,
      target: p.data.targetBudget, expected: p.data.expectedSpend, baseline: p.data.baseline?.spend ?? null,
      actual, finished, difference: actual === null ? null : round2(actual - p.data.targetBudget),
    };
  });
}

// ---------- F13 market watch ----------
function suggestedItems(repo, limit = 8) {
  const rows = purchaseRows(repo).filter((r) => r.kind === 'item');
  if (!rows.length) return [];
  const latestQ = quarterOf(rows.map((r) => r.date).sort().at(-1));
  const recent = rows.filter((r) => [latestQ, shiftQ(latestQ, -1)].includes(quarterOf(r.date)));
  return groupProducts(recent).map((p) => {
    const priced = p.rows.filter((r) => r.price > 0 && r.qty > 0);
    return { name: p.name, spend: round2(sum(p.rows, (r) => r.line)), unit: priced.length ? round2(priced.at(-1).price) : null };
  }).sort((a, b) => b.spend - a.spend).slice(0, limit);
}

const storeFromUrl = (url) => { try { const h = new URL(url).hostname.replace(/^www\./, ''); return /carrefour/i.test(h) ? 'Carrefour' : /talabat/i.test(h) ? 'Talabat' : h; } catch { return ''; } };

async function runMarketCheck(repo, ai, names) {
  if (!ai.enabled) throw new AiError('AI is off. Add an Anthropic API key to check market prices (see docs/AI_SETUP.md).', 503);
  const last = repo.latestMarket('prices');
  if (last && daysAgo(last.createdAt) * 24 * 60 < MARKET_COOLDOWN_MIN) {
    throw new AiError('Checked a moment ago. The saved result is shown; you can check again in a few minutes.', 429);
  }
  const known = new Map(suggestedItems(repo, 50).map((i) => [itemKey(i.name), i]));
  const list = [...new Set((names || []).map(String).map((s) => s.trim()).filter(Boolean))].slice(0, 12);
  if (!list.length) throw new AiError('Choose at least one item to check.', 400);
  const today = new Date().toISOString().slice(0, 10);

  // 1. Prices (only the price sites)
  const priceAsk = await ai.ask({
    system: 'You are a purchasing assistant for an office in the UAE. You look up current retail prices with web search and report only what the search results show. You never guess a price.',
    prompt: `Today is ${today}. Find the current price of each item below on ${ai.domains.join(' and ')}. Search for the closest matching product (same size or pack where possible).

Items (with the unit price we paid last, in AED):
${list.map((n) => `- ${n}${known.get(itemKey(n))?.unit ? ` (we paid ${known.get(itemKey(n)).unit})` : ''}`).join('\n')}

Return ONLY a JSON object, no other text:
{"items":[{"item":"<exactly as written above>","store":"Carrefour or Talabat","product":"<product name as listed>","pack":"<size or pack>","price":<number in AED or null>,"url":"<the page where you saw the price>","note":"<short note, e.g. on offer, different size>"}]}
Give one entry per item and store found. If an item was not found, give price null. Use only prices you saw in the search results.`,
    search: { maxUses: 8, allowedDomains: ai.domains },
    maxTokens: 4000,
  });
  const parsed = extractJson(priceAsk.text);
  const wanted = new Map(list.map((n) => [itemKey(n), n]));
  let dropped = 0;
  const items = [];
  for (const raw of Array.isArray(parsed.items) ? parsed.items : []) {
    const name = wanted.get(itemKey(String(raw.item || '')));
    if (!name) continue;
    let price = Number(raw.price);
    let url = typeof raw.url === 'string' ? raw.url : '';
    if (!(price > 0) || !Number.isFinite(price)) price = null;
    if (price !== null && !isVerifiedUrl(url, priceAsk.sources)) { price = null; url = ''; dropped++; }
    items.push({
      item: name, store: String(raw.store || storeFromUrl(url) || '').slice(0, 40), product: String(raw.product || '').slice(0, 160),
      pack: String(raw.pack || '').slice(0, 60), price: price === null ? null : round2(price), url: price === null ? '' : url,
      note: String(raw.note || '').slice(0, 200),
    });
  }
  for (const n of list) if (!items.some((i) => i.item === n)) items.push({ item: n, store: '', product: '', pack: '', price: null, url: '', note: 'not found' });

  // 2. News (any site)
  const newsAsk = await ai.ask({
    system: 'You are a market analyst. You summarise recent news accurately and cite the page for each item.',
    prompt: `Today is ${today}. Find 3 to 5 recent news items (from the last 60 days if possible) about grocery, food and consumer goods prices, inflation or supply in ${ai.domains.some((d) => /\.ae|uae/.test(d)) ? 'the UAE' : 'the market'}, relevant to an office buying snacks, drinks and supplies.
Return ONLY a JSON object: {"news":[{"headline":"...","summary":"<one or two sentences>","source":"<publisher>","date":"<YYYY-MM-DD or empty>","url":"<page>"}]}`,
    search: { maxUses: 3 },
    maxTokens: 2000,
  });
  const newsParsed = extractJson(newsAsk.text);
  const news = (Array.isArray(newsParsed.news) ? newsParsed.news : [])
    .filter((n) => n && isVerifiedUrl(n.url, newsAsk.sources))
    .slice(0, 5)
    .map((n) => ({ headline: String(n.headline || '').slice(0, 200), summary: String(n.summary || '').slice(0, 400), source: String(n.source || '').slice(0, 80), date: String(n.date || '').slice(0, 10), url: n.url }));

  repo.addMarketCheck('prices', { items, dropped, domains: ai.domains }, ai.model, priceAsk.searches);
  repo.addMarketCheck('news', { news }, ai.model, newsAsk.searches);
  return marketState(repo, ai);
}

function marketState(repo, ai) {
  return {
    ai: { enabled: ai.enabled, model: ai.model, domains: ai.domains },
    suggestions: suggestedItems(repo),
    prices: repo.latestMarket('prices'),
    news: repo.latestMarket('news'),
  };
}

// ---------- F12 recommendations with Claude ----------
async function aiRecommendations(repo, ai, plan) {
  if (!ai.enabled) throw new AiError('AI is off. Add an Anthropic API key to get written recommendations (see docs/AI_SETUP.md).', 503);
  const cats = new Map();
  for (const t of repo.listTransactions()) {
    if (t.kind === 'expense' && quarterOf(t.date) === plan.baseline.quarter) cats.set(t.category || 'Other', (cats.get(t.category || 'Other') || 0) + t.amount);
  }
  const news = repo.latestMarket('news');
  const context = {
    targetQuarter: plan.targetLabel, baseline: plan.baseline,
    plan: { expectedSpend: plan.expectedSpend, expectedFees: plan.expectedFees, identifiedSavings: plan.identifiedSavings, targetBudget: plan.targetBudget, changeVsBaselinePct: plan.changePct },
    topItems: plan.items.slice(0, 15).map((i) => ({ item: i.name, plannedQty: i.planned, currentUnitPrice: i.unit, expectedCost: i.expected, bestMarketPrice: i.market ? { price: i.market.price, store: i.market.store, url: i.market.url } : null })),
    savingsFound: plan.savings, priceRises: plan.watch,
    otherSpendingByCategory: Object.fromEntries([...cats].map(([k, v]) => [k, round2(v)])),
    marketNews: (news?.news || []).map((n) => ({ headline: n.headline, summary: n.summary, url: n.url })),
    marketPricesCheckedAt: plan.market?.checkedAt || null,
  };
  const res = await ai.ask({
    system: 'You are an operations and purchasing analyst for a small office in the UAE. You help the office administrator spend less each quarter and automate routine admin work. Use the numbers you are given exactly; never invent prices or figures.',
    prompt: `Here is the purchasing plan for ${plan.targetLabel} (amounts in AED), calculated from the office's own history and the latest market research:

${JSON.stringify(context, null, 2)}

Write practical recommendations to bring next quarter's spend down. Base them on the savings found, the price rises, the market prices and news. You may search the web up to 3 times for current market context. Where it helps, include ways to automate or simplify the admin work (for example standing orders, a monthly report, approval rules).

Return ONLY a JSON object:
{"summary":"<2-3 sentences>","actions":[{"title":"<short>","detail":"<1-3 sentences, specific to this data>","saving_aed":<number or null>,"effort":"low|medium|high"}],"risks":["<short>"],"sources":[{"title":"...","url":"..."}]}
Give 3 to 6 actions, most valuable first. Only give a saving_aed you can justify from the numbers above.`,
    search: { maxUses: 3 },
    maxTokens: 3000,
  });
  const out = extractJson(res.text);
  const allowed = [...res.sources, ...(repo.latestMarket('prices')?.items || []).filter((i) => i.url).map((i) => ({ url: i.url })), ...(news?.news || []).map((n) => ({ url: n.url }))];
  const actions = (Array.isArray(out.actions) ? out.actions : []).slice(0, 8).filter((a) => a && a.title).map((a) => ({
    title: String(a.title).slice(0, 140), detail: String(a.detail || '').slice(0, 600),
    saving: Number.isFinite(Number(a.saving_aed)) && Number(a.saving_aed) > 0 ? round2(Number(a.saving_aed)) : null,
    effort: ['low', 'medium', 'high'].includes(a.effort) ? a.effort : 'medium',
  }));
  if (!actions.length) throw new AiError('Claude did not return any recommendations. Try again.');
  return {
    source: 'claude', model: ai.model, createdAt: new Date().toISOString(),
    summary: String(out.summary || '').slice(0, 800), actions,
    risks: (Array.isArray(out.risks) ? out.risks : []).map((r) => String(r).slice(0, 300)).slice(0, 6),
    sources: (Array.isArray(out.sources) ? out.sources : []).filter((s) => s && isVerifiedUrl(s.url, allowed)).slice(0, 8).map((s) => ({ title: String(s.title || s.url).slice(0, 160), url: s.url })),
    searches: res.searches,
  };
}

// ---------- F14 price alerts ----------
/** For the Weeks editor: usual price per product key (median of the last 5 purchases, at least 2). */
function usualPrices(repo) {
  const out = {};
  for (const p of groupProducts(purchaseRows(repo).filter((r) => r.kind === 'item'))) {
    const priced = p.rows.filter((r) => r.price > 0 && r.qty > 0);
    if (priced.length < 2) continue;
    const last5 = priced.slice(-5).map((r) => r.price);
    const entry = { name: p.name, usual: round2(median(last5)), last: round2(priced.at(-1).price), count: priced.length };
    for (const k of p.aliases) out[k] = entry;
  }
  return out;
}

/** For Analytics: purchases ≥10% above their usual price (or a recent market price), in the last 90 days of data. */
function priceAlerts(repo) {
  const rows = purchaseRows(repo).filter((r) => r.kind === 'item');
  if (!rows.length) return [];
  const latest = rows.map((r) => r.date).sort().at(-1);
  const cutoff = new Date(`${latest}T00:00:00Z`); cutoff.setUTCDate(cutoff.getUTCDate() - 90);
  const from = cutoff.toISOString().slice(0, 10);
  const market = recentMarket(repo);
  const alerts = [];
  for (const p of groupProducts(rows)) {
    const priced = p.rows.filter((r) => r.price > 0 && r.qty > 0);
    priced.forEach((r, i) => {
      if (r.date < from || i < 2) return;
      const usual = median(priced.slice(Math.max(0, i - 5), i).map((x) => x.price));
      if (round2(((r.price - usual) / usual) * 100) >= 10) alerts.push({ date: r.date, item: p.name, price: round2(r.price), usual: round2(usual), pct: round2(((r.price - usual) / usual) * 100), type: 'usual' });
    });
    const mk = marketPriceFor(p, market);
    const last = priced.at(-1);
    if (mk && last && last.date >= from && last.price >= mk.price * 1.1) {
      alerts.push({ date: last.date, item: p.name, price: round2(last.price), usual: mk.price, pct: round2(((last.price - mk.price) / mk.price) * 100), type: 'market', store: mk.store, url: mk.url });
    }
  }
  return alerts.sort((a, b) => b.date.localeCompare(a.date) || b.pct - a.pct).slice(0, 20);
}

module.exports = {
  computePlan, ruleRecommendations, planHistory, aiRecommendations,
  runMarketCheck, marketState, suggestedItems, usualPrices, priceAlerts,
  quarterOf, shiftQ, quarterLabel, quarterStart, quarterEnd,
};

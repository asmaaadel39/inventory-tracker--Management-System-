// Test plan T24–T31: quarterly plan, market watch, recommendations, price alerts.
// The Anthropic API is replaced by a stub, so these tests are free and need no key.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, SAMPLE_XLSX } = require('./helpers');
const { createAi } = require('../src/ai');

const reply = (status, body) => ({ status, ok: status < 400, json: async () => body });
const searchTurn = (urls, text, stop = 'end_turn') => ({
  stop_reason: stop,
  content: [
    { type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'q' } },
    { type: 'web_search_tool_result', tool_use_id: 'srv_1', content: urls.map((url) => ({ type: 'web_search_result', url, title: url, page_age: null, encrypted_content: 'x' })) },
    ...(text ? [{ type: 'text', text }] : []),
  ],
});

/** A fake Anthropic API: answers prices, news and recommendation requests. Records every request. */
function fakeAnthropic() {
  const calls = [];
  let pricesTurn = 0;
  const fetchImpl = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url, headers: opts.headers, body });
    const prompt = body.messages[0].content;
    const tool = body.tools?.[0];
    if (tool?.allowed_domains) {
      // Prices: first a paused turn (long search), then the answer
      pricesTurn++;
      if (pricesTurn === 1) return reply(200, searchTurn(['https://www.carrefouruae.com/coffee-1kg'], '', 'pause_turn'));
      return reply(200, searchTurn(['https://www.talabat.com/uae/oat-milk'], `Here you go:
\`\`\`json
{"items":[
 {"item":"Arabica coffee beans 1kg","store":"Carrefour","product":"Arabica beans 1kg","pack":"1kg","price":95.5,"url":"https://www.carrefouruae.com/coffee-1kg","note":""},
 {"item":"Oat milk 1L","store":"Talabat","product":"Oat drink 1L","pack":"1L","price":13.25,"url":"https://www.talabat.com/uae/oat-milk","note":"on offer"},
 {"item":"Sparkling water 6x330ml","store":"Carrefour","product":"Sparkling 6 pack","pack":"6x330ml","price":9.99,"url":"https://www.carrefouruae.com/made-up-page","note":""}
]}
\`\`\``));
    }
    if (/news items/.test(prompt)) {
      return reply(200, searchTurn(['https://news.example.ae/food-prices'], JSON.stringify({ news: [
        { headline: 'Food prices steady', summary: 'Prices held.', source: 'Example News', date: '2026-12-01', url: 'https://news.example.ae/food-prices' },
        { headline: 'Unverified story', summary: 'x', source: 'Nowhere', date: '', url: 'https://not-in-results.example/story' },
      ] })));
    }
    // Recommendations
    return reply(200, searchTurn(['https://news.example.ae/coffee'], JSON.stringify({
      summary: 'Switch coffee to Carrefour and combine top-up orders.',
      actions: [
        { title: 'Buy coffee at Carrefour', detail: 'Carrefour lists it at 95.50.', saving_aed: 98.02, effort: 'low' },
        { title: 'Set up a standing weekly order', detail: 'Avoids small top-up orders.', saving_aed: 28.52, effort: 'low' },
        { title: 'Negotiate nuts', detail: 'Price up 8%.', saving_aed: null, effort: 'banana' },
      ],
      risks: ['Coffee prices may keep rising.'],
      sources: [{ title: 'Coffee news', url: 'https://news.example.ae/coffee' }, { title: 'Fake', url: 'https://fake.example/x' }],
    })));
  };
  return { fetchImpl, calls };
}

test('works without an API key (T24)', async () => {
  const t = await startApp();
  await t.importFile(SAMPLE_XLSX);
  assert.deepEqual((await t.json('GET', '/api/status')).data.ai, { enabled: false, model: null });
  const plan = (await t.json('GET', '/api/plan')).data;
  assert.equal(plan.ai.enabled, false);
  assert.equal(plan.recommendations.source, 'rules');
  assert.ok(plan.recommendations.actions.some((a) => /Anthropic API key/.test(a.detail)));
  const check = await t.json('POST', '/api/market/check', { items: ['Oat milk 1L'] });
  assert.equal(check.status, 503);
  assert.match(check.data.error, /AI is off/);
  const rec = await t.json('POST', '/api/plan/recommend', {});
  assert.equal(rec.status, 503);
  assert.equal((await t.json('GET', '/api/weeks')).status, 200, 'the rest of the app works');
  t.close();
});

test('plan numbers follow the formulas (T25, T26)', async () => {
  const t = await startApp();
  await t.importFile(SAMPLE_XLSX);
  const { plan } = (await t.json('GET', '/api/plan')).data;
  assert.equal(plan.target, '2027-Q1');
  assert.equal(plan.baseline.quarter, '2026-Q4');
  assert.equal(plan.baseline.spend, 3690.68);
  assert.equal(plan.baseline.orders, 17);
  assert.equal(plan.baseline.fees, 121.2);
  // expected item cost = planned qty × current unit, for every item
  for (const i of plan.items) assert.equal(i.expected, Math.round(i.planned * i.unit * 100) / 100);
  const itemsTotal = Math.round(plan.items.reduce((a, i) => a + i.planned * i.unit, 0) * 100) / 100;
  assert.equal(plan.expectedItems, itemsTotal);
  assert.equal(plan.expectedItems, 3579.48);
  assert.equal(plan.expectedFees, 121.2);
  assert.equal(plan.expectedSpend, 3700.68);
  // T26: 17 orders in 13 weeks → (17 − 13) × (121.20 ÷ 17)
  assert.deepEqual(plan.savings, [{ type: 'orders', saving: 28.52, orders: 17, weeks: 13, extra: 4, feePerOrder: 7.13 }]);
  assert.equal(plan.targetBudget, Math.round((plan.expectedSpend - plan.identifiedSavings) * 100) / 100);
  assert.equal(plan.targetBudget, 3672.16);
  assert.equal(plan.changePct, -0.5);
  assert.deepEqual(plan.watch.map((w) => [w.item, w.change]), [['Arabica coffee beans 1kg', 12], ['Mixed nuts 300g', 8], ['Sparkling water 6x330ml', 5]]);
  // Q3 had 13 orders: no "fewer orders" saving for a Q4 plan
  const q4 = (await t.json('GET', '/api/plan?quarter=2026-Q4')).data.plan;
  assert.equal(q4.baseline.quarter, '2026-Q3');
  assert.equal(q4.baseline.orders, 13);
  assert.deepEqual(q4.savings, []);
  t.close();
});

test('market watch keeps only prices with a real source (T27)', async () => {
  const fake = fakeAnthropic();
  const t = await startApp({ ai: createAi({ apiKey: 'sk-ant-test', model: 'claude-test', fetchImpl: fake.fetchImpl, env: {} }) });
  await t.importFile(SAMPLE_XLSX);
  const before = (await t.json('GET', '/api/market')).data;
  assert.equal(before.ai.enabled, true);
  assert.equal(before.suggestions.length, 8);
  assert.equal(before.suggestions[0].name, 'Arabica coffee beans 1kg');

  const r = await t.json('POST', '/api/market/check', { items: ['Arabica coffee beans 1kg', 'Oat milk 1L', 'Sparkling water 6x330ml', 'Green tea 25 bags'] });
  assert.equal(r.status, 200);
  const byItem = Object.fromEntries(r.data.prices.items.map((i) => [i.item, i]));
  assert.equal(byItem['Arabica coffee beans 1kg'].price, 95.5);
  assert.equal(byItem['Oat milk 1L'].price, 13.25);
  assert.equal(byItem['Sparkling water 6x330ml'].price, null, 'link not in the search results → dropped');
  assert.equal(byItem['Green tea 25 bags'].note, 'not found');
  assert.equal(r.data.prices.dropped, 1);
  assert.deepEqual(r.data.news.news.map((n) => n.headline), ['Food prices steady']);

  // Request details: API key header, web search tool, allowed domains, continued pause_turn
  const priceCalls = fake.calls.filter((c) => c.body.tools?.[0]?.allowed_domains);
  assert.equal(priceCalls.length, 2, 'pause_turn was continued');
  assert.equal(priceCalls[0].headers['x-api-key'], 'sk-ant-test');
  assert.equal(priceCalls[0].body.tools[0].type, 'web_search_20250305');
  assert.deepEqual(priceCalls[0].body.tools[0].allowed_domains, ['carrefouruae.com', 'talabat.com']);
  assert.equal(priceCalls[1].body.messages[1].role, 'assistant');

  // Second check within 10 minutes is refused
  assert.equal((await t.json('POST', '/api/market/check', { items: ['Oat milk 1L'] })).status, 429);

  // The plan now uses the verified market prices
  const { plan } = (await t.json('GET', '/api/plan')).data;
  const coffee = plan.savings.find((s) => s.type === 'market' && s.item === 'Arabica coffee beans 1kg');
  assert.equal(coffee.saving, Math.round((103.04 - 95.5) * 13 * 100) / 100);
  const oat = plan.savings.find((s) => s.item === 'Oat milk 1L');
  assert.equal(oat.saving, Math.round((14.5 - 13.25) * 45 * 100) / 100);
  assert.equal(plan.identifiedSavings, Math.round((98.02 + 56.25 + 28.52) * 100) / 100);
  t.close();
});

test('clear error for a rejected key (T28)', async () => {
  const fetchImpl = async () => reply(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
  const t = await startApp({ ai: createAi({ apiKey: 'wrong-key', fetchImpl, env: {} }) });
  await t.importFile(SAMPLE_XLSX);
  const r = await t.json('POST', '/api/market/check', { items: ['Oat milk 1L'] });
  assert.equal(r.status, 401);
  assert.equal(r.data.error, 'The Anthropic API key was not accepted. Check ANTHROPIC_API_KEY.');
  assert.equal((await t.json('GET', '/api/market')).data.prices, null, 'nothing saved');
  t.close();
});

test('recommendations are saved with the plan (T29)', async () => {
  const fake = fakeAnthropic();
  const t = await startApp({ ai: createAi({ apiKey: 'sk-ant-test', model: 'claude-test', fetchImpl: fake.fetchImpl, env: {} }) });
  await t.importFile(SAMPLE_XLSX);
  await t.json('POST', '/api/market/check', { items: ['Arabica coffee beans 1kg', 'Oat milk 1L'] });
  const r = await t.json('POST', '/api/plan/recommend', {});
  assert.equal(r.status, 201);
  const rec = r.data.recommendations;
  assert.equal(rec.source, 'claude');
  assert.equal(rec.actions.length, 3);
  assert.equal(rec.actions[0].saving, 98.02);
  assert.equal(rec.actions[2].effort, 'medium', 'invalid effort replaced');
  assert.deepEqual(rec.sources.map((s) => s.url), ['https://news.example.ae/coffee'], 'unverified source dropped');
  assert.equal(r.data.history.length, 1);
  assert.equal(r.data.history[0].withAi, true);
  // The prompt contains the plan's numbers but no payment descriptions
  const prompt = fake.calls.at(-1).body.messages[0].content;
  assert.match(prompt, /3700\.68/);
  assert.doesNotMatch(prompt, /birthday cake|Farewell gift/);
  // Reloading the plan shows the saved recommendations
  assert.equal((await t.json('GET', '/api/plan')).data.recommendations.source, 'claude');
  t.close();
});

test('plan vs actual (T30)', async () => {
  const t = await startApp();
  await t.importFile(SAMPLE_XLSX);
  const r = await t.json('POST', '/api/plan/save', { quarter: '2026-Q4' });
  assert.equal(r.status, 201);
  const h = r.data.history.find((x) => x.quarter === '2026-Q4');
  assert.equal(h.target, 3444.45);
  assert.equal(h.actual, 3690.68);
  assert.equal(h.difference, 246.23);
  t.close();
});

test('price alerts (T31)', async () => {
  const t = await startApp();
  await t.importFile(SAMPLE_XLSX);
  const usual = (await t.json('GET', '/api/prices/usual')).data;
  assert.deepEqual(usual['arabica coffee beans 1kg'], { name: 'Arabica coffee beans 1kg', usual: 103.04, last: 103.04, count: 26 });
  const alerts = (await t.json('GET', '/api/analytics?year=2026')).data.alerts;
  assert.deepEqual(alerts.map((a) => [a.date, a.item, a.price, a.usual, a.pct]), [
    ['2026-10-19', 'Arabica coffee beans 1kg', 103.04, 92, 12],
    ['2026-10-12', 'Arabica coffee beans 1kg', 103.04, 92, 12],
    ['2026-10-05', 'Arabica coffee beans 1kg', 103.04, 92, 12],
  ]);
  t.close();
});

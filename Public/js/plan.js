// Plan view: F12 quarterly optimization plan, F13 market watch, plan history.
import { $, esc, api, money, fmtNum, fmtD, toast } from './common.js';

let quarter = null;       // selected quarter (YYYY-Qn), null = default
let state = null;         // /api/plan response
let market = null;        // /api/market response
let picked = null;        // items ticked for the market check

const qLabel = (q) => `Q${q.slice(6)} ${q.slice(0, 4)}`;
const shiftQ = (q, k) => { const i = Number(q.slice(0, 4)) * 4 + Number(q.slice(6)) - 1 + k; return `${Math.floor(i / 4)}-Q${(i % 4) + 1}`; };
const when = (s) => (s ? fmtD(String(s).slice(0, 10)) : '');
const pctText = (p) => (p === null || p === undefined ? '' : `${p <= 0 ? '▼' : '▲'} ${fmtNum(Math.abs(p), 1)}% vs baseline`);

function aiNotice() {
  const ai = state?.ai || market?.ai;
  if (!ai) return '';
  return ai.enabled
    ? `<p class="aion"><b>AI is on</b> · ${esc(ai.model)}. Market watch and written recommendations are available.</p>`
    : `<p class="warn"><b>AI is off.</b> Add an Anthropic API key to check market prices and get written recommendations (see <a href="#" data-doc>docs/AI_SETUP.md</a>). The plan below still uses your own data and rule-based recommendations.</p>`;
}

function renderPlan() {
  const body = $('#plBody');
  $('#plAi').innerHTML = aiNotice();
  if (!state) return;
  const { plan, recommendations: rec, history } = state;
  const sel = plan.target || quarter;
  if (sel) {
    const opts = [1, 0, -1, -2, -3].map((k) => shiftQ(sel, k));
    $('#plQuarter').innerHTML = opts.map((q) => `<option value="${q}"${q === sel ? ' selected' : ''}>${qLabel(q)}</option>`).join('');
  }
  if (plan.empty) {
    body.innerHTML = `<div class="empty"><h2>Nothing to plan yet</h2><p>${esc(plan.message)}</p><a class="btn pri" href="#data">Import your Excel files</a></div>${historyHtml(history)}`;
    return;
  }
  const b = plan.baseline;
  const aiOn = state.ai.enabled;
  body.innerHTML = `
    <div class="kpis inl">
      <div class="kpi"><span>Baseline · ${esc(b.label)}</span><b>${esc(money(b.spend))}</b><small>${b.orders} orders · fees ${esc(money(b.fees))}</small></div>
      <div class="kpi"><span>Expected ${esc(plan.targetLabel)} at current prices</span><b>${esc(money(plan.expectedSpend))}</b><small>items ${esc(money(plan.expectedItems))} + fees ${esc(money(plan.expectedFees))}</small></div>
      <div class="kpi"><span>Savings found</span><b>${esc(money(plan.identifiedSavings))}</b><small>${plan.savings.length} saving${plan.savings.length === 1 ? '' : 's'}</small></div>
      <div class="kpi big"><span>Target budget · ${esc(plan.targetLabel)}</span><b>${esc(money(plan.targetBudget))}</b><small>${esc(pctText(plan.changePct))}</small></div>
    </div>
    ${b.note ? `<p class="warn">${esc(b.note)}</p>` : ''}

    <div class="cards">
      <section class="card wide rec">
        <div class="sech"><h3>Recommendations for ${esc(plan.targetLabel)}</h3>
          <span class="chip">${rec.source === 'claude' ? `Written by Claude · ${esc(rec.model || '')} · ${esc(when(rec.savedAt || rec.createdAt))}` : 'Rule-based'}</span></div>
        <p class="lead2">${esc(rec.summary)}</p>
        <div class="actions">${rec.actions.map((a, i) => `<div class="act"><span class="n">${i + 1}</span><div><strong>${esc(a.title)}</strong><p>${esc(a.detail)}</p>
          <p class="meta">${a.saving ? `<span class="chip save">saves ≈ ${esc(money(a.saving))}</span>` : ''}<span class="chip">effort: ${esc(a.effort)}</span></p></div></div>`).join('')}</div>
        ${rec.risks?.length ? `<p class="muted small"><b>Risks:</b> ${rec.risks.map(esc).join(' · ')}</p>` : ''}
        ${rec.sources?.length ? `<p class="muted small"><b>Sources:</b> ${rec.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(' · ')}</p>` : ''}
        <div class="acts" style="margin-top:14px">
          <button class="pri" data-act="recommend" ${aiOn ? '' : 'disabled title="Needs an Anthropic API key"'}>Write recommendations with Claude</button>
          <button data-act="save">Save plan</button>
        </div>
        <p class="muted small" id="plMsg" aria-live="polite"></p>
      </section>

      <section class="card">
        <h3>Savings found</h3>
        ${plan.savings.length ? `<ul class="list">${plan.savings.map((s) => s.type === 'orders'
          ? `<li><span><b>Combine orders</b><small>${s.orders} orders in ${s.weeks} weeks; ${s.extra} extra × ${esc(money(s.feePerOrder))} fees per order</small></span><span class="num">${esc(money(s.saving))}</span></li>`
          : `<li><span><b>${esc(s.item)} at ${esc(s.store)}</b><small>${esc(money(s.market))} instead of ${esc(money(s.current))} × ${fmtNum(s.planned, 0)} · <a href="${esc(s.url)}" target="_blank" rel="noopener">source</a></small></span><span class="num">${esc(money(s.saving))}</span></li>`).join('')}</ul>`
          : `<p class="muted">None yet. ${plan.market ? 'Your prices are in line with the market checked.' : 'Check market prices to look for cheaper sources.'}</p>`}
      </section>

      <section class="card">
        <h3>Items to watch</h3>
        ${plan.watch.length ? `<ul class="list">${plan.watch.map((w) => `<li><span><b>${esc(w.item)}</b><small>${esc(money(w.from))} → ${esc(money(w.to))} since ${esc(when(w.since))}</small></span><span class="chg up">▲ ${esc(fmtNum(w.change, 0))}%</span></li>`).join('')}</ul>` : '<p class="muted">No item rose 5% or more over the last two quarters.</p>'}
      </section>

      <section class="card wide">
        <h3>Plan by item</h3>
        <p class="muted">Planned quantity = ${esc(b.label)} quantity${plan.seasonal ? ' × season factor (same quarter last year)' : ''}; expected = planned × the unit price you paid last.</p>
        <div class="scroll"><table class="tbl stack"><thead><tr><th>Item</th><th class="r">${esc(b.label)} qty</th><th class="r">Planned qty</th><th class="r">Unit price</th><th class="r">Market best</th><th class="r">Expected</th><th class="r">Saving</th></tr></thead><tbody>
          ${plan.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="r">${fmtNum(i.baseQty, i.baseQty % 1 ? 1 : 0)}</td><td class="r">${fmtNum(i.planned, i.planned % 1 ? 1 : 0)}</td><td class="r">${esc(money(i.unit))}</td>
            <td class="r">${i.market ? `<a href="${esc(i.market.url)}" target="_blank" rel="noopener">${esc(money(i.market.price))}</a> <small>${esc(i.market.store)}</small>` : '—'}</td>
            <td class="r">${esc(money(i.expected))}</td><td class="r">${i.saving ? `<b>${esc(money(i.saving))}</b>` : '—'}</td></tr>`).join('')}
        </tbody></table></div>
      </section>

      <section class="card wide" id="mkCard"></section>
    </div>
    ${historyHtml(history)}`;
  renderMarket();
}

function historyHtml(history) {
  return `<section class="card wide hist2"><h3>Plan history · plan vs actual</h3>
    ${history?.length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>Quarter</th><th>Saved</th><th class="r">Baseline</th><th class="r">Target</th><th class="r">Actual</th><th>Result</th></tr></thead><tbody>
      ${history.map((h) => `<tr><td><b>${esc(h.label)}</b>${h.withAi ? ' <small>with Claude</small>' : ''}</td><td>${esc(when(h.savedAt))}</td><td class="r">${h.baseline === null ? '—' : esc(money(h.baseline))}</td><td class="r">${esc(money(h.target))}</td>
        <td class="r">${h.actual === null ? '—' : esc(money(h.actual))}</td>
        <td>${h.actual === null ? 'No purchases yet' : `${h.finished ? '' : 'In progress · '}${h.difference <= 0 ? `under target by ${esc(money(-h.difference))}` : `over target by ${esc(money(h.difference))}`}`}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">No saved plans yet. Click <b>Save plan</b> (or write recommendations) to start tracking target against actual, quarter by quarter.</p>'}
  </section>`;
}

function renderMarket() {
  const el = $('#mkCard'); if (!el || !market) return;
  const aiOn = market.ai.enabled;
  const last = market.prices;
  if (!picked) picked = new Set(market.suggestions.map((s) => s.name));
  const ours = new Map(market.suggestions.map((s) => [s.name, s.unit]));
  el.innerHTML = `
    <div class="sech"><h3>Market watch</h3><span class="muted small">${last ? `Last checked ${esc(when(last.createdAt))} · ${esc(last.domains?.join(', ') || '')}` : 'Not checked yet'}</span></div>
    <p class="muted">Tick the items to compare (up to 12). Prices come from ${esc(market.ai.domains.join(' and '))} through Claude with web search. Every price links to the page it came from; prices without a verifiable source are dropped.</p>
    <div class="picks">${market.suggestions.map((s) => `<label class="pick"><input type="checkbox" value="${esc(s.name)}" ${picked.has(s.name) ? 'checked' : ''}> ${esc(s.name)}</label>`).join('') || '<span class="muted">Your most-bought items will appear here.</span>'}</div>
    <div class="acts" style="margin:12px 0"><button class="pri" data-act="market" ${aiOn && market.suggestions.length ? '' : 'disabled title="Needs an Anthropic API key"'}>Check market prices</button></div>
    <p class="muted small" id="mkMsg" aria-live="polite"></p>
    ${last ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>Item</th><th class="r">You paid</th><th>Store · product</th><th class="r">Market price</th><th class="r">Difference</th></tr></thead><tbody>
      ${last.items.map((i) => {
        const paid = ours.get(i.item);
        const diff = i.price && paid ? ((i.price - paid) / paid) * 100 : null;
        return `<tr><td>${esc(i.item)}</td><td class="r">${paid ? esc(money(paid)) : '—'}</td>
          <td>${i.price ? `${esc(i.store)} · ${esc(i.product)}${i.pack ? ` <small>${esc(i.pack)}</small>` : ''}` : '<span class="muted">not found</span>'}${i.note && i.price ? `<small>${esc(i.note)}</small>` : ''}</td>
          <td class="r">${i.price ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(money(i.price))}</a>` : '—'}</td>
          <td class="r">${diff === null ? '—' : `<span class="chg ${diff < 0 ? 'down' : 'up'}">${diff < 0 ? '▼' : '▲'} ${esc(fmtNum(Math.abs(diff), 0))}%</span>`}</td></tr>`;
      }).join('')}
    </tbody></table></div>` : ''}
    ${market.news?.news?.length ? `<h3 style="margin-top:18px">Market news</h3><ul class="news">${market.news.news.map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener"><b>${esc(n.headline)}</b></a><small>${esc([n.source, n.date].filter(Boolean).join(' · '))}</small><p>${esc(n.summary)}</p></li>`).join('')}</ul>` : ''}`;
}

async function load() {
  $('#plBody').setAttribute('aria-busy', 'true');
  try {
    [state, market] = await Promise.all([
      api('GET', `/api/plan${quarter ? `?quarter=${quarter}` : ''}`),
      api('GET', '/api/market'),
    ]);
    renderPlan();
  } catch (e) { toast(e.message); }
  $('#plBody').removeAttribute('aria-busy');
}

function bind() {
  $('#plQuarter').addEventListener('change', (e) => { quarter = e.target.value; load(); });
  $('#plBody').addEventListener('change', (e) => {
    if (e.target.matches('.pick input')) {
      if (e.target.checked && picked.size >= 12) { e.target.checked = false; toast('Up to 12 items per check.'); return; }
      e.target.checked ? picked.add(e.target.value) : picked.delete(e.target.value);
    }
  });
  $('#plBody').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    const label = b.textContent;
    if (act === 'save') {
      try { state = await api('POST', '/api/plan/save', { quarter: state.plan.target }); renderPlan(); toast('Plan saved. Compare it with the actual spend in Plan history.'); } catch (err) { toast(err.message); }
    }
    if (act === 'recommend') {
      b.disabled = true; b.textContent = 'Claude is writing…';
      $('#plMsg').textContent = 'Reading your plan and the market research. This can take up to a minute.';
      try { state = await api('POST', '/api/plan/recommend', { quarter: state.plan.target }); renderPlan(); toast('Recommendations written and the plan saved.'); }
      catch (err) { $('#plMsg').textContent = err.message; b.disabled = false; b.textContent = label; }
    }
    if (act === 'market') {
      if (!picked.size) { toast('Tick at least one item.'); return; }
      b.disabled = true; b.textContent = 'Searching…';
      $('#mkMsg').textContent = `Searching ${market.ai.domains.join(' and ')} for ${picked.size} items, then market news. This can take a minute.`;
      try { market = await api('POST', '/api/market/check', { items: [...picked] }); state = await api('GET', `/api/plan?quarter=${state.plan.target}`); renderPlan(); toast('Market prices updated. The plan now uses them.'); }
      catch (err) { $('#mkMsg').textContent = err.message; b.disabled = false; b.textContent = label; }
    }
  });
  $('#plAi').addEventListener('click', (e) => { if (e.target.closest('[data-doc]')) { e.preventDefault(); toast('See docs/AI_SETUP.md in the project folder or on GitHub.'); } });
}

export { load };
export function init() { bind(); }

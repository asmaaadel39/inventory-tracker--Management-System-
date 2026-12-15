// Analytics view: charts and findings, computed by the server from everything stored.
import { $, esc, api, money, moneyShort, fmtNum, fmtD, fmtDShort, mName, toast } from './common.js';

let data = null;
let year = null;

const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)'];
const niceMax = (v) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), n = v / p;
  return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => n <= s)) * p;
};
const shortMonth = (m) => mName(m, { month: 'short' });

/** Vertical columns per month; several series are stacked. */
function columns(el, months, series, valueOf, { unit = 'money' } = {}) {
  const totals = months.map((m) => series.reduce((a, s) => a + (valueOf(m, s) || 0), 0));
  const max = niceMax(Math.max(...totals, 0));
  const fmt = (v) => (unit === 'money' && v % 1 ? moneyShort(v) : fmtNum(v, 0));
  const ticks = [0, max / 2, max];
  const single = series.length === 1;
  el.innerHTML = `
    ${single ? '' : `<div class="legend">${series.map((s, i) => `<span><i style="background:${SERIES[i]}"></i>${esc(s)}</span>`).join('')}</div>`}
    <div class="colchart">
      <div class="grid">${ticks.map((t) => `<div style="bottom:${(t / max) * 100}%"><span>${esc(fmt(t))}</span></div>`).join('')}</div>
      <div class="cols" style="grid-template-columns:repeat(${months.length},minmax(0,1fr))">
        ${months.map((m, mi) => {
          const parts = series.map((s, i) => ({ s, i, v: valueOf(m, s) || 0 })).filter((p) => p.v > 0);
          const tip = [`${mName(m)}`, ...parts.map((p) => `${single ? 'Total' : p.s}: ${unit === 'money' ? money(p.v) : fmtNum(p.v, 0)}`), ...(parts.length > 1 ? [`Total: ${money(totals[mi])}`] : [])].join('\n');
          return `<div class="col" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(tip.replace(/\n/g, ', '))}">
            ${parts.map((p) => `<i style="height:${(p.v / max) * 100}%;background:${SERIES[p.i]}"></i>`).join('')}
          </div>`;
        }).join('')}
      </div>
      <div class="xl" style="grid-template-columns:repeat(${months.length},minmax(0,1fr))">${months.map((m, i) => `<span>${i % (months.length > 14 ? 3 : 1) === 0 ? esc(shortMonth(m)) : ''}</span>`).join('')}</div>
    </div>`;
}

/** Horizontal bars for a ranked list. */
function hbars(el, list, { total } = {}) {
  if (!list.length) { el.innerHTML = '<p class="muted">No data yet.</p>'; return; }
  const max = Math.max(...list.map((x) => x.value), 1);
  el.innerHTML = list.map((x) => `<div class="hb" data-tip="${esc(`${x.name}\n${money(x.value)}${total ? ` · ${Math.round((x.value / total) * 100)}% of total` : ''}`)}">
      <span class="hn">${esc(x.name)}</span>
      <span class="hbar"><i style="width:${Math.max((x.value / max) * 100, 0.5)}%"></i></span>
      <span class="hv">${esc(moneyShort(x.value))}</span></div>`).join('');
}

/** Line chart of the petty cash balance, drawn at the element's width. */
function balanceLine(el, points, checks) {
  if (points.length < 2) { el.innerHTML = '<p class="muted">Import or add petty cash entries to see the balance over time.</p>'; return; }
  const draw = () => {
    const W = el.clientWidth || 600, H = 220, pl = 52, pr = 12, pt = 12, pb = 28;
    const t0 = Date.parse(points[0].date), t1 = Date.parse(points.at(-1).date) || t0 + 1;
    const max = niceMax(Math.max(...points.map((p) => p.balance), 0));
    const lowest = Math.min(0, ...points.map((p) => p.balance));
    const min = lowest < 0 ? -niceMax(-lowest) : 0;
    const x = (d) => pl + ((Date.parse(d) - t0) / Math.max(t1 - t0, 1)) * (W - pl - pr);
    const y = (v) => pt + (1 - (v - min) / (max - min || 1)) * (H - pt - pb);
    // step line: balance holds until the next movement
    let path = `M${x(points[0].date)},${y(points[0].balance)}`;
    for (let i = 1; i < points.length; i++) path += `H${x(points[i].date)}V${y(points[i].balance)}`;
    const ticks = [min, (min + max) / 2, max];
    const months = [];
    for (let d = new Date(points[0].date.slice(0, 7) + '-01T00:00:00Z'); d.getTime() <= t1; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 10));
    const step = months.length > 8 ? 2 : 1;
    el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Petty cash balance over time">
      ${ticks.map((t) => `<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" class="gl"/><text x="${pl - 8}" y="${y(t) + 4}" text-anchor="end" class="ax">${esc(t % 1 ? moneyShort(t) : fmtNum(t, 0))}</text>`).join('')}
      ${months.filter((m, i) => i % step === 0 && Date.parse(m) >= t0).map((m) => `<text x="${x(m)}" y="${H - 8}" text-anchor="middle" class="ax">${esc(shortMonth(m.slice(0, 7)))}</text>`).join('')}
      <path d="${path}" class="ln"/>
      ${checks.map((c) => `<circle cx="${x(c.date)}" cy="${y(c.counted)}" r="6" class="ck" tabindex="0" data-tip="${esc(`Cash count · ${fmtD(c.date)}\nCalculated ${money(c.expected)}, counted ${money(c.counted)}\nDifference ${c.diff > 0 ? '+' : ''}${money(c.diff)}`)}"/>`).join('')}
      ${points.map((p) => `<rect x="${x(p.date) - 5}" y="${pt}" width="10" height="${H - pt - pb}" fill="transparent" data-tip="${esc(`${fmtD(p.date)}\nBalance ${money(p.balance)}`)}"/>`).join('')}
    </svg>`;
  };
  draw();
  el._ro?.disconnect();
  el._ro = new ResizeObserver(() => draw());
  el._ro.observe(el);
}

function kpi(label, value, sub = '', cls = '') {
  return `<div class="kpi ${cls}"><span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
}

function render() {
  $('#aYear').innerHTML = `<option value="all">All years</option>${data.years.map((y) => `<option${y === data.year ? ' selected' : ''}>${esc(y)}</option>`).join('')}`;
  renderAnalytics($('#aBody'), data);
}

/** Renders a full analytics view for `d` into `root` (used by Analytics and by Quick analysis). */
export function renderAnalytics(root, d, { title } = {}) {
  const $ = (s) => root.querySelector(s);
  const p = d.purchases, pay = d.payments, w = d.water;
  const months = d.months;
  const label = title || (d.year === 'all' ? 'all years' : d.year);
  if (!p.lines && !pay.count && !w.deliveries) {
    root.innerHTML = `<div class="empty"><h2>No data to analyse yet</h2><p>Import your Excel sheets from previous months or years, or add weeks and payments. Charts appear here as soon as there is data.</p><a class="btn pri" href="#data">Go to Data → Import</a></div>`;
    return;
  }
  const monthsWithData = p.monthly.length || 1;
  root.innerHTML = `
    <section class="insights">
      <h2>What stands out · ${esc(label)}</h2>
      <ul>${d.insights.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </section>

    <div class="kpis inl">
      ${kpi('Purchases (items + fees)', money(p.total), `${p.orders} orders · avg ${money(p.avgOrder)}`, 'big')}
      ${kpi('Average per month', money(p.total / monthsWithData), `${monthsWithData} month${monthsWithData > 1 ? 's' : ''} with purchases`)}
      ${kpi('All payments', money(pay.total), `${pay.count} payments`)}
      ${kpi('Fees paid', money(p.fees), p.discounts ? `${money(-p.discounts)} saved in discounts` : '')}
    </div>

    <div class="cards">
      <section class="card wide">
        <h3>Payments per month, by source</h3>
        <p class="muted">Card receipts and petty cash spending. Cash received and balance counts are not included.</p>
        <div id="cPay"></div>
        <details><summary>Show as table</summary><div class="scroll"><table class="tbl"><thead><tr><th>Month</th>${pay.sources.map((s) => `<th class="r">${esc(s)}</th>`).join('')}<th class="r">Total</th></tr></thead>
          <tbody>${pay.monthly.map((m) => `<tr><td>${esc(mName(m.month))}</td>${pay.sources.map((s) => `<td class="r">${esc(money(m.bySource[s] || 0))}</td>`).join('')}<td class="r"><b>${esc(money(m.total))}</b></td></tr>`).join('')}</tbody></table></div></details>
      </section>

      <section class="card wide">
        <h3>Purchased items per month</h3>
        <p class="muted">From your weekly item lists, including delivery and service fees.</p>
        <div id="cItems"></div>
      </section>

      <section class="card">
        <h3>Spending by category</h3>
        <div id="cCat"></div>
      </section>
      <section class="card">
        <h3>Spending by vendor</h3>
        <div id="cVendor"></div>
      </section>

      <section class="card wide">
        <div class="sech"><h3>Most bought items</h3>
          <div class="seg" role="group" aria-label="Sort items by">
            <button data-mode="spend" aria-pressed="${(root.dataset.itemMode || 'spend') === 'spend'}">By money spent</button>
            <button data-mode="qty" aria-pressed="${root.dataset.itemMode === 'qty'}">By quantity</button>
          </div></div>
        <div class="scroll"><table class="tbl stack" id="tItems"></table></div>
        <p class="muted small">${p.uniqueItems} different items. Names that are shorter versions of one another (for example “Oat milk” and “Oat milk 1L Organic”) are counted together, unless the short name could mean more than one item.</p>
      </section>

      <section class="card wide">
        <h3>Price changes</h3>
        <p class="muted">Items bought at least 3 times whose unit price moved 5% or more between the first and the latest purchases.</p>
        ${p.priceChanges.length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>Item</th><th class="r">Was</th><th class="r">Now</th><th class="r">Change</th><th>Period</th></tr></thead><tbody>
          ${p.priceChanges.map((c) => `<tr><td>${esc(c.name)}</td><td class="r">${esc(money(c.firstUnit))}</td><td class="r">${esc(money(c.lastUnit))}</td>
            <td class="r"><span class="chg ${c.change > 0 ? 'up' : 'down'}">${c.change > 0 ? '▲' : '▼'} ${esc(fmtNum(Math.abs(c.change), 1))}%</span></td>
            <td>${esc(fmtDShort(c.firstDate))} → ${esc(fmtDShort(c.lastDate))}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">No notable price changes.</p>'}
      </section>

      <section class="card wide">
        <h3>Price alerts</h3>
        <p class="muted">Purchases in the last 90 days of data that cost 10% or more above their usual price (median of the previous 5 purchases), or above a checked market price.</p>
        ${(d.alerts || []).length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>Date</th><th>Item</th><th class="r">Paid</th><th class="r">Usual / market</th><th class="r">Above by</th></tr></thead><tbody>
          ${d.alerts.map((a) => `<tr><td>${esc(fmtD(a.date))}</td><td>${esc(a.item)}</td><td class="r">${esc(money(a.price))}</td><td class="r">${esc(money(a.usual))}${a.type === 'market' ? ` <small>market · ${esc(a.store || '')}</small>` : ''}</td><td class="r"><span class="chg up">▲ ${esc(fmtNum(a.pct, 0))}%</span></td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">No price alerts. Prices are in line with what you usually pay.</p>'}
      </section>

      <section class="card wide">
        <h3>Petty cash balance</h3>
        <p class="muted">Calculated from cash received and spent. Dots mark cash counts that differed from the calculation.</p>
        <div id="cBal" class="linebox"></div>
        ${pay.pettyChecks.length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>Date</th><th class="r">Calculated</th><th class="r">Counted</th><th class="r">Difference</th><th>Note</th></tr></thead><tbody>
          ${pay.pettyChecks.map((c) => `<tr><td>${esc(fmtD(c.date))}</td><td class="r">${esc(money(c.expected))}</td><td class="r">${esc(money(c.counted))}</td><td class="r"><b>${c.diff > 0 ? '+' : ''}${esc(money(c.diff))}</b></td><td>${esc(c.note)}</td></tr>`).join('')}
        </tbody></table></div>` : ''}
        <p class="muted small">Current calculated balance: <b>${pay.pettyBalance === null ? '—' : esc(money(pay.pettyBalance))}</b> · Cash received${d.year === 'all' ? '' : ` in ${esc(d.year)}`}: <b>${esc(money(pay.cashReceived))}</b></p>
      </section>

      <section class="card">
        <h3>Water bottles delivered</h3>
        ${w.deliveries ? `<p class="muted">${esc(fmtNum(w.pcs, 0))} bottles · ${esc(money(w.amount))} · ${esc(money(w.perBottle))} per bottle</p><div id="cWater"></div>` : '<p class="muted">No water deliveries imported.</p>'}
      </section>

      <section class="card">
        <h3>Largest payments</h3>
        <ol class="biggest">${pay.largest.map((t) => `<li><span><b>${esc(t.vendor || t.description)}</b><small>${esc(fmtD(t.date))} · ${esc(t.source)}</small></span><span class="num">${esc(money(t.amount))}</span></li>`).join('') || '<li class="muted">No payments yet.</li>'}</ol>
      </section>
    </div>`;

  const payMonths = months.filter((m) => m >= (pay.monthly[0]?.month || '9999') && m <= (pay.monthly.at(-1)?.month || '0000'));
  const pm = new Map(pay.monthly.map((m) => [m.month, m]));
  if (pay.monthly.length) columns($('#cPay'), payMonths, pay.sources, (m, s) => pm.get(m)?.bySource[s]);
  else $('#cPay').innerHTML = '<p class="muted">No payments yet.</p>';

  const im = new Map(p.monthly.map((m) => [m.month, m]));
  const itemMonths = months.filter((m) => m >= (p.monthly[0]?.month || '9999') && m <= (p.monthly.at(-1)?.month || '0000'));
  if (p.monthly.length) columns($('#cItems'), itemMonths, ['Purchases'], (m) => im.get(m)?.total);
  else $('#cItems').innerHTML = '<p class="muted">No items yet.</p>';

  hbars($('#cCat'), pay.byCategory, { total: pay.total });
  hbars($('#cVendor'), pay.byVendor, { total: pay.total });
  renderItems(root, p);
  balanceLine($('#cBal'), pay.pettySeries, pay.pettyChecks);
  if (w.deliveries) {
    const wm = new Map(w.monthly.map((m) => [m.month, m]));
    const wMonths = months.filter((m) => m >= w.monthly[0].month && m <= w.monthly.at(-1).month);
    columns($('#cWater'), wMonths, ['Bottles'], (m) => wm.get(m)?.pcs, { unit: 'count' });
  }
}

function renderItems(root, p) {
  const mode = root.dataset.itemMode || 'spend';
  const list = mode === 'spend' ? p.topBySpend : p.topByQty;
  const max = Math.max(...list.map((x) => (mode === 'spend' ? x.spend : x.qty)), 1);
  root.querySelector('#tItems').innerHTML = `<thead><tr><th>Item</th><th class="r">Times bought</th><th class="r">Quantity</th><th class="r">Spent</th><th class="r">Avg unit price</th></tr></thead><tbody>
    ${list.map((x) => `<tr><td><span class="ibar"><i style="width:${((mode === 'spend' ? x.spend : x.qty) / max) * 100}%"></i></span>${esc(x.name)}</td>
      <td class="r">${x.orders}</td><td class="r">${esc(fmtNum(x.qty, x.qty % 1 ? 1 : 0))}</td><td class="r">${esc(money(x.spend))}</td><td class="r">${esc(money(x.avgUnit))}</td></tr>`).join('')}
  </tbody>`;
}

function bind() {
  $('#aYear').addEventListener('change', (e) => { year = e.target.value; load(); });
  bindItemToggle($('#aBody'), () => data?.purchases);
}

/** Switch between "by money" and "by quantity" in the items table of an analytics root. */
export function bindItemToggle(root, getPurchases) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]'); if (!b) return;
    root.dataset.itemMode = b.dataset.mode;
    b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    const p = getPurchases(); if (p) renderItems(root, p);
  });
}

export async function load() {
  $('#aBody').setAttribute('aria-busy', 'true');
  try {
    data = await api('GET', `/api/analytics?year=${encodeURIComponent(year ?? new Date().getFullYear())}`);
    year = data.year;
    render();
  } catch (e) { toast(e.message); }
  $('#aBody').removeAttribute('aria-busy');
}

export function init() { bind(); }

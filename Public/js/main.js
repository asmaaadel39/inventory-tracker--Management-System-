// App shell: tabs (hash routing), currency, export link.
import { $, $$, CURRENCIES, getCurrency, setCurrency, initTooltip } from './common.js';
import * as weeks from './weeks.js';
import * as payments from './payments.js';
import * as analytics from './analytics.js';
import * as plan from './plan.js';
import * as data from './data.js';

const VIEWS = { weeks, payments, analytics, plan, data };
const dirty = new Set(Object.keys(VIEWS)); // views that need (re)loading

function show() {
  const name = (location.hash || '#weeks').slice(1);
  const view = VIEWS[name] ? name : 'weeks';
  $$('[data-view]').forEach((s) => { s.hidden = s.dataset.view !== view; });
  $$('.tabs a').forEach((a) => a.setAttribute('aria-current', a.getAttribute('href') === `#${view}` ? 'page' : 'false'));
  // Views built from all data are refreshed every time they are opened
  if (dirty.has(view) || ['payments', 'analytics', 'plan'].includes(view)) { dirty.delete(view); VIEWS[view].load(); }
  window.scrollTo({ top: 0 });
}

function updateExport() { $('#exportBtn').href = `/api/export.xlsx?currency=${encodeURIComponent(getCurrency())}`; }

$('#cur').innerHTML = CURRENCIES.map((c) => `<option${c === getCurrency() ? ' selected' : ''}>${c}</option>`).join('');
$('#cur').addEventListener('change', (e) => {
  setCurrency(e.target.value); updateExport();
  ['payments', 'analytics', 'plan', 'data'].forEach((v) => dirty.add(v));
  weeks.rerender();
  show();
});
$('#newBtn').addEventListener('click', () => weeks.newWeek());
updateExport();
initTooltip();

weeks.init();
payments.init();
analytics.init();
plan.init();
data.init(() => { ['payments', 'analytics', 'plan'].forEach((v) => dirty.add(v)); weeks.load(); });

window.addEventListener('hashchange', () => { const t = document.getElementById('tip'); if (t) t.hidden = true; show(); });
window.addEventListener('beforeunload', (e) => { if (weeks.hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } });
weeks.load(); dirty.delete('weeks'); // always loaded: it also decides whether Export is shown
show();

// On phones, tables with class "stack" show each cell with its column name
new MutationObserver(() => {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) {
    const table = c.closest('table'); const head = table?.tHead?.rows[0];
    let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan;
    c.dataset.l = head?.cells[i]?.textContent || '';
  }
}).observe(document.body, { childList: true, subtree: true });

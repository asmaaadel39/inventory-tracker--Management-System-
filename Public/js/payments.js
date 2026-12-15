// Payments view: card receipts, petty cash spending, cash received and balance counts.
import { $, esc, api, money, fmtD, todayStr, toast, confirmClick } from './common.js';

let rows = [];
const KIND = { expense: 'Payment', topup: 'Cash received', balance: 'Balance count' };
const filters = { year: 'all', source: 'all', q: '' };

function filtered() {
  const q = filters.q.trim().toLowerCase();
  return rows.filter((t) =>
    (filters.year === 'all' || t.date.startsWith(filters.year)) &&
    (filters.source === 'all' || t.source === filters.source) &&
    (!q || `${t.vendor} ${t.description} ${t.category} ${t.reference} ${t.remarks}`.toLowerCase().includes(q)));
}

// Petty cash balance, recalculated from all rows (counted balances act as checkpoints)
function pettyBalance() {
  let bal = null;
  for (const t of rows.filter((r) => r.source === 'Petty cash')) {
    if (t.kind === 'balance') bal = t.amount;
    else if (t.kind === 'topup') bal = t.balanceAfter ?? (bal ?? 0) + t.amount;
    else bal = (bal ?? 0) - t.amount;
  }
  return bal;
}

function renderFilters() {
  const years = [...new Set(rows.map((t) => t.date.slice(0, 4)))].sort().reverse();
  const sources = [...new Set(['Debit card', 'Petty cash', ...rows.map((t) => t.source)])];
  $('#pYear').innerHTML = `<option value="all">All years</option>${years.map((y) => `<option${y === filters.year ? ' selected' : ''}>${esc(y)}</option>`).join('')}`;
  $('#pSource').innerHTML = `<option value="all">All sources</option>${sources.map((s) => `<option${s === filters.source ? ' selected' : ''}>${esc(s)}</option>`).join('')}`;
  $('#sourceList').innerHTML = sources.map((s) => `<option value="${esc(s)}">`).join('');
}

function renderSummary(list) {
  const spent = list.filter((t) => t.kind === 'expense');
  const total = spent.reduce((a, t) => a + t.amount, 0);
  const bySource = {};
  spent.forEach((t) => { bySource[t.source] = (bySource[t.source] || 0) + t.amount; });
  const received = list.filter((t) => t.kind === 'topup').reduce((a, t) => a + t.amount, 0);
  const bal = pettyBalance();
  $('#pKpis').innerHTML = `
    <div class="kpi big"><span>Paid out${filters.year === 'all' ? '' : ` in ${esc(filters.year)}`}</span><b>${esc(money(total))}</b><small>${spent.length} payments</small></div>
    ${Object.entries(bySource).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s, v]) => `<div class="kpi"><span>${esc(s)}</span><b>${esc(money(v))}</b></div>`).join('')}
    <div class="kpi"><span>Cash received</span><b>${esc(money(received))}</b></div>
    <div class="kpi"><span>Petty cash on hand (calculated)</span><b>${bal === null ? '—' : esc(money(bal))}</b></div>`;
}

function renderTable() {
  const list = filtered();
  renderSummary(list);
  const body = $('#pRows');
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="6" class="muted" style="padding:20px">No payments yet. Add one above, or import your petty cash and card sheets from the Import tab.</td></tr>';
    return;
  }
  const shown = [...list].reverse().slice(0, 400);
  body.innerHTML = shown.map((t) => `<tr>
      <td>${esc(fmtD(t.date))}</td>
      <td><span class="chip">${esc(t.source)}</span></td>
      <td><strong>${esc(t.vendor || KIND[t.kind])}</strong><small>${esc([t.description, t.reference && `#${t.reference}`].filter(Boolean).join(' · '))}</small>${t.remarks ? `<small class="rem">${esc(t.remarks)}</small>` : ''}</td>
      <td>${esc(t.kind === 'expense' ? t.category : KIND[t.kind])}</td>
      <td class="r num">${t.kind === 'expense' ? esc(money(t.amount)) : t.kind === 'topup' ? `+${esc(money(t.amount))}` : `<span class="muted">= ${esc(money(t.amount))}</span>`}</td>
      <td><button class="del" data-del="${t.id}" aria-label="Delete payment">✕</button></td>
    </tr>`).join('') +
    (list.length > shown.length ? `<tr><td colspan="6" class="muted">Showing the latest ${shown.length} of ${list.length}. Use the filters to narrow down.</td></tr>` : '') +
    (!list.length ? '<tr><td colspan="6" class="muted" style="padding:20px">Nothing matches these filters.</td></tr>' : '');
}

function bind() {
  $('#pYear').addEventListener('change', (e) => { filters.year = e.target.value; renderTable(); });
  $('#pSource').addEventListener('change', (e) => { filters.source = e.target.value; renderTable(); });
  $('#pSearch').addEventListener('input', (e) => { filters.q = e.target.value; renderTable(); });
  $('#pKind').addEventListener('change', (e) => {
    const k = e.target.value;
    $('#pForm').dataset.kind = k;
    if (k !== 'expense') $('#pSourceIn').value = 'Petty cash';
  });
  $('#pForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const body = Object.fromEntries(f.entries());
    try {
      const t = await api('POST', '/api/transactions', body);
      rows.push(t); rows.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
      e.target.reset(); $('#pDate').value = todayStr(); $('#pForm').dataset.kind = 'expense';
      renderFilters(); renderTable(); toast('Payment added.');
      $('#pVendor').focus();
    } catch (err) { toast(err.message); }
  });
  $('#pRows').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!confirmClick(b, '?')) return;
    try {
      await api('DELETE', `/api/transactions/${b.dataset.del}`);
      rows = rows.filter((t) => String(t.id) !== b.dataset.del);
      renderFilters(); renderTable();
    } catch (err) { toast(err.message); }
  });
}

export async function load() {
  try {
    rows = await api('GET', '/api/transactions');
    renderFilters(); renderTable();
  } catch (e) { toast(e.message); }
}

export function init() { bind(); $('#pDate').value = todayStr(); }

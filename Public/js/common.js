// Shared helpers used by every view.
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const CURRENCIES = ['AED', 'SAR', 'USD', 'EUR', 'GBP', 'QAR', 'KWD', 'OMR', 'BHD', 'EGP', 'INR'];
let currency = 'AED';
try { currency = localStorage.getItem('inv-cur') || 'AED'; } catch { /* storage unavailable */ }
export const getCurrency = () => currency;
export function setCurrency(c) { currency = c; try { localStorage.setItem('inv-cur', c); } catch { /* ignore */ } }

export const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
export const fmtNum = (n, dp = 2) => (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
export const money = (n) => `${fmtNum(n)} ${currency}`;
export const moneyShort = (n) => {
  const a = Math.abs(n);
  return a >= 10000 ? `${fmtNum(n / 1000, 1)}k` : fmtNum(n, a >= 1000 ? 0 : 2);
};

export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const parseD = (s) => { const [y, m, d] = (s || todayStr()).split('-').map(Number); return new Date(y, m - 1, d); };
export const fmtD = (s) => parseD(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDShort = (s) => parseD(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const mKey = (s) => (s || todayStr()).slice(0, 7);
export const mName = (k, opts = { month: 'long', year: 'numeric' }) => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(undefined, opts); };

export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3500);
}

export async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** A button that asks for a second click before doing something destructive. */
export function confirmClick(btn, label = 'Click again to confirm') {
  if (btn.dataset.armed) return true;
  const original = btn.textContent;
  btn.dataset.armed = '1'; btn.textContent = label; btn.classList.add('danger');
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = original; btn.classList.remove('danger'); } }, 4000);
  return false;
}

/** Shared hover tooltip for charts: elements with data-tip get it. */
export function initTooltip() {
  const tip = document.createElement('div');
  tip.id = 'tip'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  const show = (el, x, y) => {
    tip.textContent = ''; el.dataset.tip.split('\n').forEach((line, i) => {
      const d = document.createElement('div'); d.textContent = line; if (i === 0) d.className = 'tt'; tip.appendChild(d);
    });
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2))}px`;
    tip.style.top = `${Math.max(8, y - r.height - 14)}px`;
  };
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) show(el, e.clientX, e.clientY); else tip.hidden = true;
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) { const r = el.getBoundingClientRect(); show(el, r.left + r.width / 2, r.top); }
  });
  document.addEventListener('focusout', () => { tip.hidden = true; });
}

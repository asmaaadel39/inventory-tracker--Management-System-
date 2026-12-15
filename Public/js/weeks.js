// Weeks view: weekly item lists, totals and payment proof.
import { $, $$, esc, api, money, num, fmtNum, todayStr, fmtD, fmtDShort, mKey, mName, toast, confirmClick } from './common.js';

let weeks = {};
let usual = {};           // F14: usual price per item key
let sel = null;
let loaded = false;
const timers = new Map();   // weekId -> debounce timer
const chains = new Map();   // weekId -> promise (one save at a time per week)

const lineT = (it) => num(it.qty) * num(it.price);
const weekT = (w) => (w.items || []).reduce((a, it) => a + lineT(it), 0);
const hasProof = (w) => (w.proofs || []).length > 0;
const needsProof = (w) => !w.imported && !hasProof(w);
const blank = () => ({ name: '', qty: '', price: '' });
const sorted = () => Object.values(weeks).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id - a.id);
const toClient = (w) => ({ ...w, items: w.items.map((i) => ({ ...i, qty: String(i.qty), price: String(+i.price.toFixed(4)) })) });

export const hasUnsaved = () => timers.size > 0;

function setSaved(t) { const el = $('#saved'); if (el) el.textContent = t; }

function persist(id) {
  clearTimeout(timers.get(id));
  setSaved('Saving…');
  timers.set(id, setTimeout(() => {
    timers.delete(id);
    const w = weeks[id]; if (!w) return;
    const payload = {
      date: w.date, note: w.note || '',
      items: w.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price, date: i.date || undefined, note: i.note || undefined, importId: i.importId || undefined })),
    };
    const p = (chains.get(id) || Promise.resolve())
      .then(() => api('PUT', `/api/weeks/${id}`, payload))
      .then(() => { if (!timers.size) setSaved('All changes saved'); })
      .catch((e) => setSaved('Not saved: ' + e.message));
    chains.set(id, p);
  }, 500));
}

// ---------- rendering ----------
function renderList() {
  const ws = sorted(), el = $('#list');
  if (!ws.length) { el.innerHTML = '<div class="empty"><strong>No weeks yet.</strong><br>Press “+ New week”, or bring in your old sheets from the Import tab.</div>'; return; }
  const groups = {};
  ws.forEach((w) => (groups[mKey(w.date)] ||= []).push(w));
  el.innerHTML = Object.keys(groups).sort().reverse().map((k) =>
    `<h3>${esc(mName(k))}</h3>` +
    groups[k].map((w) => {
      const count = w.items.filter((i) => i.name).length;
      const state = hasProof(w) ? ['ok', 'proof attached'] : w.imported ? ['imp', 'imported'] : ['', 'no proof yet'];
      return `<button class="wk${w.id === sel ? ' on' : ''}" data-id="${w.id}">
        <span><span class="dot ${state[0]}"></span>Week of ${esc(fmtD(w.date))}
        <small>${count} item${count === 1 ? '' : 's'} · ${state[1]}</small></span>
        <span class="amt">${esc(money(weekT(w)))}</span></button>`;
    }).join('') +
    `<div class="mtot"><span>Month total</span><span>${esc(money(groups[k].reduce((a, w) => a + weekT(w), 0)))}</span></div>`
  ).join('');
}

function renderKpis() {
  const ws = Object.values(weeks), mk = mKey(todayStr());
  const tm = ws.filter((w) => mKey(w.date) === mk);
  $('#kMonthLbl').textContent = mName(mk);
  $('#kMonth').textContent = money(tm.reduce((a, w) => a + weekT(w), 0));
  $('#kWeeks').textContent = tm.length;
  $('#kAll').textContent = money(ws.reduce((a, w) => a + weekT(w), 0));
  const miss = ws.filter(needsProof).length;
  $('#kMiss').textContent = miss;
  $('#kMissBox').classList.toggle('alert', miss > 0);
}

function renderMonths() {
  const m = {};
  Object.values(weeks).forEach((w) => { const k = mKey(w.date); (m[k] ||= { t: 0, n: 0 }); m[k].t += weekT(w); m[k].n++; });
  const ks = Object.keys(m).sort().reverse().slice(0, 12);
  if (!ks.length) { $('#months').innerHTML = '<p class="muted">Your months will appear here once you add a week.</p>'; return; }
  const max = Math.max(...ks.map((k) => m[k].t), 1), cur = mKey(todayStr());
  $('#months').innerHTML = ks.map((k) =>
    `<div class="mrow${k === cur ? ' cur' : ''}"><span>${esc(mName(k))}</span>
      <div class="bar"><i style="width:${(m[k].t / max * 100).toFixed(1)}%"></i></div>
      <b>${esc(money(m[k].t))}<small>${m[k].n} week${m[k].n > 1 ? 's' : ''}</small></b></div>`).join('');
}

export function renderAll() {
  if (!loaded) return;
  renderList(); renderKpis(); renderMonths();
  const ex = $('#exportBtn');
  ex.hidden = !Object.keys(weeks).length;
}

// F14: warn while typing when a price is 10%+ above the usual price for that item
const keyOf = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function hintFor(it) {
  const u = usual[keyOf(it.name)], price = num(it.price);
  if (!u || !(price > 0)) return '';
  const pct = Math.round(((price - u.usual) / u.usual) * 100);
  return pct >= 10 ? `Usual price ${fmtNum(u.usual)} · this is ${pct}% more` : '';
}
const rowHtml = (it, i) => `<tr data-i="${i}"${it.note ? ` title="${esc(it.note)}"` : ''}>
  <td><input aria-label="Item name" data-f="name" value="${esc(it.name)}" placeholder="Item name" maxlength="200"><small class="hint" aria-live="polite">${esc(hintFor(it))}</small></td>
  <td><input aria-label="Quantity" data-f="qty" inputmode="decimal" class="r" value="${esc(it.qty)}" placeholder="Qty"></td>
  <td><input aria-label="Unit price" data-f="price" inputmode="decimal" class="r" value="${esc(it.price)}" placeholder="Price"></td>
  <td class="lt">${esc(money(lineT(it)))}</td>
  <td><button class="del" data-act="delrow" aria-label="Remove item">✕</button></td></tr>`;

// Group rows under an "Order · date" line when a week holds several imported orders
function rowsHtml(items) {
  let last = null;
  const multi = new Set(items.map((i) => i.date).filter(Boolean)).size > 1;
  return items.map((it, i) => {
    let head = '';
    if (multi && it.date && it.date !== last) { head = `<tr class="og"><td colspan="5">Order · ${esc(fmtDShort(it.date))}</td></tr>`; last = it.date; }
    return head + rowHtml(it, i);
  }).join('');
}

const proofsHtml = (w) => (w.proofs || []).map((f) => {
  const url = `/api/proofs/${f.id}`, img = /^image\/(jpeg|png|webp|gif)$/.test(f.type);
  return `<div class="file"><a class="th" href="${url}" target="_blank" rel="noopener">${img ? `<img src="${url}" alt="${esc(f.name)}" loading="lazy">` : (f.type === 'application/pdf' ? 'PDF' : 'FILE')}</a>
    <div><span title="${esc(f.name)}">${esc(f.name)}</span><button class="ghost" data-act="rmproof" data-pid="${f.id}">Remove</button></div></div>`;
}).join('');

function tagHtml(w) {
  if (hasProof(w)) return '<span class="tag" id="ptag">Payment proof attached</span>';
  if (w.imported) return '<span class="tag" id="ptag">Imported from Excel</span>';
  return '<span class="tag miss" id="ptag">No payment proof yet</span>';
}

function renderEditor() {
  const el = $('#editor'), w = weeks[sel];
  if (!w) {
    el.innerHTML = Object.keys(weeks).length
      ? '<div class="empty">Pick a week on the left to see its items and proof.</div>'
      : '<div class="empty"><h2>Start with this week</h2><p>Add your items, quantities and prices. Totals calculate themselves, and you can attach the payment receipt below.</p><button class="pri" data-act="new">+ New week</button></div>';
    return;
  }
  if (!w.items.length) w.items.push(blank());
  el.innerHTML = `<div class="ed">
    <div class="edh">
      <div><h2 id="wtitle">Week of ${esc(fmtD(w.date))}</h2>${tagHtml(w)}</div>
      <label>Week starting<input type="date" id="wdate" value="${esc(w.date)}"></label>
    </div>
    <div class="sec">
      <div class="sech"><h2>Items</h2><button data-act="copylast">Copy items from previous week</button></div>
      <div class="scroll"><table class="items">
        <thead><tr><th class="c1">Item</th><th class="c2 r">Qty</th><th class="c3 r">Unit price</th><th class="r">Line total</th><th></th></tr></thead>
        <tbody id="rows">${rowsHtml(w.items)}</tbody>
      </table></div>
      <button data-act="addrow" style="margin-top:10px">+ Add item</button>
      <div class="tot"><span>Week total</span><b id="wtot">${esc(money(weekT(w)))}</b></div>
    </div>
    <div class="sec">
      <div class="sech"><h2>Payment proof</h2></div>
      <label class="drop" id="drop"><strong>Drop a receipt here or click to choose</strong><span>Photo, screenshot or PDF of the payment (max 15 MB each)</span>
        <input type="file" id="fileIn" accept="image/*,application/pdf" multiple hidden></label>
      <p class="muted" id="upmsg" style="margin:8px 0 0"></p>
      <div class="files" id="files">${proofsHtml(w)}</div>
    </div>
    <div class="sec"><label for="wnote" style="font-weight:600">Notes</label>
      <textarea id="wnote" rows="2" maxlength="2000" placeholder="Supplier, invoice number, anything to remember" style="margin-top:6px">${esc(w.note)}</textarea></div>
    <div class="sec foot"><span class="muted" id="saved">All changes saved</span><button data-act="delweek" class="ghost">Delete this week</button></div>
  </div>`;
}

function refreshTotals() {
  const w = weeks[sel]; if (!w) return;
  $$('#rows tr[data-i]').forEach((tr) => { const it = w.items[+tr.dataset.i]; if (it) tr.querySelector('.lt').textContent = money(lineT(it)); });
  $('#wtot').textContent = money(weekT(w));
  renderAll();
}

function updTag() { $('#ptag').outerHTML = tagHtml(weeks[sel]); }

function select(id) {
  sel = id; renderList(); renderEditor();
  try { localStorage.setItem('inv-sel', String(id)); } catch { /* ignore */ }
}

// ---------- actions ----------
export async function newWeek() {
  try {
    const w = await api('POST', '/api/weeks', { date: todayStr(), items: [] });
    w.items = [blank()];
    weeks[w.id] = w;
    location.hash = '#weeks';
    select(w.id); renderAll();
    $('#rows input')?.focus();
  } catch (e) { toast(e.message); }
}

function addRow() {
  const w = weeks[sel];
  w.items.push(blank());
  $('#rows').insertAdjacentHTML('beforeend', rowHtml(w.items.at(-1), w.items.length - 1));
  $('#rows tr:last-child input').focus();
  persist(sel);
}

async function upload(files) {
  const id = sel, msg = $('#upmsg');
  const fd = new FormData();
  files.forEach((f) => fd.append('files', f));
  msg.textContent = `Uploading ${files.length} file${files.length > 1 ? 's' : ''}…`;
  try {
    const fresh = await api('POST', `/api/weeks/${id}/proofs`, fd);
    if (!weeks[id]) return;
    weeks[id].proofs = fresh.proofs;
    if (sel === id) { $('#files').innerHTML = proofsHtml(weeks[id]); updTag(); msg.textContent = 'Uploaded.'; }
    renderAll();
  } catch (e) { msg.textContent = e.message; }
}

function bind() {
  $('#list').addEventListener('click', (e) => {
    const b = e.target.closest('.wk'); if (!b) return;
    select(Number(b.dataset.id));
    if (innerWidth < 860) $('#editor').scrollIntoView({ behavior: 'smooth' });
  });

  const ed = $('#editor');
  ed.addEventListener('input', (e) => {
    const w = weeks[sel]; if (!w) return;
    const t = e.target;
    if (t.dataset.f) {
      const tr = t.closest('tr'), it = w.items[+tr.dataset.i];
      it[t.dataset.f] = t.value;
      tr.querySelector('.hint').textContent = hintFor(it);
      refreshTotals(); persist(sel);
    }
    else if (t.id === 'wnote') { w.note = t.value; persist(sel); }
  });
  ed.addEventListener('change', (e) => {
    const w = weeks[sel]; if (!w) return;
    const t = e.target;
    if (t.id === 'wdate' && t.value) { w.date = t.value; persist(sel); renderAll(); $('#wtitle').textContent = 'Week of ' + fmtD(w.date); }
    if (t.id === 'fileIn' && t.files.length) { upload([...t.files]); t.value = ''; }
  });
  ed.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.dataset.f) return;
    e.preventDefault();
    let next = e.target.closest('tr').nextElementSibling;
    while (next && !next.dataset.i) next = next.nextElementSibling;
    next ? next.querySelector('input').focus() : addRow();
  });
  ed.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const w = weeks[sel], act = b.dataset.act;
    if (act === 'new') return newWeek();
    if (act === 'addrow') return addRow();
    if (act === 'delrow') {
      w.items.splice(+b.closest('tr').dataset.i, 1);
      if (!w.items.length) w.items.push(blank());
      $('#rows').innerHTML = rowsHtml(w.items);
      refreshTotals(); persist(sel);
    }
    if (act === 'copylast') {
      const prev = sorted().find((x) => x.id !== w.id && x.date <= w.date) || sorted().find((x) => x.id !== w.id);
      if (!prev) { toast('There is no earlier week to copy from.'); return; }
      const have = new Set(w.items.filter((i) => i.name).map((i) => i.name.trim().toLowerCase()));
      const add = prev.items.filter((i) => i.name && !have.has(i.name.trim().toLowerCase())).map((i) => ({ name: i.name, qty: String(i.qty), price: String(i.price) }));
      w.items = w.items.filter((i) => i.name || i.qty || i.price).concat(add);
      if (!w.items.length) w.items.push(blank());
      $('#rows').innerHTML = rowsHtml(w.items);
      refreshTotals(); persist(sel);
      toast(`Copied ${add.length} item${add.length === 1 ? '' : 's'} from the week of ${fmtD(prev.date)}. Adjust the quantities.`);
    }
    if (act === 'rmproof') {
      try {
        await api('DELETE', `/api/proofs/${b.dataset.pid}`);
        w.proofs = w.proofs.filter((p) => String(p.id) !== b.dataset.pid);
        $('#files').innerHTML = proofsHtml(w); updTag(); renderAll();
      } catch (err) { toast(err.message); }
    }
    if (act === 'delweek') {
      if (!confirmClick(b, 'Click again to delete')) return;
      try {
        clearTimeout(timers.get(sel)); timers.delete(sel);
        await api('DELETE', `/api/weeks/${sel}`);
        delete weeks[sel];
        sel = sorted()[0]?.id ?? null;
        renderAll(); renderEditor(); toast('Week deleted.');
      } catch (err) { toast(err.message); }
    }
  });
  ed.addEventListener('dragover', (e) => { const d = e.target.closest('#drop'); if (d) { e.preventDefault(); d.classList.add('over'); } });
  ed.addEventListener('dragleave', (e) => { e.target.closest('#drop')?.classList.remove('over'); });
  ed.addEventListener('drop', (e) => {
    const d = e.target.closest('#drop'); if (!d) return;
    e.preventDefault(); d.classList.remove('over');
    if (e.dataTransfer.files.length) upload([...e.dataTransfer.files]);
  });
}

export async function load() {
  try {
    const [list, u] = await Promise.all([api('GET', '/api/weeks'), api('GET', '/api/prices/usual').catch(() => ({}))]);
    usual = u;
    weeks = Object.fromEntries(list.map((w) => [w.id, toClient(w)]));
    let saved = null;
    try { saved = Number(localStorage.getItem('inv-sel')); } catch { /* ignore */ }
    if (!weeks[sel]) sel = weeks[saved] ? saved : sorted()[0]?.id ?? null;
    loaded = true;
    renderAll(); renderEditor();
  } catch (e) {
    $('#list').innerHTML = `<div class="empty">Could not reach the server.<br>${esc(e.message)}</div>`;
  }
}

export function init() { bind(); }
export function rerender() { renderAll(); if (!hasUnsaved()) renderEditor(); }

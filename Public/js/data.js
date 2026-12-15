// Data view: F8 import (preview → confirm), F9 quick analysis, F3/F4 backup and restore.
import { $, esc, api, money, fmtNum, fmtD, toast, confirmClick } from './common.js';
import { renderAnalytics, bindItemToggle } from './analytics.js';

let preview = null;
let quick = null;     // last quick analysis result
let onImported = () => {};

const ICON = { items: 'Items', card: 'Card', petty: 'Cash', water: 'Water', other: 'Pay' };

function renderPreview() {
  const el = $('#iPreview');
  if (!preview) { el.innerHTML = ''; return; }
  const p = preview;
  const newTotal = p.new.items + p.new.transactions + p.new.water;
  const foundTotal = p.found.items + p.found.transactions + p.found.water;
  const skipped = foundTotal - newTotal;
  el.innerHTML = `<div class="card pv">
    <div class="sech"><h3>${esc(p.fileName)}</h3><span class="muted">${p.sheets.length} sheet${p.sheets.length > 1 ? 's' : ''}</span></div>
    ${p.alreadyImported ? `<p class="warn">This exact file was already imported on ${esc(fmtD(p.alreadyImported.importedAt.slice(0, 10)))}. Rows that are already in the app will be skipped.</p>` : ''}
    <div class="sheets">
      ${p.sheets.map((s) => `<div class="sheet${s.type ? '' : ' off'}">
        <span class="badge">${esc(ICON[s.type] || '—')}</span>
        <div>
          <strong>${esc(s.name)}</strong> <span class="muted">→ ${esc(s.label)}${s.source ? ` (${esc(s.source)})` : ''}</span>
          ${s.type ? `<small>${fmtNum(s.rows, 0)} rows · ${esc(s.from ? `${fmtD(s.from)} – ${fmtD(s.to)}` : 'no dates')} · ${esc(s.type === 'water' ? `${money(s.total)} worth of bottles` : money(s.total))}</small>` : '<small>No date, item or amount columns were found on this sheet.</small>'}
          ${s.notes?.length ? `<ul class="notes">${s.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
          ${s.mismatchCount ? `<details class="mm"><summary>${s.mismatchCount} order${s.mismatchCount > 1 ? 's' : ''} where the items don't add up to the written total</summary>
            <p class="muted small">These are imported as written, item by item. Worth a look in the original sheet: an item may be missing or mistyped.</p>
            <div class="scroll"><table class="tbl"><thead><tr><th>Order date</th><th class="r">Items add up to</th><th class="r">Written total</th><th class="r">Difference</th></tr></thead><tbody>
            ${s.mismatches.map((m) => `<tr><td>${esc(fmtD(m.date))}</td><td class="r">${esc(money(m.lines))}</td><td class="r">${esc(money(m.written))}</td><td class="r">${esc(money(m.written - m.lines))}</td></tr>`).join('')}
            </tbody></table></div></details>` : ''}
          ${s.skipped ? `<small class="muted">${s.skipped} row${s.skipped > 1 ? 's' : ''} without a date or amount were skipped.</small>` : ''}
        </div></div>`).join('')}
    </div>
    <div class="pvfoot">
      <p>${newTotal ? `<b>Ready to add:</b> ${[
        p.new.items && `${fmtNum(p.new.items, 0)} item lines (grouped into weeks)`,
        p.new.transactions && `${fmtNum(p.new.transactions, 0)} payments`,
        p.new.water && `${fmtNum(p.new.water, 0)} water deliveries`].filter(Boolean).map(esc).join(', ')}.` : '<b>Everything in this file is already in the app.</b>'}
        ${skipped > 0 ? `<br><span class="muted">${fmtNum(skipped, 0)} rows are already in the app and will be skipped.</span>` : ''}</p>
      <div class="acts"><button class="ghost" data-act="cancel">Cancel</button>${newTotal ? '<button class="pri" data-act="commit">Import</button>' : ''}</div>
    </div>
  </div>`;
}

async function renderHistory() {
  try {
    const list = await api('GET', '/api/imports');
    $('#iHistory').innerHTML = list.length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>File</th><th>Imported</th><th class="r">Items</th><th class="r">Payments</th><th class="r">Water</th><th></th></tr></thead><tbody>
      ${list.map((i) => `<tr><td>${esc(i.fileName)}</td><td>${esc(fmtD(i.importedAt.slice(0, 10)))}</td><td class="r">${fmtNum(i.summary.items || 0, 0)}</td><td class="r">${fmtNum(i.summary.transactions || 0, 0)}</td><td class="r">${fmtNum(i.summary.water || 0, 0)}</td>
        <td class="r"><button data-undo="${i.id}">Undo import</button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">Nothing imported yet.</p>';
  } catch (e) { toast(e.message); }
}

async function upload(file) {
  const msg = $('#iMsg');
  msg.textContent = `Reading ${file.name}…`;
  preview = null; renderPreview();
  const fd = new FormData(); fd.append('file', file);
  try {
    preview = await api('POST', '/api/import/preview', fd);
    msg.textContent = '';
    renderPreview();
    $('#iPreview').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { msg.textContent = e.message; }
}

// ---------- F9 quick analysis ----------
async function analyze(file) {
  const msg = $('#qMsg'), out = $('#qResult');
  msg.textContent = `Analysing ${file.name}…`; out.innerHTML = ''; quick = null;
  const fd = new FormData(); fd.append('file', file);
  try {
    quick = await api('POST', '/api/analyze', fd);
    const found = quick.found.items + quick.found.transactions + quick.found.water;
    msg.innerHTML = found
      ? `<b>${esc(quick.fileName)}</b>: ${quick.sheets.filter((s) => s.type).map((s) => `${esc(s.name)} → ${esc(s.label)} (${fmtNum(s.rows, 0)})`).join(' · ')}. Nothing has been saved. <button class="pri" data-act="qsave">Save into the app</button>`
      : `<b>${esc(quick.fileName)}</b>: no recognisable data was found. The column headings each sheet needs are listed under Import.`;
    if (found) {
      const root = document.createElement('div');
      out.appendChild(root);
      renderAnalytics(root, quick.analytics, { title: quick.fileName });
      bindItemToggle(root, () => quick?.analytics.purchases);
    }
  } catch (e) { msg.textContent = e.message; }
}

// ---------- F3 / F4 backup and restore ----------
let restoreFile = null;
function showRestore() {
  $('#rMsg').innerHTML = restoreFile
    ? `Ready to restore <b>${esc(restoreFile.name)}</b>. This <b>replaces all current data</b> with the backup. <button class="danger" data-act="restore">Restore</button> <button class="ghost" data-act="rcancel">Cancel</button>`
    : '';
}
async function doRestore(btn) {
  if (!confirmClick(btn, 'Click again to replace everything')) return;
  btn.disabled = true; btn.textContent = 'Restoring…';
  const fd = new FormData(); fd.append('file', restoreFile);
  try {
    const r = await api('POST', '/api/restore', fd);
    restoreFile = null;
    $('#rMsg').textContent = `Restored the backup from ${fmtD(String(r.backupDate).slice(0, 10))}: ${fmtNum(r.counts.weeks || 0, 0)} weeks, ${fmtNum(r.counts.transactions || 0, 0)} payments, ${fmtNum(r.receipts, 0)} receipts.`;
    renderHistory(); onImported();
  } catch (e) { $('#rMsg').textContent = e.message; restoreFile = null; }
}

function dropZone(zone, input, onFile) {
  input.addEventListener('change', (e) => { if (e.target.files[0]) onFile(e.target.files[0]); e.target.value = ''; });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]); });
}

function bind() {
  dropZone($('#iDrop'), $('#iFile'), upload);
  dropZone($('#qDrop'), $('#qFile'), analyze);
  dropZone($('#rDrop'), $('#rFile'), (f) => { restoreFile = f; showRestore(); });
  $('#qMsg').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act="qsave"]'); if (!b || !quick) return;
    b.disabled = true; b.textContent = 'Saving…';
    try {
      const r = await api('POST', '/api/import/commit', { token: quick.token });
      $('#qMsg').innerHTML = `Saved: ${fmtNum(r.items, 0)} item lines${r.weeksCreated ? ` in ${r.weeksCreated} new weeks` : ''}, ${fmtNum(r.transactions, 0)} payments and ${fmtNum(r.water, 0)} water deliveries. It appears in the import history below.`;
      quick = null; renderHistory(); onImported();
    } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'Save into the app'; }
  });
  $('#rMsg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'restore') doRestore(b);
    if (b.dataset.act === 'rcancel') { restoreFile = null; showRestore(); }
  });

  $('#iPreview').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'cancel') { preview = null; renderPreview(); return; }
    b.disabled = true; b.textContent = 'Importing…';
    try {
      const r = await api('POST', '/api/import/commit', { token: preview.token });
      preview = null; renderPreview();
      $('#iMsg').innerHTML = `Imported ${fmtNum(r.items, 0)} item lines${r.weeksCreated ? ` into ${r.weeksCreated} new weeks` : ''}, ${fmtNum(r.transactions, 0)} payments and ${fmtNum(r.water, 0)} water deliveries. <a href="#analytics">See the analytics →</a>`;
      renderHistory(); onImported();
    } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'Import'; }
  });

  $('#iHistory').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-undo]'); if (!b) return;
    if (!confirmClick(b, 'Click again to remove its data')) return;
    try {
      await api('DELETE', `/api/imports/${b.dataset.undo}`);
      toast('Import undone. Its rows were removed.');
      renderHistory(); onImported();
    } catch (err) { toast(err.message); }
  });
}

export function load() { renderHistory(); }
export function init(cb) { onImported = cb; bind(); }

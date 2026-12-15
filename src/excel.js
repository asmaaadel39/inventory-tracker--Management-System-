// Builds the Excel export (monthly totals, weekly summary, all items) with ExcelJS.
const ExcelJS = require('exceljs');

const monthKey = (d) => d.slice(0, 7);
const monthName = (k) => {
  const [y, m] = k.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

function styleHeader(sheet) {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B0C0D' } };
  row.height = 22;
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

async function buildWorkbook(weeks, currency = 'AED', transactions = [], water = []) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Inventory Tracker';
  wb.created = new Date();
  const money = `#,##0.00 "${currency.replace(/"/g, '')}"`;
  const asc = [...weeks].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

  // 1. Monthly totals
  const months = new Map();
  for (const w of asc) {
    const k = monthKey(w.date);
    const m = months.get(k) || { weeks: 0, total: 0 };
    m.weeks += 1; m.total += w.total;
    months.set(k, m);
  }
  const ms = wb.addWorksheet('Monthly totals');
  ms.columns = [
    { header: 'Month', key: 'month', width: 22 },
    { header: 'Weeks', key: 'weeks', width: 10 },
    { header: 'Total', key: 'total', width: 18, style: { numFmt: money } },
  ];
  for (const [k, m] of months) ms.addRow({ month: monthName(k), weeks: m.weeks, total: m.total });
  if (months.size) {
    const last = ms.rowCount;
    const r = ms.addRow({ month: 'Grand total', weeks: { formula: `SUM(B2:B${last})` }, total: { formula: `SUM(C2:C${last})` } });
    r.font = { bold: true };
  }
  styleHeader(ms);

  // 2. Weekly summary
  const ws = wb.addWorksheet('Weekly summary');
  ws.columns = [
    { header: 'Week starting', key: 'date', width: 15 },
    { header: 'Items', key: 'items', width: 8 },
    { header: 'Week total', key: 'total', width: 18, style: { numFmt: money } },
    { header: 'Payment proof', key: 'proof', width: 15 },
    { header: 'Proof files', key: 'files', width: 40 },
    { header: 'Notes', key: 'note', width: 40 },
  ];
  for (const w of asc) {
    const row = ws.addRow({
      date: w.date, items: w.items.length, total: w.total,
      proof: w.proofs.length ? 'Attached' : 'Missing',
      files: w.proofs.map((p) => p.name).join(', '), note: w.note,
    });
    if (!w.proofs.length) row.getCell('proof').font = { bold: true, color: { argb: 'FFE8251A' } };
  }
  styleHeader(ws);

  // 3. All items, with live line-total formulas
  const is = wb.addWorksheet('All items');
  is.columns = [
    { header: 'Week starting', key: 'date', width: 15 },
    { header: 'Month', key: 'month', width: 18 },
    { header: 'Item', key: 'name', width: 32 },
    { header: 'Quantity', key: 'qty', width: 12 },
    { header: 'Unit price', key: 'price', width: 16, style: { numFmt: money } },
    { header: 'Line total', key: 'line', width: 18, style: { numFmt: money } },
  ];
  for (const w of asc) {
    for (const it of w.items) {
      const r = is.rowCount + 1;
      is.addRow({
        date: it.date || w.date, month: monthName(monthKey(it.date || w.date)), name: it.name, qty: it.qty, price: it.price,
        line: { formula: `D${r}*E${r}`, result: it.qty * it.price },
      });
    }
  }
  styleHeader(is);

  // 4. Payments
  if (transactions.length) {
    const ps = wb.addWorksheet('Payments');
    ps.columns = [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Source', key: 'source', width: 14 },
      { header: 'Type', key: 'kind', width: 16 },
      { header: 'Vendor', key: 'vendor', width: 20 },
      { header: 'Category', key: 'category', width: 24 },
      { header: 'Description', key: 'description', width: 40 },
      { header: 'Money out', key: 'out', width: 14, style: { numFmt: money } },
      { header: 'Money in', key: 'in', width: 14, style: { numFmt: money } },
      { header: 'Counted balance', key: 'bal', width: 16, style: { numFmt: money } },
      { header: 'Reference', key: 'reference', width: 22 },
      { header: 'Remarks', key: 'remarks', width: 40 },
    ];
    const kindLabel = { expense: 'Payment', topup: 'Cash received', balance: 'Balance count' };
    for (const t of transactions) {
      ps.addRow({
        date: t.date, source: t.source, kind: kindLabel[t.kind], vendor: t.vendor, category: t.category, description: t.description,
        out: t.kind === 'expense' ? t.amount : null, in: t.kind === 'topup' ? t.amount : null,
        bal: t.kind === 'balance' ? t.amount : t.balanceAfter, reference: t.reference, remarks: t.remarks,
      });
    }
    styleHeader(ps);
  }

  // 5. Water deliveries
  if (water.length) {
    const ws2 = wb.addWorksheet('Water deliveries');
    ws2.columns = [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Bottles', key: 'pcs', width: 10 },
      { header: 'Amount', key: 'amount', width: 14, style: { numFmt: money } },
    ];
    water.forEach((w) => ws2.addRow({ date: w.date, pcs: w.pcs, amount: w.amount }));
    styleHeader(ws2);
  }

  return wb.xlsx.writeBuffer();
}

module.exports = { buildWorkbook };

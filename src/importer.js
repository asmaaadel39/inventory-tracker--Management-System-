// Reads an Excel workbook and turns each recognised sheet into app data.
//
// Recognised sheet layouts (detected from the header row, so column order doesn't matter):
//   items   – Date | Item | Quantity | Unit price | Total price        → weekly items
//   card    – Date | Receipt number | Company | Purpose | Total          → payments (Debit card)
//   petty   – Date | Description | Cash (Out) | Cash (In) | Balance     → payments (Petty cash)
//   water   – Date | PCS | Amount | Balance  (Al Ain Water style)       → water deliveries
//   other   – Date | Description/Vendor | Amount                        → payments (source = sheet name)
const { Readable } = require('node:stream');
const ExcelJS = require('exceljs');
const { classify, cleanText } = require('./categories');

const round2 = (n) => Math.round(n * 100) / 100;
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const FEE_RE = /\b(fees?|vat|tax|shipping|delivery|dekiver|service charge|tips?)\b/i;
const DISCOUNT_RE = /\b(discount|promo|voucher|coupon|refund)\b/i;
const TOTAL_RE = /^\s*(sub)?total\b/i;

// ---------- cell helpers ----------
function value(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return value(v.result);
    if ('formula' in v || 'sharedFormula' in v) return null; // formula without cached result
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
    if ('text' in v) return v.text;
    if ('error' in v) return null;
    return null;
  }
  return v;
}
const isFormula = (v) => !!(v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v));

function num(v) {
  v = value(v);
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const s = v.replace(/aed|dhs?|,/gi, '').trim();
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  }
  return null;
}

const ymd = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};
function toDate(v) {
  v = value(v);
  if (v instanceof Date) return ymd(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === 'number' && v > 20000 && v < 80000) { // Excel serial date
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return ymd(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) { // day/month/year (UAE)
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return ymd(y, +m[2], +m[1]);
  }
  if ((m = s.match(/^(\d{1,2})[\s/-]([a-z]{3,4})[a-z]*[\s/-](\d{4})$/i)) && MONTHS[m[2].toLowerCase()]) return ymd(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  return null;
}

function rowValues(row, width) {
  const out = [];
  for (let c = 1; c <= width; c++) out.push(row.getCell(c).value);
  return out;
}

// ---------- layout detection ----------
const norm = (s) => String(value(s) ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

function findColumns(headers) {
  const h = headers.map(norm);
  const find = (re, not) => h.findIndex((x) => x && re.test(x) && !(not && not.test(x)));
  return {
    date: find(/\bdate\b|week starting|^day$/),
    item: find(/\bitem|product\b/, /\bitems$/),
    qty: find(/\bqty\b|quantity|\bpcs\b|pieces/),
    unit: find(/unit/),
    price: find(/^(price|cost|rate)\b/),
    total: find(/total|line|amount/, /unit|week total|running/),
    receipt: find(/receipt|invoice|\bref/),
    company: find(/company|vendor|merchant|supplier|shop|store/),
    purpose: find(/purpose|category|details/),
    desc: find(/desc|particular|details|purpose|narration/),
    category: find(/categ/),
    out: find(/\(out\)|\bout\b|paid|debit|expense|withdraw/),
    in: find(/\(in\)|\bin\b|credit|received|deposit/),
    balance: find(/balance/),
    remarks: find(/remark|note|comment/),
    amount: find(/amount|total|price|cost/, /balance|running|unit/),
  };
}

function detect(sheet) {
  const width = Math.max(sheet.columnCount, 1);
  const limit = Math.min(sheet.rowCount, 15);
  for (let r = 1; r <= limit; r++) {
    const headers = rowValues(sheet.getRow(r), width);
    const textCells = headers.filter((v) => typeof value(v) === 'string' && value(v).trim()).length;
    if (textCells < 2) continue;
    const c = findColumns(headers);
    const has = (k) => c[k] >= 0;
    if (has('item') && has('qty') && (has('unit') || has('total') || has('price'))) return { type: 'items', headerRow: r, cols: c, width };
    if (has('out') && has('in')) return { type: 'petty', headerRow: r, cols: c, width };
    if (has('qty') && has('amount') && !has('item')) return { type: 'water', headerRow: r, cols: c, width };
    if (has('date') && has('receipt') && (has('total') || has('amount'))) return { type: 'card', headerRow: r, cols: c, width };
    if (has('date') && (has('desc') || has('company')) && has('amount')) return { type: 'other', headerRow: r, cols: c, width };
  }
  return null;
}

function sourceName(sheetName, type) {
  if (type === 'petty' || /petty/i.test(sheetName)) return 'Petty cash';
  if (/card/i.test(sheetName)) return 'Debit card';
  return cleanText(sheetName) || 'Other';
}

// ---------- per-layout parsers ----------
function parseItems(sheet, { headerRow, cols, width }, out, report) {
  // Orders are separated by a date row or a blank row. A written total can be a subtotal
  // (items only) followed by fees and a grand total, so totals are compared with the running sum.
  let date = null, sum = 0, lines = 0, afterTotal = false;
  const reset = () => { sum = 0; lines = 0; afterTotal = false; };
  const checkTotal = (written) => {
    if (lines && Math.abs(round2(sum) - round2(written)) > 0.05) report.mismatches.push({ date, lines: round2(sum), written: round2(written) });
    afterTotal = true;
  };
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const v = rowValues(sheet.getRow(r), width);
    if (v.every((x) => { const y = value(x); return y === null || (typeof y === 'string' && !y.trim()); })) { reset(); continue; }
    const at = (k) => (cols[k] >= 0 ? v[cols[k]] : null);
    const d = toDate(at('date'));
    if (d) { date = d; reset(); }
    const name = cleanText(value(at('item')));
    const qtyRaw = num(at('qty'));
    const unitCell = at('unit'), totalCell = at('total');
    const unitV = num(unitCell), totalV = num(totalCell);
    const plainPrice = cols.unit < 0 && cols.total < 0 ? num(at('price')) : null; // a plain "Price" column is a unit price
    const remarkText = [value(totalCell), value(at('remarks'))].filter((x) => typeof x === 'string' && x.trim() && num(x) === null).map(cleanText).join(' · ');

    if (!name || TOTAL_RE.test(name)) {
      const written = totalV ?? unitV;
      if (written != null) checkTotal(written);
      continue;
    }
    if (!date) { report.skipped++; continue; }
    const isAdjustment = FEE_RE.test(name) || DISCOUNT_RE.test(name);
    if (afterTotal && !isAdjustment) reset(); // a new order started right after the previous total
    afterTotal = false;

    // Work out the line total. Your sheet uses two layouts:
    //  • Unit price is a formula (=Total/Qty) and Total holds the line total
    //  • Total is empty and the "Unit price" column holds the line total
    let line, orderTotalOnRow = null;
    if (plainPrice != null) line = plainPrice * (qtyRaw && qtyRaw > 0 ? qtyRaw : 1);
    else if (isFormula(unitCell) && totalV != null) line = totalV;
    else if (unitV != null && totalV != null) {
      const q = qtyRaw || 1;
      if (Math.abs(unitV * q - totalV) < 0.05) line = totalV; // unit × qty = total
      else if (isAdjustment) { line = unitV; orderTotalOnRow = totalV; } // fee row that also carries the order total
      else line = totalV;
    } else if (totalV != null) line = totalV;
    else if (unitV != null) line = unitV;
    else { report.skipped++; continue; }

    if (DISCOUNT_RE.test(name) && line > 0) line = -line;
    const qty = qtyRaw && qtyRaw > 0 ? qtyRaw : 1;
    if (line !== 0 || !isAdjustment) { // free delivery lines are not stored
      out.items.push({ date, name, qty, price: Math.round((line / qty) * 1e6) / 1e6, note: remarkText });
      sum += line; lines++;
    }
    if (orderTotalOnRow != null) checkTotal(orderTotalOnRow);
  }
}

function parseCard(sheet, { headerRow, cols, width }, out, report, source) {
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const v = rowValues(sheet.getRow(r), width);
    const at = (k) => (cols[k] >= 0 ? v[cols[k]] : null);
    const date = toDate(at('date'));
    const amount = num(at(cols.total >= 0 ? 'total' : 'amount'));
    if (!date || amount == null) { if (v.some((x) => value(x) !== null)) report.skipped++; continue; }
    const vendor = cleanText(value(at('company'))) || '';
    const description = cleanText(value(at('purpose'))) || '';
    const { vendor: vend, category } = classify(`${vendor} ${description}`, vendor);
    out.transactions.push({
      date, source, kind: amount < 0 ? 'topup' : 'expense', vendor: vend, category, description,
      amount: Math.abs(amount), balanceAfter: null,
      reference: cleanText(String(value(at('receipt')) ?? '')).replace(/^"+|"+$/g, ''),
      remarks: cleanText(value(at('remarks'))) || '',
    });
  }
}

const TOPUP_RE = /\b(gives?|gave|given|received|cash from|top ?up from)\b/i;
const CARRY_RE = /opening balance|remaining balance|balance (from|b\/?f|brought)|carried|brought forward/i;

function parsePetty(sheet, { headerRow, cols, width }, out, report) {
  let lastDate = null;
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const v = rowValues(sheet.getRow(r), width + 2);
    const at = (k) => (cols[k] >= 0 ? v[cols[k]] : null);
    const rawDate = value(at('date'));
    const date = toDate(rawDate);
    let desc = cleanText(value(at('desc')));
    if (!date && typeof rawDate === 'string' && rawDate.trim()) desc = [cleanText(rawDate), desc].filter(Boolean).join(' – ');
    const outV = num(at('out')), inV = num(at('in')), balV = num(at('balance'));
    const used = new Set(Object.values(cols).filter((i) => i >= 0));
    const extra = v.filter((x, i) => !used.has(i) && typeof value(x) === 'string' && value(x).trim()).map((x) => cleanText(value(x)));
    const remarks = [cleanText(value(at('remarks'))), ...extra].filter(Boolean).join(' · ');
    if (!desc && outV == null && inV == null) continue;
    const day = date || lastDate;
    if (!day) { report.skipped++; continue; }
    if (date) lastDate = date;
    const base = { date: day, source: 'Petty cash', description: desc || '', reference: '', remarks, balanceAfter: null };

    if (CARRY_RE.test(desc || '')) {
      const amt = inV ?? outV ?? balV;
      if (amt != null) out.transactions.push({ ...base, kind: 'balance', vendor: '', category: 'Balance carried forward', amount: amt });
      report.notes.add('Opening and "remaining balance" rows are kept as balance checkpoints, not counted as new money.');
      continue;
    }
    if (TOPUP_RE.test(desc || '') && !/water/i.test(desc)) {
      const stated = Number((desc.match(/(\d[\d,]*(\.\d+)?)/) || [])[1]?.replace(/,/g, ''));
      const amount = Number.isFinite(stated) && stated > 0 ? stated : (inV ?? outV);
      if (amount == null) { report.skipped++; continue; }
      const t = { ...base, kind: 'topup', vendor: '', category: 'Cash received', amount };
      if (inV != null && Math.abs(inV - amount) > 0.01) {
        t.balanceAfter = inV;
        report.notes.add('Where "Cash (In)" held the new balance instead of the amount received, the amount is taken from the description (e.g. "gives me 500") and the balance is kept as a cash count.');
      }
      if (inV == null && outV != null) report.notes.add('Cash received that was typed in the "Cash (Out)" column is counted as money in.');
      out.transactions.push(t);
      continue;
    }
    if (outV != null) {
      const { vendor, category } = classify(desc || '', '');
      out.transactions.push({ ...base, kind: 'expense', vendor, category, amount: outV });
    } else if (inV != null) {
      out.transactions.push({ ...base, kind: 'topup', vendor: '', category: 'Cash received', amount: inV });
    } else if (balV != null) {
      out.transactions.push({ ...base, kind: 'balance', vendor: '', category: 'Balance check', amount: balV });
    }
  }
}

function parseWater(sheet, { headerRow, cols, width }, out) {
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const v = rowValues(sheet.getRow(r), width);
    const date = toDate(v[cols.date >= 0 ? cols.date : 0]);
    const pcs = num(v[cols.qty]);
    const amount = num(v[cols.amount]);
    if (date && pcs != null && amount != null) out.water.push({ date, pcs, amount });
  }
}

function parseOther(sheet, { headerRow, cols, width }, out, report, source) {
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const v = rowValues(sheet.getRow(r), width);
    const at = (k) => (cols[k] >= 0 ? v[cols[k]] : null);
    const date = toDate(at('date'));
    const amount = num(at('amount'));
    if (!date || amount == null) continue;
    const vendorText = cleanText(value(at('company'))) || '';
    const description = cleanText(value(at('desc'))) || '';
    const { vendor, category } = classify(`${vendorText} ${description}`, vendorText);
    out.transactions.push({
      date, source, kind: amount < 0 ? 'topup' : 'expense', vendor, category, description,
      amount: Math.abs(amount), balanceAfter: null, reference: cleanText(String(value(at('receipt')) ?? '')), remarks: cleanText(value(at('remarks'))) || '',
    });
  }
}

// ---------- entry point ----------
const LABELS = { items: 'Purchased items', card: 'Card payments', petty: 'Petty cash ledger', water: 'Water deliveries', other: 'Payments' };

async function parseWorkbook(buffer, fileName = 'file.xlsx') {
  const wb = new ExcelJS.Workbook();
  if (/\.csv$/i.test(fileName)) {
    // Keep cells as text (dates are read by toDate as day/month/year or ISO), numbers as numbers
    await wb.csv.read(Readable.from(buffer), {
      sheetName: fileName.replace(/^.*[\\/]/, '').replace(/\.csv$/i, '').slice(0, 31) || 'CSV',
      map: (v) => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v),
    });
  } else {
    await wb.xlsx.load(buffer);
  }
  const out = { items: [], transactions: [], water: [] };
  const sheets = [];
  wb.eachSheet((sheet) => {
    const name = sheet.name.trim();
    const layout = detect(sheet);
    if (!layout) { sheets.push({ name, type: null, label: 'Not recognised – skipped', rows: 0 }); return; }
    const before = { items: out.items.length, transactions: out.transactions.length, water: out.water.length };
    const report = { skipped: 0, mismatches: [], notes: new Set() };
    const source = sourceName(name, layout.type);
    if (layout.type === 'items') parseItems(sheet, layout, out, report);
    if (layout.type === 'card') parseCard(sheet, layout, out, report, source);
    if (layout.type === 'petty') parsePetty(sheet, layout, out, report);
    if (layout.type === 'water') parseWater(sheet, layout, out, report);
    if (layout.type === 'other') parseOther(sheet, layout, out, report, source);

    const added = (k) => out[k].slice(before[k]);
    const rows = added('items').concat(added('transactions'), added('water'));
    const dates = rows.map((x) => x.date).sort();
    const money = layout.type === 'items'
      ? added('items').reduce((a, i) => a + i.qty * i.price, 0)
      : layout.type === 'water' ? added('water').reduce((a, w) => a + w.amount, 0)
        : added('transactions').filter((t) => t.kind === 'expense').reduce((a, t) => a + t.amount, 0);
    sheets.push({
      name, type: layout.type, label: LABELS[layout.type], source: layout.type === 'items' || layout.type === 'water' ? null : source,
      rows: rows.length, from: dates[0] || null, to: dates.at(-1) || null, total: round2(money),
      skipped: report.skipped, notes: [...report.notes],
      mismatches: report.mismatches.slice(0, 50), mismatchCount: report.mismatches.length,
    });
  });
  return { ...out, sheets };
}

module.exports = { parseWorkbook, toDate, detect };

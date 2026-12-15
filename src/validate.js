// Input validation helpers for the API.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function toNumber(v) {
  if (v === '' || v === null || v === undefined) return 0;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

// Returns { value } or { error }.
function parseWeekBody(body, { partial = false } = {}) {
  const out = {};
  if (!body || typeof body !== 'object') return { error: 'Request body must be a JSON object.' };

  if (body.date !== undefined || !partial) {
    if (!isValidDate(body.date)) return { error: 'date must be a valid YYYY-MM-DD date.' };
    out.date = body.date;
  }
  if (body.note !== undefined) {
    if (typeof body.note !== 'string' || body.note.length > 2000) return { error: 'note must be text (max 2000 characters).' };
    out.note = body.note;
  }
  if (body.items !== undefined) {
    if (!Array.isArray(body.items) || body.items.length > 500) return { error: 'items must be a list (max 500).' };
    const items = [];
    for (const raw of body.items) {
      const name = String(raw?.name ?? '').trim().slice(0, 200);
      const qty = toNumber(raw?.qty);
      const price = toNumber(raw?.price);
      if (Number.isNaN(qty) || Number.isNaN(price)) return { error: `Quantity and price must be numbers (item "${name}").` };
      if (qty < 0) return { error: `Quantity cannot be negative (item "${name}").` };
      if (!name && !qty && !price) continue; // skip blank rows
      const item = { name, qty, price }; // negative price = discount
      if (raw.date) { if (!isValidDate(raw.date)) return { error: `Invalid order date for item "${name}".` }; item.date = raw.date; }
      if (typeof raw.note === 'string') item.note = raw.note.slice(0, 500);
      if (Number.isInteger(raw.importId) && raw.importId > 0) item.importId = raw.importId;
      items.push(item);
    }
    out.items = items;
  }
  return { value: out };
}

const SOURCES_MAX = 60;
function parseTransactionBody(b) {
  if (!b || typeof b !== 'object') return { error: 'Request body must be a JSON object.' };
  if (!isValidDate(b.date)) return { error: 'date must be a valid YYYY-MM-DD date.' };
  const source = String(b.source ?? '').trim().slice(0, SOURCES_MAX);
  if (!source) return { error: 'Choose where the money came from (e.g. Petty cash).' };
  if (!['expense', 'topup', 'balance'].includes(b.kind)) return { error: 'kind must be expense, topup or balance.' };
  const amount = toNumber(b.amount);
  if (Number.isNaN(amount) || amount <= 0) return { error: 'Amount must be a number above zero.' };
  const text = (v, n) => String(v ?? '').trim().slice(0, n);
  return { value: {
    date: b.date, source, kind: b.kind, amount,
    vendor: text(b.vendor, 120), category: text(b.category, 120), description: text(b.description, 500),
    reference: text(b.reference, 120), remarks: text(b.remarks, 500),
  } };
}

module.exports = { isValidDate, parseWeekBody, parseTransactionBody };

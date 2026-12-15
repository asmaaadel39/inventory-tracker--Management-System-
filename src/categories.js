// Assigns a vendor and a spending category from free text (description / company).
// Add your own rules here — the first match wins.
const VENDOR_RULES = [
  [/katrina/i, 'Katrina Store'],
  [/al ?ain water/i, 'Al Ain Water'],
  [/talabat/i, 'Talabat'],
  [/\bnoon\b/i, 'Noon'],
  [/carrefour/i, 'Carrefour'],
  [/amazon/i, 'Amazon'],
  [/ikea/i, 'IKEA'],
  [/careem/i, 'Careem'],
  [/\baxs\b/i, 'AXS'],
  [/green souq/i, 'Green Souq'],
  [/adobe/i, 'Adobe'],
  [/pharmacy/i, 'Pharmacy'],
];

const CATEGORY_RULES = [
  [/birthday|farewell|cake|gift|eid|party|celebrat|wedding|baby/i, 'Celebrations & gifts'],
  [/water/i, 'Drinking water'],
  [/plant|green souq/i, 'Plants'],
  [/careem|axs|transport|taxi|uber|delivery to|parking/i, 'Transport & delivery'],
  [/adobe|software|subscription|licen[cs]e/i, 'Software'],
  [/credit for calls|mobile|recharge|phone/i, 'Phone credit'],
  [/pharmacy|medic|first aid/i, 'Health & first aid'],
  [/paper|a4|stationery|printer|toner/i, 'Stationery'],
  [/talabat|noon|katrina|carrefour|amazon|ikea|office suppl|grocer|snack|fruit|cookie|coffee/i, 'Office supplies & pantry'],
];

function cleanText(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/\s+/g, ' ').trim();
}

function classify(text, vendorHint = '') {
  const t = cleanText(text);
  const vendorRule = VENDOR_RULES.find(([re]) => re.test(t));
  // No known vendor: use the company given, or the start of the description ("Plants Maintenance")
  const lead = t.split(/\s[-–(]|[-–(]\s|\bfrom\b|\bby\b/i)[0].trim().slice(0, 40);
  const vendor = vendorRule ? vendorRule[1] : (cleanText(vendorHint) || lead.replace(/\b\w/g, (c) => c.toUpperCase()) || 'Other');
  const catRule = CATEGORY_RULES.find(([re]) => re.test(t));
  return { vendor, category: catRule ? catRule[1] : 'Other' };
}

module.exports = { classify, cleanText };

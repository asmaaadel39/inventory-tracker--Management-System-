// Optional Claude integration (F12 recommendations, F13 market watch).
// Uses the Anthropic Messages API with the server-side web search tool.
// Without ANTHROPIC_API_KEY everything here reports "off" and the rest of the app works normally.
const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';

class AiError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; this.public = true; }
}

function createAi({ apiKey = process.env.ANTHROPIC_API_KEY, model = process.env.ANTHROPIC_MODEL, fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const key = (apiKey || '').trim();
  const config = {
    model: (model || '').trim() || 'claude-sonnet-5-5',
    domains: (env.MARKET_DOMAINS || 'carrefouruae.com,talabat.com').split(',').map((d) => d.trim()).filter(Boolean),
    location: {
      type: 'approximate',
      city: env.MARKET_CITY || 'Dubai',
      country: env.MARKET_COUNTRY || 'AE',
      timezone: env.MARKET_TIMEZONE || 'Asia/Dubai',
    },
  };

  async function call(body) {
    let res;
    try {
      res = await fetchImpl(API_URL, {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': API_VERSION, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(180000),
      });
    } catch (e) {
      throw new AiError(e?.name === 'TimeoutError' ? 'The Anthropic API took too long to answer. Try again.' : 'Could not reach the Anthropic API. Check the internet connection.');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) throw new AiError('The Anthropic API key was not accepted. Check ANTHROPIC_API_KEY.', 401);
    if (res.status === 429) throw new AiError('The Anthropic API is rate-limiting requests. Wait a minute and try again.', 429);
    if (res.status === 404 && /model/i.test(data?.error?.message || '')) throw new AiError(`The model "${config.model}" is not available for this key. Set ANTHROPIC_MODEL.`, 400);
    if (!res.ok) throw new AiError(`The Anthropic API returned an error: ${data?.error?.message || res.status}`);
    return data;
  }

  /**
   * Ask Claude, optionally with web search. Returns { text, sources, searches }.
   * sources = every page the search returned (url, title, pageAge) — used to verify links.
   */
  async function ask({ system, prompt, maxTokens = 4000, search = null }) {
    if (!key) throw new AiError('AI is off. Add an Anthropic API key to use this feature (see docs/AI_SETUP.md).', 503);
    const tools = search ? [{
      type: 'web_search_20250305', name: 'web_search', max_uses: search.maxUses ?? 5,
      ...(search.allowedDomains?.length ? { allowed_domains: search.allowedDomains } : {}),
      user_location: config.location,
    }] : undefined;
    const messages = [{ role: 'user', content: prompt }];
    const content = [];
    for (let turn = 0; turn < 5; turn++) {
      const data = await call({ model: config.model, max_tokens: maxTokens, system, messages, ...(tools ? { tools } : {}) });
      content.push(...(data.content || []));
      if (data.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: data.content }); // continue a long search turn unchanged
    }
    const sources = [];
    let searches = 0;
    for (const block of content) {
      if (block.type === 'server_tool_use') searches++;
      if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
        for (const r of block.content) if (r.url) sources.push({ url: r.url, title: r.title || '', pageAge: r.page_age || null });
      }
      if (block.type === 'text') for (const c of block.citations || []) if (c.url) sources.push({ url: c.url, title: c.title || '', pageAge: null });
    }
    // The answer is the text after the last tool result
    let lastTool = -1;
    content.forEach((b, i) => { if (b.type === 'web_search_tool_result' || b.type === 'server_tool_use') lastTool = i; });
    const text = content.slice(lastTool + 1).filter((b) => b.type === 'text').map((b) => b.text).join('');
    return { text, sources: dedupe(sources), searches };
  }

  return { enabled: !!key, model: config.model, domains: config.domains, ask };
}

function dedupe(sources) {
  const seen = new Map();
  for (const s of sources) if (!seen.has(s.url) || (!seen.get(s.url).title && s.title)) seen.set(s.url, s);
  return [...seen.values()];
}

/** Pull the first JSON object out of Claude's answer (handles ```json fences and surrounding text). */
function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try { return JSON.parse(candidate); } catch { throw new AiError('Claude\'s answer could not be read. Try again.'); }
}

/** True when `url` is https and was one of the pages the web search actually returned. */
function isVerifiedUrl(url, sources) {
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return false;
  const norm = (u) => u.replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase();
  return sources.some((s) => norm(s.url) === norm(url));
}

module.exports = { createAi, extractJson, isVerifiedUrl, AiError };

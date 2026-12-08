// Google Gemini (REST, generateContent). Same request as AI Studio's "Get code":
// POST https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent
// with header x-goog-api-key. No extra package needed (Node's built-in fetch).
const https = require('https');
const dns = require('dns');
const config = require('../config');

// Some networks hang on IPv6 or refuse DNS lookups from Node. Connect over IPv4, and if the
// normal lookup fails, ask public DNS (the same fallback the database connection uses).
const publicDns = new dns.Resolver();
publicDns.setServers(['8.8.8.8', '1.1.1.1']);
function lookup4(host, opts, cb) {
  dns.lookup(host, { family: 4 }, (err, address, family) => {
    if (!err) return cb(null, opts && opts.all ? [{ address, family }] : address, family);
    publicDns.resolve4(host, (err2, list) => {
      if (err2 || !list?.length) return cb(err);
      cb(null, opts && opts.all ? [{ address: list[0], family: 4 }] : list[0], 4);
    });
  });
}

/** Minimal fetch over https with IPv4, returning { ok, status, headers, buffer, json() }. */
function httpsFetch(url, { method, headers, body, timeoutMs = 45_000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers, family: 4, lookup: lookup4, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, headers: res.headers, buffer, json: async () => JSON.parse(buffer.toString('utf8') || '{}') });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timed out after 45 s')));
    req.on('error', reject);
    req.end(body);
  });
}

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

class GeminiError extends Error {
  constructor(status, message, reason) {
    super(message);
    this.status = status;
    this.reason = reason; // 'bad_key' | 'quota' | 'busy' | 'error'
  }
}

/**
 * One generateContent call. body = { systemInstruction, contents, tools, generationConfig }.
 * Returns the parsed JSON response. Throws GeminiError.
 */
async function generate(body, { fetchImpl = httpsFetch, apiKey = config.ai.apiKey, model = config.ai.model } = {}) {
  if (!apiKey) throw new GeminiError(0, 'GEMINI_API_KEY is not set', 'bad_key');
  const url = `${BASE}/${encodeURIComponent(model)}:generateContent`;
  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
      });
    } catch (err) {
      if (attempt === 0) continue;
      throw new GeminiError(0, `Gemini not reachable: ${err.message}`, 'error');
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    const msg = data?.error?.message || `HTTP ${res.status}`;
    // Overloaded or a server hiccup: try once more after a second
    if ((res.status === 503 || res.status === 500) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }
    const reason =
      res.status === 429 ? 'quota'
      : res.status === 503 ? 'busy'
      : res.status === 403 || /api key/i.test(msg) ? 'bad_key'
      : 'error';
    throw new GeminiError(res.status, msg, reason);
  }
  throw new GeminiError(0, 'Gemini did not answer', 'error');
}

/** generate() with the main model; if it is busy, over its limit or unavailable, try the fallback model once. */
async function generateWithFallback(body, opts = {}) {
  try {
    return await generate(body, opts);
  } catch (err) {
    const fallback = opts.fallbackModel ?? config.ai.fallbackModel;
    const model = opts.model || config.ai.model;
    const retry = ['busy', 'quota'].includes(err.reason) || err.status === 404 || /no longer available|not found/i.test(err.message);
    if (!retry || !fallback || fallback === model) throw err;
    console.warn(`AI assistant: ${model} ${err.reason === 'quota' ? 'over its limit' : 'busy/unavailable'}; using ${fallback}`);
    try {
      return await generate(body, { ...opts, model: fallback });
    } catch (err2) {
      // Both busy (a short spike at Google): wait a moment and try the main model once more
      if (err2.reason !== 'busy' || opts.noWait) throw err2;
      await new Promise((r) => setTimeout(r, 3000));
      return generate(body, opts);
    }
  }
}

module.exports = { generate, generateWithFallback, GeminiError, httpsFetch };

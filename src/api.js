// Claude API from the browser: a small request queue with per-channel exclusivity,
// JSON extraction (first "{" to last "}"), retries with backoff, timeouts, and
// graceful degradation. Nothing here is ever awaited by the render loop.

import { CONFIG, getApiKey } from './config.js';

const MAX_CONCURRENT = 3;
const queue = [];
const busyChannels = new Set();
let running = 0;
let useExtras = true;      // fallbacks beta + output_config; dropped automatically if rejected
let authFailed = false;
const listeners = new Set();

/** Subscribe to activity changes: fn(inFlightCount, channel, event). */
export function onApiActivity(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(channel, ev) { for (const fn of listeners) { try { fn(running, channel, ev); } catch { /* ignore */ } } }

export function hasKey() { return !!getApiKey() && !authFailed; }
export function isChannelBusy(ch) { return busyChannels.has(ch); }
export function apiAuthFailed() { return authFailed; }

/** Pull a JSON object out of model text: everything between the first "{" and the last "}". */
export function extractJSON(text) {
  if (!text) throw new Error('empty response');
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no JSON object in response');
  const raw = text.slice(a, b + 1);
  try { return JSON.parse(raw); } catch {
    // Common model slips: trailing commas, smart quotes.
    const fixed = raw.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"');
    return JSON.parse(fixed);
  }
}

/**
 * Ask Claude for a JSON object.
 * opts: { system, text, images:[base64 jpeg], maxTokens, effort, timeoutMs, retries, channel, history }
 * Resolves to the parsed object; rejects on failure (callers always have a fallback).
 * If `channel` is given and already busy, rejects immediately with code 'busy'.
 */
export function callClaude(opts) {
  if (!hasKey()) return Promise.reject(Object.assign(new Error('no API key'), { code: 'nokey' }));
  if (opts.channel && busyChannels.has(opts.channel)) {
    return Promise.reject(Object.assign(new Error('channel busy'), { code: 'busy' }));
  }
  if (opts.channel) busyChannels.add(opts.channel);
  return new Promise((resolve, reject) => {
    queue.push({ opts, resolve, reject });
    pump();
  });
}

function pump() {
  while (running < MAX_CONCURRENT && queue.length) {
    const job = queue.shift();
    running++;
    emit(job.opts.channel, 'start');
    run(job.opts)
      .then(job.resolve, job.reject)
      .finally(() => {
        running--;
        if (job.opts.channel) busyChannels.delete(job.opts.channel);
        emit(job.opts.channel, 'end');
        pump();
      });
  }
}

async function run(opts) {
  const retries = opts.retries ?? 1;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const text = await request(opts);
      return extractJSON(text);
    } catch (e) {
      lastErr = e;
      if (e.code === 'auth' || e.code === 'refusal') break;
      if (attempt < retries) await sleep(700 * Math.pow(2, attempt) + Math.random() * 300);
    }
  }
  throw lastErr;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function request(opts) {
  const content = [];
  for (const img of opts.images || []) {
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img } });
  }
  content.push({ type: 'text', text: opts.text || 'Respond with JSON.' });
  const messages = [...(opts.history || []), { role: 'user', content }];

  const body = {
    model: CONFIG.MODEL,
    max_tokens: opts.maxTokens || 4000,
    system: opts.system,
    messages,
  };
  const headers = {
    'x-api-key': getApiKey(),
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
    'content-type': 'application/json',
  };
  if (useExtras) {
    body.output_config = { effort: opts.effort || 'low' };
    body.fallbacks = 'default';
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 45000);
  let res;
  try {
    res = await fetch(CONFIG.API_URL, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
  } catch (e) {
    throw Object.assign(new Error(e.name === 'AbortError' ? 'timeout' : 'network error'), { code: 'network' });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { const j = await res.json(); msg = j?.error?.message || msg; } catch { /* ignore */ }
    if (res.status === 401 || res.status === 403) {
      authFailed = true;
      throw Object.assign(new Error('API key rejected'), { code: 'auth' });
    }
    if (res.status === 400 && useExtras) {
      // Retry once without optional extras (older accounts / proxies may reject them).
      useExtras = false;
      return request(opts);
    }
    throw Object.assign(new Error(msg), { code: 'http', status: res.status });
  }

  const data = await res.json();
  if (data.stop_reason === 'refusal') throw Object.assign(new Error('refused'), { code: 'refusal' });
  const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  return text;
}

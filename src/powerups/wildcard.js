// WILDCARD MECHANICS: game mechanics invented at runtime by Claude, run in a sandbox.
//
// Safety layers (best-effort, browser-side):
//  1. Static rejection of dangerous identifiers (window, document, fetch, eval, Function,
//     import, globalThis, XMLHttpRequest, localStorage, constructor, prototype, __proto__)
//     plus `while`/`do` loops and brace-less `for` loops (infinite-loop risk).
//  2. Compiled with new Function('api','dt','t', body) in strict mode with common globals shadowed.
//  3. Every `for` loop body gets an iteration guard.
//  4. A dry run against a mock api must not throw.
//  5. At runtime (runtime.js): any throw, or a frame taking > 4ms, disables the mechanic and
//     falls back to the nearest palette effect.

import { callClaude, hasKey } from '../api.js';
import { nearestPalette } from './palette.js';

const BANNED = /\b(window|document|fetch|eval|Function|import|globalThis|XMLHttpRequest|localStorage|constructor|prototype|__proto__|while|do|self|parent|top|opener|location|navigator|setTimeout|setInterval|requestAnimationFrame|Worker|WebSocket|sessionStorage|indexedDB|cookie|alert)\b/;
const SHADOW = "'use strict'; const window=void 0, self=void 0, document=void 0, globalThis=void 0, fetch=void 0, XMLHttpRequest=void 0, localStorage=void 0, sessionStorage=void 0, indexedDB=void 0, navigator=void 0, location=void 0, setTimeout=void 0, setInterval=void 0, WebSocket=void 0, Worker=void 0, importScripts=void 0; let __g = 0;\n";

const SYSTEM_PROMPT = idea => `You write a game mechanic as JavaScript for a sandbox. Write the bodies of two functions: onStart(api) and onUpdate(api, dt, t). Use ONLY the api object: api.pip {x,y,z,vx,vy,vz,scale}, api.pip.impulse(x,y,z), api.pip.setGravityScale(s), api.pip.setScale(s), api.pip.setTint(hex), api.spawnParticle(x,y,z,color,size,vx,vy,vz,life), api.spawnProjectile(x,y,z,vx,vy,vz,color,radius), api.enemies (array with x,y,z and damage()), api.objects (read-only boxes), api.input (isDown(key)), api.say(text), api.shake(amount), api.sound(name), api.state (a plain object you may use for memory). No other globals. Under 40 lines total. Make it surprising and fun and true to this idea: ${idea}. Return ONLY JSON {name, description, onStart, onUpdate}.

Sandbox notes: y is UP. Units: Pip is about 1.6 units tall; gravity is about 35 units/s². impulse adds velocity (units/s). api.pip.grounded (bool), api.facing (-1 or 1) and api.goal ({x,y,z} or null) are also readable. Keys for isDown: 'left','right','up','down','space','e'. Sounds: 'jump','pop','zap','whoosh','fire','slash','boing','sparkle','teleport'. Do not use while/do loops; for loops must use braces. Do not declare variables named api, dt or t. The function bodies are strings of plain statements (no "function" wrapper).`;

/** Returns an error string or null. */
export function validateSource(src) {
  if (typeof src !== 'string') return 'not a string';
  if (src.length > 4000) return 'too long';
  if (src.split('\n').length > 60) return 'too many lines';
  if (/`/.test(src)) return 'template strings not allowed';
  // Check code with string literal contents removed (so api.say('on top!') is fine)…
  const code = src.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, '""');
  const m = code.match(BANNED);
  if (m) return `forbidden token "${m[0]}"`;
  // …but strings may never name the dangerous reflective properties,
  if (/constructor|prototype|__proto__|globalThis|\bFunction\b|\beval\b/.test(src)) return 'forbidden name in string';
  // …and computed property access with string literals (x['constr'+'uctor']) is rejected.
  if (/[\w)\]]\s*\[[^\]]*"/.test(code)) return 'computed string property access';
  if (/\bfor\s*\([^)]*\)\s*[^\s{]/.test(code)) return 'for loop without braces';
  return null;
}

function guardLoops(src) {
  return src.replace(/(\bfor\s*\([^)]*\)\s*\{)/g, "$1 if (++__g > 20000) throw new Error('loop guard');");
}

/** Compile a {name, description, onStart, onUpdate} spec into callable functions. Throws on failure. */
export function compileWildcard(spec) {
  for (const k of ['onStart', 'onUpdate']) {
    const err = validateSource(spec[k] || '');
    if (err) throw new Error(`${k}: ${err}`);
  }
  // eslint-disable-next-line no-new-func
  const start = new Function('api', 'dt', 't', SHADOW + guardLoops(spec.onStart || ''));
  // eslint-disable-next-line no-new-func
  const update = new Function('api', 'dt', 't', SHADOW + guardLoops(spec.onUpdate || ''));
  const compiled = {
    name: String(spec.name || 'Mystery Mechanic').slice(0, 40),
    description: String(spec.description || '').slice(0, 160),
    start, update, source: spec,
  };
  dryRun(compiled);
  return compiled;
}

/** Run the mechanic a few frames against a mock api; throws if it breaks. */
function dryRun(c) {
  const noop = () => {};
  const pip = { x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 0, scale: 1, grounded: true, impulse: noop, setGravityScale: noop, setScale: noop, setTint: noop, teleport: noop };
  const api = Object.freeze({
    pip, enemies: [{ x: 2, y: 2, z: 0, damage: noop }], objects: [{ id: 'a', x: 0, y: 0, z: 0, w: 2, h: 1, d: 2 }],
    input: { isDown: () => false }, spawnParticle: noop, spawnProjectile: () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, alive: true }),
    say: noop, shake: noop, sound: noop, state: {}, facing: 1, goal: { x: 3, y: 2, z: 0 },
  });
  c.start(api, 0, 0);
  for (let i = 0; i < 5; i++) c.update(api, 1 / 60, i / 60);
}

/**
 * Ask Claude to invent a mechanic for `idea`. Resolves to a compiled wildcard,
 * or rejects (callers fall back to nearestPalette(idea) or the demo wildcard).
 */
export async function inventWildcard(idea) {
  if (!hasKey()) throw new Error('no key');
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const spec = await callClaude({
      system: SYSTEM_PROMPT(idea),
      text: attempt === 0
        ? `Invent the mechanic now. Idea: ${idea}`
        : `Your previous attempt was rejected by the sandbox (${lastErr?.message}). Try again, simpler, following the rules exactly. Idea: ${idea}`,
      maxTokens: 6000, effort: 'medium', timeoutMs: 60000, retries: 1,
    });
    try { return compileWildcard(spec); } catch (e) { lastErr = e; console.warn('[wildcard] rejected:', e.message); }
  }
  throw lastErr || new Error('wildcard failed');
}

export { nearestPalette };

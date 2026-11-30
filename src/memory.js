// Object memory across sessions (localStorage). Keyed by object label (lowercased).
// Stores nickname, times met, how the player treated it, and one memorable quote,
// and produces compact summaries for prompts plus offline greetings.

import { store } from './config.js';

const KEY = 'pip_memory_v1';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function load() {
  try { return JSON.parse(store.get(KEY, '{}')) || {}; } catch { return {}; }
}

class ObjectMemory {
  constructor() {
    this.data = load();
    if (!this.data.objects) this.data.objects = {};
    this.session = Math.random().toString(36).slice(2, 10);
    this._met = new Set();
  }

  save() { store.set(KEY, JSON.stringify(this.data)); }

  _key(label) { return String(label || '').trim().toLowerCase(); }

  get(label) { return this.data.objects[this._key(label)] || null; }

  _ensure(label) {
    const k = this._key(label);
    if (!k) return null;
    if (!this.data.objects[k]) {
      this.data.objects[k] = { label: k, nickname: '', timesMet: 0, thrownAt: 0, befriended: 0, defeated: 0, quote: '', lastSeen: null, lastEvent: '' };
    }
    return this.data.objects[k];
  }

  /** Was this object known BEFORE this session? (used for "welcome back" greetings) */
  isReturning(label) {
    const m = this.get(label);
    return !!(m && m.timesMet > 0 && m.lastSession !== this.session);
  }

  /** Count a meeting once per session. Returns the record as it was before this meeting. */
  meet(label, nickname) {
    const k = this._key(label);
    const before = this.get(label) ? { ...this.get(label) } : null;
    const m = this._ensure(label);
    if (!m) return null;
    if (nickname) m.nickname = nickname;
    if (!this._met.has(k)) {
      this._met.add(k);
      m.timesMet++;
      m.prevSeen = m.lastSeen;
      m.lastSeen = new Date().toISOString();
      m.lastSession = this.session;
      this.save();
    }
    return before;
  }

  /** kind: 'thrownAt' | 'befriended' | 'defeated' */
  note(label, kind, eventText) {
    const m = this._ensure(label);
    if (!m) return;
    m[kind] = (m[kind] || 0) + 1;
    if (eventText) m.lastEvent = eventText;
    this.save();
  }

  quote(label, text) {
    const m = this._ensure(label);
    if (!m || !text) return;
    m.quote = String(text).slice(0, 140);
    this.save();
  }

  /** Compact text for prompts: one line per remembered object. */
  summary(labels) {
    const list = (labels ? labels.map(l => this.get(l)).filter(Boolean) : Object.values(this.data.objects))
      .filter(m => m.timesMet > 0).slice(0, 12);
    if (!list.length) return 'none (first meeting)';
    return list.map(m => {
      const when = m.prevSeen ? DAYS[new Date(m.prevSeen).getDay()] : 'before';
      const bits = [`met ${m.timesMet}x, last ${when}`];
      if (m.thrownAt) bits.push(`Pip was thrown at it ${m.thrownAt}x`);
      if (m.befriended) bits.push(`befriended ${m.befriended}x`);
      if (m.defeated) bits.push(`defeated ${m.defeated}x`);
      if (m.quote) bits.push(`once said "${m.quote}"`);
      return `${m.label}${m.nickname ? ` ("${m.nickname}")` : ''}: ${bits.join('; ')}`;
    }).join('\n');
  }

  /** Offline greeting for returning players, or null. */
  greeting(label) {
    const m = this.get(label);
    if (!m || !this.isReturning(label)) return null;
    const day = m.prevSeen ? DAYS[new Date(m.prevSeen).getDay()] : 'last time';
    if (m.thrownAt) return `YOU. The one who threw Pip at me on ${day}.`;
    if (m.defeated) return `Back for a rematch? I remember ${day}. I remember EVERYTHING.`;
    if (m.befriended) return `Pip! My old friend from ${day}!`;
    if (m.quote) return `As I said on ${day}: "${m.quote}"`;
    return `Oh. You again. ${day} was… a day.`;
  }

  forget() { this.data = { objects: {} }; this._met.clear(); this.save(); }
}

export const memory = new ObjectMemory();

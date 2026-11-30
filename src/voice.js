// VOICE CONVERSATIONS: hold T near an object to talk (webkitSpeechRecognition with a live
// transcript bubble; text-input fallback). Objects answer in character via Claude, speak
// with their own voice settings, and choose an action. Offline replies come from persona + quips.

import { callClaude, hasKey } from './api.js';
import { memory } from './memory.js';

const ACTIONS = ['none', 'give_coin', 'become_ally', 'attack', 'open_treasure', 'reveal_secret'];
const PERSUADE = /(please|pretty please|beg|friend|love|promise|share|beautiful|gorgeous|magnificent|hero|kind|best|wise|legend|deserve|honou?r|respect|thank|sorry|compliment|amazing|wonderful|brave)/i;
const RUDE = /(stupid|ugly|dumb|hate|eat you|shut up|idiot|loser|trash)/i;

export class Voice {
  constructor() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.SR = SR || null;
    this.rec = null;
    this.listening = false;
    this.transcript = '';
    this.histories = new Map(); // objId → [{role, content}]
    this.talkCounts = new Map();
  }

  get available() { return !!this.SR; }

  /** Begin listening (hold T). onInterim(text) is called with the live transcript. */
  start(onInterim) {
    if (!this.SR || this.listening) return false;
    try {
      const rec = new this.SR();
      rec.lang = 'en-US';
      rec.interimResults = true;
      rec.continuous = true;
      this.transcript = '';
      rec.onresult = e => {
        let s = '';
        for (let i = 0; i < e.results.length; i++) s += e.results[i][0].transcript;
        this.transcript = s.trim();
        onInterim?.(this.transcript);
      };
      rec.onerror = () => { /* handled on stop */ };
      rec.onend = () => { this.listening = false; this._endResolve?.(this.transcript); };
      rec.start();
      this.rec = rec;
      this.listening = true;
      return true;
    } catch { this.listening = false; return false; }
  }

  /** Release T: resolves with the final transcript ('' if nothing heard). */
  stop() {
    if (!this.rec) return Promise.resolve('');
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(this.transcript), 900);
      this._endResolve = t => { clearTimeout(timer); resolve(t); };
      try { this.rec.stop(); } catch { resolve(this.transcript); }
      this.rec = null;
    });
  }

  /**
   * Ask an object to reply. obj: architect object data; ctx: { isTreasure, isBoss, bossDefeated, questHint, unlocked }
   * Resolves { reply, mood, action, secret }.
   */
  async converse(obj, said, ctx) {
    const n = (this.talkCounts.get(obj.id) || 0) + 1;
    this.talkCounts.set(obj.id, n);
    let res = null;
    if (hasKey()) {
      const hist = this.histories.get(obj.id) || [];
      const system = `You are this object in the game PIP: THE LIVING DESK. Stay fully in character, funny, under 25 words. You may remember past sessions: ${memory.summary([obj.label])}. Decide an action.
You are: ${obj.name} (a real ${obj.label} on the player's desk). Personality: ${obj.personality}. Your catchphrases: ${obj.quips.join(' | ')}. You love ${obj.loves_id || 'nobody'} and hate ${obj.hates_id || 'nobody'}. Your secret: ${obj.secret}.
${ctx.isTreasure ? 'YOU ARE THE GUARDED TREASURE. Choose open_treasure ONLY if the player genuinely, creatively persuades you (flattery alone is not enough the first time; sincerity, wit, or a good deal is). Otherwise tease them.' : 'You are not the treasure; never choose open_treasure.'}
${ctx.isBoss ? (ctx.bossDefeated ? 'You are the defeated boss, sulking.' : 'You are the boss of this desk: arrogant and threatening.') : ''}
Player is talking through Pip, a tiny brave creature. Actions: none|give_coin|become_ally|attack|open_treasure|reveal_secret. Use attack only if insulted. Use reveal_secret only if they ask nicely about secrets or rumours, and include "secret".
Return ONLY JSON {reply, mood (one emoji), action, secret}.`;
      try {
        const r = await callClaude({
          system, history: hist.slice(-6), text: `Pip (the player) says: "${said}"`,
          maxTokens: 1500, effort: 'low', timeoutMs: 20000, retries: 0, channel: `talk-${obj.id}`,
        });
        if (r && r.reply) {
          res = { reply: String(r.reply).slice(0, 200), mood: String(r.mood || obj.mood).slice(0, 8), action: ACTIONS.includes(r.action) ? r.action : 'none', secret: r.secret ? String(r.secret).slice(0, 200) : '' };
          hist.push({ role: 'user', content: `Pip says: "${said}"` }, { role: 'assistant', content: JSON.stringify(r) });
          this.histories.set(obj.id, hist);
        }
      } catch (e) { console.warn('[voice]', e.message); }
    }
    if (!res) res = this.offline(obj, said, ctx, n);
    if (res.action === 'open_treasure' && !ctx.isTreasure) res.action = 'none';
    if (res.reply) memory.quote(obj.label, res.reply);
    return res;
  }

  offline(obj, said, ctx, n) {
    const q = obj.quips;
    if (RUDE.test(said)) return { reply: `How DARE you. ${q[0]}`, mood: '😠', action: 'attack', secret: '' };
    if (ctx.isTreasure) {
      if (ctx.bossDefeated) return { reply: 'The tyrant has fallen. Very well, little hero — I am yours.', mood: '🥹', action: 'open_treasure', secret: '' };
      if (PERSUADE.test(said) && n >= 2) return { reply: 'Such sweet words… fine! Open sesame, tiny charmer.', mood: '🥰', action: 'open_treasure', secret: '' };
      if (PERSUADE.test(said)) return { reply: 'Flattery! Delicious. Say it again, with feeling.', mood: '😏', action: 'none', secret: '' };
      return { reply: q[2] || 'Persuade me, little one.', mood: '🤨', action: 'none', secret: '' };
    }
    if (/secret|rumou?r|gossip|password|tell me/i.test(said)) return { reply: 'Lean closer… you did not hear this from me.', mood: '🤫', action: 'reveal_secret', secret: obj.secret };
    if (/friend|ally|join|together|team|help/i.test(said)) return { reply: 'A friend? For ME? …Fine. I have your back, tiny one.', mood: '🥹', action: 'become_ally', secret: '' };
    if (/coin|money|rich|pay|gold/i.test(said) || n % 3 === 0) return { reply: 'Here. Buy yourself something small. Everything is small to you.', mood: '😌', action: 'give_coin', secret: '' };
    const greet = memory.greeting(obj.label);
    return { reply: n === 1 && greet ? greet : q[n % q.length], mood: obj.mood, action: 'none', secret: '' };
  }
}

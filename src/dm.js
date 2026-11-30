// LIVE DUNGEON MASTER: every 25s (and right after deaths / quest completions) Claude
// reads a compact text state and picks ONE event for the next 20 seconds.
// Offline it improvises from a weighted table. One request in flight at a time.

import { callClaude, hasKey } from './api.js';

const SYSTEM = 'You are the live Dungeon Master. Chaotic, fair, funny. Choose ONE event that makes the next 20 seconds memorable, reacting to what the player is doing. Return ONLY JSON {narration, event: {type, target_id, other_id}} with type object_mutiny|rival_banter|earthquake|coin_rain|lights_out|low_gravity|minion_swarm|object_grows. Narration under 30 words, written like a dramatic sports-documentary narrator.';

export const DM_EVENTS = ['object_mutiny', 'rival_banter', 'earthquake', 'coin_rain', 'lights_out', 'low_gravity', 'minion_swarm', 'object_grows'];

const OFFLINE = {
  object_mutiny: t => `${t} has had ENOUGH. It is coming for Pip personally.`,
  rival_banter: (t, o) => `${t} and ${o} have beef. Old, crusty, desk beef.`,
  earthquake: () => 'The Desk trembles. Somewhere, a human has bumped the table.',
  coin_rain: () => 'It is raining coins! Economists are baffled.',
  lights_out: () => 'Someone turns off the lamp. Pip\'s antenna has never felt more important.',
  low_gravity: () => 'Gravity takes a coffee break. Everything gets floaty.',
  minion_swarm: () => 'Dust minions pour out from under the keyboard. So many. Too many.',
  object_grows: t => `${t} eats a growth spurt. It is now unreasonably large.`,
};

export class DungeonMaster {
  /** getState() → compact object; apply({narration, event}) */
  constructor(getState, apply) {
    this.getState = getState;
    this.apply = apply;
    this.timer = 18;
    this.busy = false;
    this.cooldown = 0;
    this.recent = [];
    this.enabled = true;
  }

  update(dt) {
    if (!this.enabled) return;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.timer -= dt;
    if (this.timer <= 0) { this.timer = 25; this.trigger('timer'); }
  }

  /** reason: 'timer' | 'death' | 'quest' | 'sync' */
  async trigger(reason) {
    if (this.busy || this.cooldown > 0 || !this.enabled) return;
    this.busy = true;
    this.cooldown = 8;
    this.timer = 25;
    const state = this.getState();
    let result = null;
    if (hasKey()) {
      try {
        const res = await callClaude({
          system: SYSTEM,
          text: `Trigger: ${reason}. Recent events: ${this.recent.join(', ') || 'none'}.\nState: ${JSON.stringify(state)}`,
          maxTokens: 1500, effort: 'low', timeoutMs: 20000, retries: 0, channel: 'dm',
        });
        if (res?.event && DM_EVENTS.includes(res.event.type)) result = res;
      } catch (e) { if (e.code !== 'busy') console.warn('[dm]', e.message); }
    }
    if (!result) result = this.offline(state);
    this.recent.push(result.event.type);
    if (this.recent.length > 4) this.recent.shift();
    this.busy = false;
    if (this.enabled) this.apply(result);
  }

  offline(state) {
    const ids = (state.objects || []).map(o => o.id);
    const names = Object.fromEntries((state.objects || []).map(o => [o.id, o.name]));
    let pool = [...DM_EVENTS].filter(e => !this.recent.slice(-2).includes(e));
    if (state.deaths > 2) pool = pool.filter(e => e !== 'minion_swarm' && e !== 'object_mutiny');
    if (state.coins < 5) pool.push('coin_rain');
    const type = pool[Math.floor(Math.random() * pool.length)];
    const pick = () => ids[Math.floor(Math.random() * ids.length)];
    const target = state.near_object_id && Math.random() < 0.6 ? state.near_object_id : pick();
    let other = pick(); if (other === target) other = ids.find(i => i !== target) || other;
    return { narration: OFFLINE[type](names[target] || 'Something', names[other] || 'something else'), event: { type, target_id: target, other_id: other } };
  }
}

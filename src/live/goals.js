// Hands-only goals (Phase 1, no API key needed): golden stars floating where Pip
// can't reach alone. The player must bridge, lift, or throw him there.
// In Phase 2 the director can also pick real objects as goals.

const NAMES = [
  'The Star of Mild Ambition', 'Sparkle McGlimmer', 'A Suspiciously Shiny Thing',
  'Captain Gleam', 'Glitter Destiny', 'The Unreachable One (Probably)',
  'Twinkle, Esq.', 'Star of Questionable Origin', 'The Shiny Rumour', 'Lord Glowington',
];

export class GoalManager {
  constructor() {
    this.current = null;
    this.count = 0;
    this.pending = 0; // delay before the next star appears
    this._lastName = '';
  }

  /** Place a new star away from Pip and the home cloud. */
  spawn(W, H, u, pip, avoid) {
    let best = null;
    for (let i = 0; i < 40; i++) {
      const x = W * (0.12 + Math.random() * 0.76);
      const y = H * (0.2 + Math.random() * 0.42);
      const dPip = Math.hypot(x - pip.x, y - pip.y);
      if (dPip < 5 * u) continue;
      if (avoid && Math.abs(x - avoid.x) < avoid.w / 2 + 2.5 * u && Math.abs(y - avoid.y) < 4 * u) continue;
      best = { x, y }; break;
    }
    if (!best) best = { x: W * 0.7, y: H * 0.35 };
    let name;
    do { name = NAMES[Math.floor(Math.random() * NAMES.length)]; } while (name === this._lastName);
    this._lastName = name;
    this.count++;
    this.current = { ...best, name, r: 0.75 * u, age: 0, kind: 'star' };
    return this.current;
  }

  update(dt) {
    if (this.current) this.current.age += dt;
    if (this.pending > 0) this.pending -= dt;
  }

  /** Returns true if Pip's centre touches the star. */
  check(center, u) {
    const g = this.current;
    if (!g || g.age < 0.3) return false;
    return Math.hypot(center.x - g.x, center.y - g.y) < g.r + 0.75 * u;
  }

  collect(delay = 0.9) {
    const g = this.current;
    this.current = null;
    this.pending = delay;
    return g;
  }
}

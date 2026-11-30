// DOM HUD and overlays: score, hearts, goal, LIVE dot, power-ups, narrator ticker,
// anchored speech bubbles (Pip + objects), summon cards, collection strip, quests,
// coins, inventory, boss bar, cinematic captions, talk box, stats screen.

import { EFFECT_ICONS } from './powerups/palette.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class UI {
  constructor(audio) {
    this.audio = audio;
    this.el = {
      menu: $('menu'), hud: $('hud'), score: $('score'), hearts: $('hearts'), coins: $('coins'),
      goalLabel: $('goal-label'), goalName: $('goal-name'), live: $('live-dot'), powerup: $('powerup-slot'),
      ticker: $('ticker'), tickerText: $('ticker-text'), bubbles: $('bubbles'), summon: $('summon-layer'),
      toast: $('toast'), gameover: $('gameover'), goScore: $('go-score'),
      debug: $('debug-info'), mute: $('mute-btn'), vignette: $('vignette'), flash: $('flash'),
      menuStatus: $('menu-status'), collection: $('collection'), inventory: $('inventory'),
      quests: $('quests'), bossBar: $('boss-bar'), caption: $('caption'), titleCard: $('title-card'),
      loading: $('loading'), skip: $('skip-hint'), talkBox: $('talk-box'), talkInput: $('talk-input'),
      stats: $('stats'), statsBody: $('stats-body'), statsTitle: $('stats-title'), reality: $('reality'),
      hintKeys: $('hint-keys'),
    };
    this._tickerQueue = [];
    this._typing = false;
    this._toastTimer = null;
    this._bubbles = new Map(); // key → { el, t, anchor }
    this.pipAnchor = () => null;
    this._captionTimer = null;
  }

  showMenu(v) { this.el.menu.classList.toggle('hidden', !v); }
  showHUD(v) { this.el.hud.classList.toggle('hidden', !v); }
  menuStatus(text) { this.el.menuStatus.textContent = text; }

  /** 'live' | 'dungeon' — shows the relevant HUD parts. */
  setHudMode(mode) {
    const d = mode === 'dungeon';
    this.el.coins.classList.toggle('hidden', !d);
    this.el.quests.classList.toggle('hidden', !d);
    this.el.inventory.classList.toggle('hidden', !d);
    this.el.collection.classList.toggle('hidden', d);
    this.el.reality.classList.toggle('hidden', !d);
    this.el.goalLabel.classList.toggle('hidden', d);
    document.getElementById('movepad').classList.toggle('hidden', !d);
    document.getElementById('shrink-btn').classList.toggle('hidden', d);
    this.el.hintKeys.textContent = d
      ? 'WASD/arrows move · drag or Q/Z camera · Space jump · Shift dash · E interact · hold T talk · 1-6 power-ups · R respawn · Y sync'
      : 'D debug · M mute · ←→ + Space override · S shrink · P diary';
    if (!d) this.setBoss(null);
  }

  setScore(n) {
    const s = this.el.score;
    s.textContent = n;
    s.classList.remove('bump'); void s.offsetWidth; s.classList.add('bump');
  }

  setHearts(n, max, popIndex = -1) {
    let html = '';
    for (let i = 0; i < max; i++) html += `<span class="heart${i >= n ? ' lost' : ''}${i === popIndex ? ' pop' : ''}">❤️</span>`;
    this.el.hearts.innerHTML = html;
  }

  setCoins(n) { this.el.coins.querySelector('span').textContent = n; }
  setGoal(name) { this.el.goalName.textContent = name || '—'; }

  /** state: 'idle' | 'watching' | 'active' */
  setLive(state, sub) {
    const l = this.el.live;
    l.className = state;
    l.querySelector('.sub').textContent = sub || (state === 'active' ? 'director watching' : state === 'watching' ? 'director ready' : 'director asleep');
  }

  setPowerup(name, secondsLeft) {
    const p = this.el.powerup;
    p.classList.toggle('empty', !name);
    p.querySelector('.pu-name').textContent = name || 'no power-up';
    p.querySelector('.pu-timer').textContent = name && secondsLeft != null ? `${Math.ceil(secondsLeft)}s` : '';
  }

  setMute(m) { this.el.mute.textContent = m ? '🔇' : '🔊'; }

  // ---------- narrator ticker (typewriter) ----------
  narrate(text) {
    if (!text) return;
    this._tickerQueue.push(String(text));
    if (this._tickerQueue.length > 3) this._tickerQueue.shift();
    if (!this._typing) this._nextTicker();
  }

  _nextTicker() {
    const text = this._tickerQueue.shift();
    if (!text) { this._typing = false; this.el.ticker.classList.remove('on'); return; }
    this._typing = true;
    this.el.ticker.classList.add('on');
    let i = 0;
    this.el.tickerText.textContent = '';
    const iv = setInterval(() => {
      i++;
      this.el.tickerText.textContent = text.slice(0, i);
      if (i % 3 === 0) this.audio?.play('tick');
      if (i >= text.length) {
        clearInterval(iv);
        setTimeout(() => this._nextTicker(), this._tickerQueue.length ? 1600 : 4200);
      }
    }, 24);
  }

  // ---------- anchored speech bubbles ----------
  /**
   * Show a bubble keyed by `key` (one per speaker). anchor() returns {x,y} in screen px
   * (the bubble's bottom-centre) or null to hide it this frame.
   */
  speak(key, text, seconds, anchor, { cls = '', who = '' } = {}) {
    let b = this._bubbles.get(key);
    if (!b) {
      const el = document.createElement('div');
      this.el.bubbles.appendChild(el);
      b = { el };
      this._bubbles.set(key, b);
    }
    b.el.className = `bubble ${cls}`;
    b.el.innerHTML = (who ? `<span class="who">${esc(who)}</span>` : '') + esc(text);
    b.el.style.animation = 'none'; void b.el.offsetWidth; b.el.style.animation = '';
    b.t = seconds ?? Math.min(5, 1.8 + String(text).length * 0.055);
    b.anchor = anchor;
    b.el.style.display = '';
    this._place(b);
  }

  bubble(text, seconds) { this.speak('pip', text, seconds, () => this.pipAnchor()); }

  hideBubble(key = 'pip') {
    const b = this._bubbles.get(key);
    if (b) { b.el.remove(); this._bubbles.delete(key); }
  }

  clearBubbles() { for (const k of [...this._bubbles.keys()]) this.hideBubble(k); }

  _place(b) {
    const p = b.anchor?.();
    if (!p || !isFinite(p.x) || !isFinite(p.y)) { b.el.style.display = 'none'; return; }
    b.el.style.display = '';
    const half = Math.min(140, (b.el.offsetWidth || 120) / 2);
    const x = Math.max(half + 8, Math.min(innerWidth - half - 8, p.x));
    const y = Math.max((b.el.offsetHeight || 40) + 8, Math.min(innerHeight - 8, p.y));
    b.el.style.left = `${x}px`;
    b.el.style.top = `${y}px`;
  }

  updateBubbles(dt) {
    for (const [k, b] of this._bubbles) {
      b.t -= dt;
      if (b.t <= 0) { b.el.remove(); this._bubbles.delete(k); continue; }
      this._place(b);
    }
  }

  // ---------- power-up summon cards ----------
  /**
   * Fly a glowing card from screen point `from` to wherever toFn() points.
   * opts.wild → rainbow "NEW MECHANIC INVENTED" card. Returns a Promise resolved on arrival.
   */
  flyCard(pu, from, toFn, opts = {}) {
    const el = document.createElement('div');
    el.className = `pu-card${opts.wild ? ' wild' : ''}`;
    el.style.setProperty('--c', pu.color || '#ffd24a');
    el.innerHTML = (opts.wild ? '<div class="wild-tag">✦ NEW MECHANIC INVENTED ✦</div>' : '') +
      `<div class="ico">${EFFECT_ICONS[pu.effect] || '✨'}</div><div class="nm">${esc(pu.name)}</div>` +
      `<div class="src">from: ${esc(pu.source_label || 'somewhere')}</div>` +
      (opts.wild && pu.compiled?.description ? `<div class="desc">${esc(pu.compiled.description)}</div>` : '');
    this.el.summon.appendChild(el);
    const w = opts.wild ? 220 : 170;
    const start = performance.now(), hold = opts.wild ? 1400 : 700, fly = 650;
    return new Promise(resolve => {
      const step = now => {
        const t = now - start;
        const to = toFn() || from;
        let x, y, s, o = 1;
        if (t < hold) {
          const k = Math.min(1, t / 250);
          x = from.x; y = from.y - 40 * k; s = 0.3 + 0.8 * easeOutBack(k);
        } else {
          const k = Math.min(1, (t - hold) / fly);
          const e = k * k * (3 - 2 * k);
          x = from.x + (to.x - from.x) * e;
          y = from.y - 40 + (to.y - from.y + 40) * e - Math.sin(k * Math.PI) * 120;
          s = 1.1 - 0.9 * e; o = 1 - Math.max(0, k - 0.8) * 5;
        }
        el.style.transform = `translate(${x - w / 2}px, ${y - 60}px) scale(${s}) rotate(${Math.sin(t / 120) * 4}deg)`;
        el.style.opacity = o;
        if (t < hold + fly) requestAnimationFrame(step);
        else { el.remove(); resolve(); }
      };
      requestAnimationFrame(step);
    });
  }

  addCollection(pu) {
    const c = document.createElement('div');
    c.className = `chip${pu.effect === 'wildcard' ? ' wild' : ''}`;
    c.style.setProperty('--c', pu.color || '#ffd24a');
    c.innerHTML = `<span>${EFFECT_ICONS[pu.effect] || '✨'}</span><b>${esc(pu.name)}</b><span class="src">← ${esc(pu.source_label)}</span>`;
    this.el.collection.appendChild(c);
  }

  clearCollection() { this.el.collection.innerHTML = ''; }

  /** Dungeon inventory: items = [{pu, cooldown(0..1), active}] */
  renderInventory(items) {
    this.el.inventory.innerHTML = items.slice(0, 6).map((it, i) => `
      <div class="slot${it.active ? ' active' : ''}" style="--c:${esc(it.pu.color || '#ffd24a')}">
        <span class="k">${i + 1}</span><span>${EFFECT_ICONS[it.pu.effect] || '✨'}</span><span class="n">${esc(it.pu.name)}</span>
        ${it.cooldown > 0 ? `<div class="cd" style="height:${Math.round(it.cooldown * 100)}%"></div>` : ''}
      </div>`).join('') || '<div class="slot" style="width:auto;padding:0 12px;font-size:12px">no power-ups carried</div>';
  }

  // ---------- quests / boss ----------
  setQuests(list) {
    const ul = this.el.quests.querySelector('ul');
    ul.innerHTML = list.map(q => `
      <li class="${q.done ? 'done' : ''}"><span class="qt">${q.done ? '✔ ' : ''}${esc(q.type)}${q.progress ? ` · <span class="prog">${esc(q.progress)}</span>` : ''}</span><span class="qd">${esc(q.description)}</span></li>`).join('');
  }

  setBoss(title, frac) {
    const b = this.el.bossBar;
    if (!title) { b.classList.add('hidden'); return; }
    b.classList.remove('hidden');
    b.querySelector('.boss-title').textContent = title;
    b.querySelector('.boss-fill').style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`;
  }

  // ---------- cinematic ----------
  caption(text, seconds = 5) {
    const c = this.el.caption;
    clearTimeout(this._captionTimer);
    if (!text) { c.classList.add('hidden'); return; }
    c.classList.remove('hidden');
    c.textContent = '';
    let i = 0;
    const iv = setInterval(() => {
      i += 2;
      c.textContent = text.slice(0, i);
      if (i % 4 === 0) this.audio?.play('tick');
      if (i >= text.length) clearInterval(iv);
    }, 30);
    this._captionTimer = setTimeout(() => { clearInterval(iv); c.classList.add('hidden'); }, seconds * 1000);
  }

  titleCard(title, sub, seconds = 4) {
    const t = this.el.titleCard;
    if (!title) { t.classList.add('hidden'); return; }
    t.querySelector('h2').textContent = title;
    t.querySelector('p').textContent = sub || '';
    t.classList.remove('hidden');
    const h = t.querySelector('h2'); h.style.animation = 'none'; void h.offsetWidth; h.style.animation = '';
    clearTimeout(this._titleTimer);
    this._titleTimer = setTimeout(() => t.classList.add('hidden'), seconds * 1000);
  }

  loading(text) {
    this.el.loading.classList.toggle('hidden', !text);
    if (text) this.el.loading.querySelector('span').textContent = text;
  }

  skipHint(v) { this.el.skip.classList.toggle('hidden', !v); }

  flash() {
    const f = this.el.flash;
    f.classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on')));
  }

  // ---------- talk box (text fallback for voice) ----------
  askText(who, placeholder) {
    const box = this.el.talkBox, input = this.el.talkInput;
    box.querySelector('.talk-who').textContent = `Talking to ${who}`;
    input.placeholder = placeholder || 'Say something…';
    input.value = '';
    box.classList.remove('hidden');
    setTimeout(() => input.focus(), 30);
    return new Promise(resolve => {
      const done = v => {
        box.classList.add('hidden');
        input.removeEventListener('keydown', onKey);
        input.blur();
        resolve(v);
      };
      const onKey = e => {
        e.stopPropagation();
        if (e.key === 'Enter') done(input.value.trim() || null);
        else if (e.key === 'Escape') done(null);
      };
      input.addEventListener('keydown', onKey);
    });
  }

  get talking() { return !this.el.talkBox.classList.contains('hidden'); }

  // ---------- misc ----------
  toast(text, seconds = 2.5) {
    const t = this.el.toast;
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), seconds * 1000);
  }

  flashDamage() {
    const v = this.el.vignette;
    v.classList.add('on');
    setTimeout(() => v.classList.remove('on'), 60);
  }

  gameOver(show, score = 0) {
    this.el.gameover.classList.toggle('hidden', !show);
    this.el.goScore.textContent = score;
  }

  debug(text) {
    const d = this.el.debug;
    if (text == null) { d.classList.add('hidden'); return; }
    d.classList.remove('hidden');
    d.textContent = text;
  }

  showStats(title, rows, lists) {
    this.el.statsTitle.textContent = title;
    this.el.statsBody.innerHTML =
      rows.map(([k, v]) => `<div class="row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('') +
      lists.map(([k, items]) => `<div class="row"><span>${esc(k)}</span><b>${items.length}</b></div>` +
        (items.length ? `<ul>${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '')).join('');
    this.el.stats.classList.remove('hidden');
  }

  hideStats() { this.el.stats.classList.add('hidden'); }
}

function easeOutBack(k) { const c = 1.7; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); }

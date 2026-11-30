// PIP'S DIARY: a session event log that becomes a diary page written (and drawn) by Pip.
// Claude writes the entry + a crayon SVG; offline a sweet entry is built from the log.
// The page slides up as a lined notebook, types itself out while Pip reads it aloud,
// and can be saved as a PNG ("KEEP THIS PAGE").

import { callClaude, hasKey } from './api.js';

const SYSTEM = "You are Pip, a tiny brave anxious creature who lives in a webcam. Write today's diary entry, under 80 words, in a sweet childlike voice, mentioning 2 to 3 SPECIFIC real things from the log, including any nap in a hand. End with 'Love, Pip'. Also draw your favourite moment as a simple childlike crayon drawing: return SVG markup, viewBox 0 0 400 300, wobbly hand-drawn style paths, 4 to 6 bright crayon colours, no text. Return ONLY JSON {entry, svg}.";
const HAND_FONT = "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive";

// ---------------------------------------------------------------------------
// SVG sanitizer: only drawing elements survive; no scripts, handlers or external refs.
// ---------------------------------------------------------------------------
const ALLOWED = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'lineargradient', 'radialgradient', 'stop', 'filter', 'feturbulence', 'fedisplacementmap', 'title']);
export function sanitizeSvg(markup) {
  try {
    const doc = new DOMParser().parseFromString(String(markup || ''), 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return null;
    const walk = el => {
      for (const child of [...el.children]) {
        if (!ALLOWED.has(child.nodeName.toLowerCase())) { child.remove(); continue; }
        walk(child);
      }
      for (const attr of [...el.attributes]) {
        const n = attr.name.toLowerCase(), v = attr.value.toLowerCase();
        const external = (n === 'href' || n === 'xlink:href') && !v.startsWith('#');
        const badUrl = /url\(\s*['"]?(?!#)/.test(v) || v.includes('javascript:') || v.includes('data:');
        if (n.startsWith('on') || external || badUrl || n === 'style' && /url|expression|@import/.test(v)) el.removeAttribute(attr.name);
      }
    };
    walk(root);
    root.querySelectorAll('title').forEach(t => t.remove());
    root.setAttribute('viewBox', '0 0 400 300');
    root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    root.removeAttribute('width'); root.removeAttribute('height');
    return new XMLSerializer().serializeToString(root);
  } catch { return null; }
}

// A wobbly offline drawing: Pip asleep in a big hand under a crayon sun.
const FALLBACK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
<path d="M40 250 Q200 285 360 248" stroke="#3aa655" stroke-width="10" fill="none" stroke-linecap="round"/>
<circle cx="335" cy="62" r="34" fill="#ffd23f" stroke="#ff9f1c" stroke-width="6"/>
<path d="M335 12 L338 -2 M380 40 L395 34 M290 30 L278 20 M372 92 L386 104" stroke="#ff9f1c" stroke-width="6" stroke-linecap="round"/>
<path d="M95 210 Q90 150 120 145 Q128 120 150 135 Q160 112 182 132 Q198 118 210 140 Q235 135 240 165 Q300 160 305 200 Q290 245 200 248 Q110 250 95 210 Z" fill="#f7c59f" stroke="#c2703d" stroke-width="5" stroke-linejoin="round"/>
<ellipse cx="195" cy="170" rx="38" ry="30" fill="#ff8c42" stroke="#d1495b" stroke-width="5"/>
<path d="M178 168 q6 5 12 0 M202 168 q6 5 12 0" stroke="#2e1f27" stroke-width="4" fill="none" stroke-linecap="round"/>
<path d="M196 140 q4 -18 10 -22" stroke="#2e1f27" stroke-width="4" fill="none"/><circle cx="208" cy="116" r="7" fill="#ffd23f"/>
<path d="M240 110 l18 0 l-18 18 l18 0 M268 84 l12 0 l-12 12 l12 0" stroke="#4361ee" stroke-width="5" fill="none" stroke-linejoin="round"/>
<path d="M70 90 q10 -14 20 0 q10 -14 20 0 q-10 18 -20 24 q-10 -6 -20 -24 Z" fill="#f15bb5"/>
</svg>`;

// Pip waving in the corner of the page (plain inline SVG, animated with CSS).
const PIP_SVG = `<svg viewBox="0 0 120 140" xmlns="http://www.w3.org/2000/svg">
<ellipse cx="60" cy="132" rx="30" ry="6" fill="rgba(0,0,0,.15)"/>
<ellipse cx="60" cy="100" rx="30" ry="27" fill="#ff9a4d"/><ellipse cx="60" cy="104" rx="18" ry="16" fill="#ffe3c4"/>
<rect x="38" y="76" width="44" height="10" rx="5" fill="#e8414b"/>
<circle cx="60" cy="56" r="34" fill="#ff9a4d"/>
<ellipse cx="47" cy="56" rx="11" ry="13" fill="#fff"/><ellipse cx="73" cy="56" rx="11" ry="13" fill="#fff"/>
<circle cx="49" cy="58" r="6" fill="#1a0f14"/><circle cx="75" cy="58" r="6" fill="#1a0f14"/>
<circle cx="51" cy="55" r="2" fill="#fff"/><circle cx="77" cy="55" r="2" fill="#fff"/>
<path d="M52 74 q8 7 16 0" stroke="#2a1a20" stroke-width="3" fill="none" stroke-linecap="round"/>
<circle cx="36" cy="68" r="5" fill="#ff6f8a" opacity=".6"/><circle cx="84" cy="68" r="5" fill="#ff6f8a" opacity=".6"/>
<path d="M62 22 q2 -10 6 -14" stroke="#2a1a20" stroke-width="3" fill="none"/><circle cx="69" cy="7" r="5" fill="#fff07a"/>
<g class="wave"><path d="M88 92 q14 -10 18 -30" stroke="#ff9a4d" stroke-width="10" fill="none" stroke-linecap="round"/></g>
<path d="M32 96 q-10 8 -10 18" stroke="#ff9a4d" stroke-width="10" fill="none" stroke-linecap="round"/>
</svg>`;

export class Diary {
  constructor(audio) {
    this.audio = audio;
    this.events = [];
    this.open = false;
    this._css();
  }

  reset() { this.events = []; }

  log(type, data = {}) {
    this.events.push({ type, t: Math.round(performance.now() / 1000), ...data });
    if (this.events.length > 300) this.events.shift();
  }

  /** Compact, model-friendly summary of the log. */
  summary() {
    const E = type => this.events.filter(e => e.type === type);
    const s = {
      powerups: E('powerup').map(e => `${e.name} (from the ${e.source})`),
      wildcards_invented: E('wildcard').map(e => `${e.name} (from the ${e.source})`),
      objects_met: [...new Map(E('met').map(e => [e.label, e.name])).entries()].map(([l, n]) => `${l} called "${n}"`),
      times_thrown: E('thrown').length, fast_throws: E('thrown').filter(e => e.fast).length,
      naps_in_a_palm: E('nap').length, rocked_to_sleep: E('rocked').length > 0, snuggles: E('snuggle').length,
      boops: E('boop').length, goals_reached: E('goal').map(e => e.name).slice(-6),
      hands_came_back_after_loneliness: E('reunion').length,
      allies: E('ally').map(e => e.name),
      boss: E('boss').map(e => `${e.name} was ${e.result}`)[0] || 'no boss fight yet',
      treasure: E('treasure').map(e => `found ${e.name} in "${e.title}"`)[0] || 'not found yet',
    };
    return s;
  }

  fallbackEntry(s) {
    const bits = [];
    if (s.naps_in_a_palm) bits.push(`I had the coziest nap in a giant warm hand${s.rocked_to_sleep ? ' and it rocked me like a boat' : ''}.`);
    if (s.powerups.length) bits.push(`I got ${s.powerups[0]}! I felt SO brave.`);
    if (s.objects_met.length) bits.push(`I met ${s.objects_met[0]}. They had googly eyes. So did everyone.`);
    if (s.times_thrown) bits.push(`I got thrown ${s.times_thrown} time${s.times_thrown > 1 ? 's' : ''}. I screamed a little. Okay a lot.`);
    if (s.boops) bits.push(`Someone booped my nose ${s.boops} time${s.boops > 1 ? 's' : ''}. Hee hee.`);
    if (s.treasure !== 'not found yet') bits.push(`And I ${s.treasure}!`);
    if (!bits.length) bits.push('Today a giant hand said hello to me. I said hello back. It was the best day.');
    return `Dear Diary,\nToday was big for someone so small. ${bits.slice(0, 3).join(' ')} Tomorrow I will be brave again.\nLove, Pip`;
  }

  /** Generate (Claude or fallback) and show the page. */
  async show() {
    if (this.open) return;
    this.open = true;
    const s = this.summary();
    const page = this._page();
    page.text.textContent = 'Pip is writing…';
    let entry = null, svg = null;
    if (hasKey()) {
      try {
        const r = await callClaude({ system: SYSTEM, text: `Today's log:\n${JSON.stringify(s)}`, maxTokens: 1500, effort: 'low', timeoutMs: 30000, retries: 1, channel: 'diary' });
        if (r?.entry) entry = String(r.entry).slice(0, 700);
        svg = sanitizeSvg(r?.svg);
      } catch (e) { console.warn('[diary]', e.message); }
    }
    if (!entry) entry = this.fallbackEntry(s);
    if (!/Love,\s*Pip/i.test(entry)) entry += '\nLove, Pip';
    if (!svg) svg = sanitizeSvg(FALLBACK_SVG);
    this.entry = entry; this.svg = svg;
    page.drawing.innerHTML = svg;
    this._typewrite(page.text, entry);
    this.audio.speak(entry.replace(/\n/g, ' '), { force: true });
  }

  _typewrite(el, text) {
    el.textContent = '';
    let i = 0;
    clearInterval(this._tw);
    this._tw = setInterval(() => {
      i++;
      el.textContent = text.slice(0, i);
      if (i % 4 === 0) this.audio.play('tick');
      if (i >= text.length) clearInterval(this._tw);
    }, 38);
  }

  close() {
    const el = document.getElementById('diary');
    if (el) { el.classList.remove('up'); setTimeout(() => el.remove(), 500); }
    clearInterval(this._tw);
    if (window.speechSynthesis) speechSynthesis.cancel();
    this.open = false;
  }

  _page() {
    document.getElementById('diary')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'diary';
    wrap.innerHTML = `
      <div class="diary-page">
        <div class="diary-date">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <div class="diary-drawing"></div>
        <div class="diary-text"></div>
        <div class="diary-pip">${PIP_SVG}</div>
        <div class="diary-btns"><button class="keep">KEEP THIS PAGE</button><button class="close">Close</button></div>
      </div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('up')));
    wrap.querySelector('.keep').onclick = () => this.savePNG();
    wrap.querySelector('.close').onclick = () => this.close();
    return { drawing: wrap.querySelector('.diary-drawing'), text: wrap.querySelector('.diary-text') };
  }

  /** Render the page (lines, drawing, handwriting, Pip) to a PNG and download it. */
  async savePNG() {
    const W = 800, H = 1000;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = '#fffdf3'; x.fillRect(0, 0, W, H);
    x.strokeStyle = '#bcd4f0'; x.lineWidth = 2;
    for (let y = 120; y < H; y += 40) { x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke(); }
    x.strokeStyle = '#f2a1a1'; x.beginPath(); x.moveTo(80, 0); x.lineTo(80, H); x.stroke();
    x.fillStyle = '#7a6a8a'; x.font = `26px ${HAND_FONT}`;
    x.fillText(new Date().toLocaleDateString(), 100, 70);
    const loadSvg = src => new Promise(res => {
      const img = new Image();
      img.onload = () => res(img); img.onerror = () => res(null);
      img.src = URL.createObjectURL(new Blob([src], { type: 'image/svg+xml' }));
    });
    const drawing = await loadSvg(this.svg || FALLBACK_SVG);
    if (drawing) x.drawImage(drawing, 140, 95, 520, 390);
    x.fillStyle = '#2b2350'; x.font = `30px ${HAND_FONT}`;
    let y = 540;
    for (const para of (this.entry || '').split('\n')) {
      let line = '';
      for (const w of para.split(' ')) {
        const test = line ? `${line} ${w}` : w;
        if (x.measureText(test).width > W - 160) { x.fillText(line, 100, y); y += 40; line = w; } else line = test;
      }
      x.fillText(line, 100, y); y += 40;
    }
    const pipImg = await loadSvg(PIP_SVG.replace('<svg ', '<svg width="120" height="140" '));
    if (pipImg) x.drawImage(pipImg, W - 170, H - 190, 140, 163);
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png'); a.download = 'pips-diary.png'; a.click();
  }

  _css() {
    if (document.getElementById('diary-css')) return;
    const st = document.createElement('style');
    st.id = 'diary-css';
    st.textContent = `
#diary { position: fixed; inset: 0; z-index: 30; display: flex; align-items: flex-end; justify-content: center; background: rgba(10,4,14,0); transition: background .5s; pointer-events: auto; }
#diary.up { background: rgba(10,4,14,.45); }
.diary-page { position: relative; width: min(560px, 94vw); height: min(86vh, 760px); margin-bottom: 2vh; border-radius: 10px 10px 4px 4px;
  background: #fffdf3 repeating-linear-gradient(to bottom, transparent 0 31px, #bcd4f0 31px 33px); box-shadow: 0 -10px 40px rgba(0,0,0,.45);
  transform: translateY(110%); transition: transform .6s cubic-bezier(.2,1.1,.4,1); overflow: hidden; color: #2b2350; padding: 18px 22px 70px 64px; }
.diary-page::before { content: ''; position: absolute; left: 48px; top: 0; bottom: 0; width: 2px; background: #f2a1a1; }
#diary.up .diary-page { transform: translateY(0); }
.diary-date { font-family: ${HAND_FONT}; font-size: 16px; color: #7a6a8a; height: 32px; }
.diary-drawing { width: 100%; aspect-ratio: 4 / 3; max-height: 42%; display: flex; justify-content: center; }
.diary-drawing svg { height: 100%; width: auto; max-width: 100%; }
.diary-text { font-family: ${HAND_FONT}; font-size: 19px; line-height: 33px; white-space: pre-wrap; margin-top: 6px; max-height: 44%; overflow: auto; padding-right: 90px; }
.diary-pip { position: absolute; right: 8px; bottom: 54px; width: 96px; }
.diary-pip .wave { transform-origin: 88px 92px; animation: pip-wave .6s ease-in-out infinite alternate; }
@keyframes pip-wave { from { transform: rotate(-18deg); } to { transform: rotate(22deg); } }
.diary-btns { position: absolute; left: 0; right: 0; bottom: 12px; display: flex; gap: 10px; justify-content: center; }
.diary-btns button { font: 700 15px var(--font); padding: 10px 18px; border-radius: 12px; border: 0; cursor: pointer; }
.diary-btns .keep { background: linear-gradient(180deg, #ffd24a, #ff9a3c); color: #3a1a08; box-shadow: 0 3px 0 #b4582a; }
.diary-btns .close { background: #e9e3f5; color: #3a2a50; }`;
    document.head.appendChild(st);
  }
}

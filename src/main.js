// PIP: THE LIVING DESK — entry point and state machine.
// MENU → LIVE → SHRINKING → DUNGEON → UNSHRINKING → WIN
import * as THREE from 'three';
import { unitFor, store, getApiKey, setApiKey } from './config.js';
import { Camera } from './camera.js';
import { HandTracker } from './hands.js';
import { Overlay2D } from './live/overlays.js';
import { Particles } from './live/fx2d.js';
import { FakeDesk } from './live/fakedesk.js';
import { LiveAct } from './live/live-act.js';
import { DungeonAct } from './dungeon/dungeon.js';
import { runArchitect, synthesizeWorld, normalizeWorld, remixWorld } from './dungeon/architect.js';
import { PipModel } from './pip/pip-model.js';
import { PowerupRuntime } from './powerups/runtime.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
import { Voice } from './voice.js';
import { hasKey, onApiActivity } from './api.js';
import { DEMO_WORLD } from './demo-data.js';
import { Diary } from './diary.js';
import { DEMO_POWERUPS, DEMO_WILDCARD } from './demo-data.js';
import { compileWildcard } from './powerups/wildcard.js';
import { ObjectSpotter } from './live/vision.js';

export const MODES = Object.freeze({ MENU: 'MENU', LIVE: 'LIVE', SHRINKING: 'SHRINKING', DUNGEON: 'DUNGEON', UNSHRINKING: 'UNSHRINKING', WIN: 'WIN' });
const $ = id => document.getElementById(id);

const video = $('video'), fakeCanvas = $('fake-video');
const audio = new AudioEngine();
const renderer = new THREE.WebGLRenderer({ canvas: $('three'), alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setClearColor(0, 0);
const scene = new THREE.Scene();
const cam3 = new THREE.OrthographicCamera(0, 1, 0, -1, -2000, 2000);
scene.add(new THREE.HemisphereLight(0xfff4e0, 0x6a4a5a, 1.6));
const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-0.4, 0.8, 1); scene.add(key);
const rim = new THREE.DirectionalLight(0x9fd8ff, 1.0); rim.position.set(0.8, 0.3, -0.6); scene.add(rim);

const camera = new Camera(video, fakeCanvas);
const g = {
  mode: MODES.MENU, W: innerWidth, H: innerHeight, u: unitFor(innerHeight), t: 0, fps: 60,
  renderer, scene, audio, camera, ui: new UI(audio), hands: null, overlay: new Overlay2D($('overlay')), fx: new Particles(),
  pip: new PipModel(), runtime: new PowerupRuntime(), voice: new Voice(), fakeDesk: new FakeDesk(fakeCanvas),
  keys: { left: false, right: false, jumpPressed: false }, keysDown: new Set(), pressed: new Set(), released: new Set(),
  mouse: { dx: 0, dy: 0, wheel: 0, down: false }, collection: [], stats: null, demo: false, cameraMode: false, debug: false,
};
g.hands = new HandTracker(camera);
g.diary = new Diary(audio);
g.spotter = new ObjectSpotter();
scene.add(g.pip.root);
const live = new LiveAct(g);
const dungeon = new DungeonAct(g);
let worldData = null, frozen = null;

function resetStats() { g.stats = { start: performance.now(), coins: 0, deaths: 0, invented: [], allies: [], score: 0 }; }
resetStats();

g.shake = a => { const s = $('stage'); s.animate([{ transform: `translate(${a * 8}px,${-a * 6}px)` }, { transform: `translate(${-a * 6}px,${a * 8}px)` }, { transform: 'none' }], { duration: 250 }); };

function resize() {
  g.W = innerWidth; g.H = innerHeight; g.u = unitFor(g.H);
  renderer.setSize(g.W, g.H, false);
  Object.assign(cam3, { left: 0, right: g.W, top: 0, bottom: -g.H }); cam3.updateProjectionMatrix();
  g.overlay.resize(g.W, g.H); camera.updateLayout(g.W, g.H);
  if (g.mode === MODES.LIVE || g.mode === MODES.WIN) live.layout();
  dungeon.world?.resize(g.W, g.H);
}
addEventListener('resize', resize); resize();

// ---------- API activity → LIVE dot ----------
onApiActivity((n, ch, ev) => {
  if (g.mode !== MODES.LIVE || ch !== 'director') return;
  g.ui.setLive(ev === 'start' ? 'active' : 'watching', ev === 'start' ? 'director watching' : 'director ready');
});

// ---------- Menu ----------
const camSelect = $('cam-select'), apiInput = $('api-key');
apiInput.value = getApiKey();
async function populateCameras() {
  const devs = await camera.listDevices(), cur = camSelect.value || store.get('pip_camera', '');
  camSelect.innerHTML = '<option value="">Default camera</option>' + devs.map((d, i) => `<option value="${d.deviceId}">${(d.label || `Camera ${i + 1}`).replace(/</g, '')}</option>`).join('');
  if ([...camSelect.options].some(o => o.value === cur)) camSelect.value = cur;
}
populateCameras();
g.hands.init().then(() => g.ui.menuStatus(g.hands.status === 'ready' ? 'Hand magic ready. Pip is waiting.' : 'Hand tracking unavailable — demo and mouse modes still work.'));
$('start-btn').onclick = () => start('camera');
$('demo-btn').onclick = () => start('demo');

// Jump straight into the 3D table (demo desk, with 3 starter power-ups in the inventory).
$('table-btn').onclick = async () => {
  await start('demo');
  const chai = { ...DEMO_POWERUPS.chai };
  try { chai.compiled = compileWildcard(DEMO_WILDCARD); } catch { chai.effect = 'balloon'; }
  g.collection = [DEMO_POWERUPS.stapler, chai, DEMO_POWERUPS.wallet].map(p => ({ ...p }));
  g.onShrink();
};
// During the live act: shrink whatever desk is in view (real camera or demo) into 3D right now.
$('shrink-btn').onclick = () => { if (g.mode === MODES.LIVE) g.onShrink(); };

// On-screen move pad for the 3D table (mouse/touch): holds the same keys as the keyboard.
for (const b of document.querySelectorAll('#movepad .mp')) {
  const code = b.dataset.key;
  const down = e => { e.preventDefault(); e.stopPropagation(); g.keysDown.add(code); g.pressed.add(code); b.classList.add('on'); };
  const up = () => { if (g.keysDown.has(code)) g.released.add(code); g.keysDown.delete(code); b.classList.remove('on'); };
  b.addEventListener('pointerdown', down);
  b.addEventListener('pointerup', up);
  b.addEventListener('pointerleave', up);
  b.addEventListener('pointercancel', up);
}
$('mouse-btn').onclick = () => start('mouse');
$('mute-btn').onclick = () => { audio.setMuted(!audio.muted); g.ui.setMute(audio.muted); };
g.ui.setMute(audio.muted);

let starting = false;
async function start(kind) {
  if (starting) return; starting = true;
  audio.unlock(); setApiKey(apiInput.value);
  document.querySelectorAll('.btns button').forEach(b => { b.disabled = true; });
  if (kind === 'camera') {
    try {
      g.ui.menuStatus('Asking for the camera…');
      await camera.start(camSelect.value);
      await g.hands.init();
      if (g.hands.status !== 'ready') throw new Error('hand tracking failed');
      if (!hasKey()) { g.ui.menuStatus('Loading on-device object vision…'); await Promise.race([g.spotter.init(), new Promise(r => setTimeout(r, 15000))]); }
      populateCameras();
    } catch (e) {
      console.warn('[camera]', e.message);
      g.ui.toast('Camera or hand tracking unavailable — loading the Demo Desk instead.', 4);
      kind = 'demo';
    }
  }
  g.demo = kind === 'demo'; g.cameraMode = kind === 'camera';
  if (g.demo) { camera.useFake(); g.fakeDesk.reset(); g.fakeDesk.draw(0); }
  if (kind === 'mouse') camera.stop();
  camera.updateLayout(g.W, g.H);
  video.classList.toggle('on', kind === 'camera');
  fakeCanvas.classList.toggle('on', g.demo);
  $('fallback-bg').classList.toggle('hidden', kind === 'camera');
  g.hands.useMouse(kind !== 'camera');
  document.querySelectorAll('.btns button').forEach(b => { b.disabled = false; });
  starting = false;
  g.collection = []; resetStats(); g.diary.reset();
  enterLive();
}

function enterLive(ending = false) {
  g.mode = ending ? MODES.WIN : MODES.LIVE;
  g.ui.showMenu(false); g.ui.showHUD(true); g.ui.clearBubbles();
  $('overlay').style.display = ''; video.style.visibility = ''; fakeCanvas.style.visibility = '';
  live.enter({ ending });
  resize();
}

// ---------- Shrink ----------
g.onShrink = () => {
  if (g.mode !== MODES.LIVE) return;
  g.stats.score = live.score;
  frozen = camera.captureCanvas(1280) || g.fakeDesk.canvas;
  if (camera.source === 'none') { g.fakeDesk.draw(0); frozen = g.fakeDesk.canvas; }
  const known = live.director?.snapshot() || [];
  live.exit();
  g.mode = MODES.SHRINKING;
  g.ui.flash();
  g.overlay.begin(); $('overlay').style.display = 'none';
  video.style.visibility = 'hidden'; fakeCanvas.style.visibility = 'hidden';
  const p = buildWorld(known);
  dungeon.begin(frozen, p);
};

function buildWorld(known, remix = false) {
  // No key: build the dungeon from the real objects the on-device detector found (demo world if none).
  const fallback = () => (g.demo ? normalizeWorld(JSON.parse(JSON.stringify(DEMO_WORLD))) : synthesizeWorld(known));
  let p;
  if (remix && worldData) p = hasKey() && !g.demo ? runArchitect({ frame: null, currentWorld: worldData, instruction: 'REMIX: same table and same object positions, but wildly different personalities, names, behaviors, quests, boss attacks and title.' }).catch(() => remixWorld(worldData)) : Promise.resolve(remixWorld(worldData));
  else if (g.demo || !hasKey() || camera.source !== 'camera') p = Promise.resolve(fallback());
  else {
    const frame = { base64: frozen.toDataURL('image/jpeg', 0.75).split(',')[1] };
    p = runArchitect({ frame, known }).catch(e => { console.warn('[architect]', e.message); g.ui.toast('The architect fumbled — improvising the dungeon.', 3); return fallback(); });
  }
  return p.then(w => { worldData = w; return w; });
}

g.onUnshrunk = () => {
  dungeon.exit();
  g.mode = MODES.WIN;
  enterLive(true);
  g.ui.narrate('Pip pops back into reality, clutching the treasure like a tiny champion.');
  setTimeout(showStats, 3500);
  setTimeout(() => g.diary.show(), 6500); // session end → Pip's diary
};

g.capturePostcard = data => {
  try {
    const shot = renderer.domElement.toDataURL('image/png');
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const gr = x.createLinearGradient(0, c.height * 0.65, 0, c.height); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.8)');
      x.fillStyle = gr; x.fillRect(0, 0, c.width, c.height);
      x.textAlign = 'center'; x.fillStyle = '#ffd24a'; x.font = `700 ${Math.round(c.width / 22)}px Fredoka, sans-serif`;
      x.fillText(data.title, c.width / 2, c.height * 0.86);
      x.fillStyle = '#fff'; x.font = `500 ${Math.round(c.width / 55)}px Fredoka, sans-serif`;
      x.fillText(`PIP: THE LIVING DESK · ${new Date().toLocaleDateString()} · ${data.win_line}`.slice(0, 140), c.width / 2, c.height * 0.93);
      g.postcard = c.toDataURL('image/png');
    };
    img.src = shot;
  } catch (e) { console.warn('[postcard]', e.message); }
};

function showStats() {
  const s = g.stats, secs = Math.round((performance.now() - s.start) / 1000);
  g.ui.showStats(worldData?.title || 'VICTORY', [['Time', `${Math.floor(secs / 60)}m ${secs % 60}s`], ['Coins', s.coins], ['Deaths', s.deaths]],
    [['Power-ups invented', s.invented], ['Allies made', s.allies]]);
}
$('again-btn').onclick = () => { g.ui.hideStats(); live.exit(); g.collection = []; resetStats(); enterLive(); };
$('remix-btn').onclick = () => {
  g.ui.hideStats(); live.exit(); resetStats();
  g.mode = MODES.SHRINKING; $('overlay').style.display = 'none'; video.style.visibility = 'hidden'; fakeCanvas.style.visibility = 'hidden';
  dungeon.begin(frozen, buildWorld([], true));
};
$('postcard-btn').onclick = () => {
  if (!g.postcard) { g.ui.toast('Postcard still developing…', 2); return; }
  const a = document.createElement('a'); a.href = g.postcard; a.download = 'pip-postcard.png'; a.click();
};

// ---------- Input ----------
const held = new Set();
addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (!e.repeat) g.pressed.add(e.code);
  g.keysDown.add(e.code); held.add(e.code);
  if (g.mode === MODES.MENU && held.has('KeyD') && held.has('KeyM')) { start('demo'); return; }
  const liveish = g.mode === MODES.LIVE || g.mode === MODES.WIN;
  if (e.code === 'ArrowLeft') g.keys.left = true;
  if (e.code === 'ArrowRight') g.keys.right = true;
  if ((e.code === 'Space' || e.code === 'ArrowUp') && !e.repeat) g.keys.jumpPressed = true;
  if (liveish && e.code === 'KeyD') { g.debug = !g.debug; if (!g.debug) g.ui.debug(null); }
  if (e.code === 'KeyP' && g.mode !== MODES.MENU) { if (g.diary.open) g.diary.close(); else g.diary.show(); }
  if (e.code === 'Escape' && g.diary.open) g.diary.close();
  if (e.code === 'KeyM' && g.mode !== MODES.MENU) { audio.setMuted(!audio.muted); g.ui.setMute(audio.muted); }
  if (g.mode === MODES.LIVE && e.code === 'KeyS') live.openPortal();
  if ((g.mode === MODES.SHRINKING || g.mode === MODES.DUNGEON) && (e.code === 'Space' || e.code === 'Enter')) dungeon.skip();
  if (g.mode !== MODES.MENU && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => {
  g.keysDown.delete(e.code); held.delete(e.code); g.released.add(e.code);
  if (e.code === 'ArrowLeft') g.keys.left = false;
  if (e.code === 'ArrowRight') g.keys.right = false;
});
addEventListener('blur', () => { g.keysDown.clear(); held.clear(); g.keys.left = g.keys.right = false; });
addEventListener('pointerdown', e => { if (e.target?.closest?.('button,input,select,#stats,#menu,#diary,#movepad')) return; g.mouse.down = true; if (g.mode === MODES.SHRINKING) dungeon.skip(); });
addEventListener('pointerup', () => { g.mouse.down = false; });
addEventListener('pointermove', e => { if (g.mouse.down && dungeon.phase === 'play') { g.mouse.dx += e.movementX || 0; g.mouse.dy += e.movementY || 0; } });
addEventListener('contextmenu', e => { if (g.mode === MODES.DUNGEON) e.preventDefault(); });
addEventListener('wheel', e => { g.mouse.wheel += e.deltaY; }, { passive: true });

// ---------- Main loop (never awaits) ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
  g.t += dt; g.fps += (1 / dt - g.fps) * 0.05;
  try {
    if (g.demo && (g.mode === MODES.LIVE || g.mode === MODES.WIN)) g.fakeDesk.update(dt, g.t);
    if (g.mode === MODES.LIVE || g.mode === MODES.WIN) { live.update(dt, now); renderer.render(scene, cam3); }
    else if (g.mode === MODES.SHRINKING || g.mode === MODES.DUNGEON) {
      dungeon.update(dt);
      if (dungeon.phase === 'play') g.mode = MODES.DUNGEON;
      if (dungeon.world && dungeon.phase !== 'done') dungeon.render();
    } else { menuScene(dt); renderer.render(scene, cam3); }
    g.ui.updateBubbles(dt);
  } catch (err) { console.error('[frame]', err); }
  g.pressed.clear(); g.released.clear();
}
let greeted = false;
function menuScene(dt) {
  const u = g.u * 1.3, x = g.W > 900 ? g.W - 2.2 * u : g.W / 2, y = g.H - 0.6 * u;
  g.pip.root.scale.setScalar(u); g.pip.root.rotation.set(0, 0, 0); g.pip.root.position.set(x, -y, 0); g.pip.root.visible = true;
  g.pip.update(dt, { emotion: 'excited', speed: 0, facing: -0.4, grounded: true, vy: 0, look: { x: -0.6, y: 0.4 } });
  g.overlay.begin();
  g.ui.pipAnchor = () => ({ x, y: y - 2.2 * u });
  if (!greeted && g.t > 1.2) { greeted = true; g.ui.bubble('Psst! Let me into your webcam!', 4); }
}
requestAnimationFrame(frame);

window.PIP = { g, live, dungeon, start, skipToDungeon: () => { g.collection.length < 3; live.openPortal(); g.onShrink(); } };

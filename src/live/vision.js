// ON-DEVICE OBJECT VISION (no API key): MediaPipe ObjectDetector (EfficientDet-Lite0, COCO)
// finds real objects in the camera frame. A persona table turns each label into a living
// character with a funny name, a role, a quip and a power-up, so the live director and the
// 3D dungeon work with a real camera and no Claude key.

import { CONFIG } from '../config.js';

const MODEL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

// label → { name, role, quip, mood, personality, pu: [effect, power-up name, shout] }
const P = (name, role, quip, mood, personality, pu) => ({ name, role, quip, mood, personality, pu });
export const PERSONAS = {
  cup: P('Sir Mugsworth the Steamy', 'platform', 'I have held tea, coffee and grudges.', '😤', 'a grumpy overcaffeinated knight', ['jetpack', 'Steam Jet of Mugsworth', 'FULL STEAM AHEAD!']),
  'wine glass': P('Countess Glassandra', 'ice', 'Careful, darling. I am very breakable.', '🧐', 'a fragile, dramatic aristocrat', ['shield', 'Crystal Ward', 'SHATTERPROOF!']),
  bottle: P('Bottleneck Bob', 'bouncy', 'I am mostly air and ambition.', '😎', 'a laid-back surfer dude', ['balloon', 'Bubble Lift', 'FLOAT LIKE A FIZZ!']),
  'cell phone': P('Lord Scrollington, the Glass Slab', 'ice', 'Mind the screen. It is mostly fingerprints.', '😎', 'a vain notification-addicted aristocrat', ['teleport', 'Airdrop Blink', 'ACCEPT FILE: PIP!']),
  book: P('The Tome of Unread Chapters', 'platform', 'I have a plot twist you will never reach.', '🤓', 'a pompous librarian who loves footnotes', ['freeze', 'Footnote Freeze', 'SILENCE IN THE LIBRARY!']),
  laptop: P('The Great Glowing Clamshell', 'platform', 'I have 47 tabs open and so do my feelings.', '😵', 'an exhausted overworked genius', ['magnet', 'Wi-Fi Gravity Well', 'CONNECTING…!']),
  mouse: P('Clicky the Desk Rodent', 'bouncy', 'Left click? Right click? I contain multitudes.', '🐭', 'a jittery speed-obsessed racer', ['rocket_boots', 'Double-Click Boots', 'DOUBLE CLICK!']),
  keyboard: P('Qwerty, Keeper of Keys', 'platform', 'Every key a story. Mostly typos.', '⌨️', 'a chatty know-it-all', ['sword', 'Caps Lock Cutlass', 'ALL CAPS ATTACK!']),
  remote: P('The Remote of Lost Channels', 'bouncy', 'I control everything. Except the volume.', '😏', 'a power-hungry couch tyrant', ['teleport', 'Channel Hop', 'CHANNEL SURF!']),
  scissors: P('Snippy the Paper Menace', 'lava', 'Run with me. I dare you.', '😈', 'a sharp-tongued troublemaker', ['sword', 'Snip-Snap Saber', 'SNIP SNAP!']),
  clock: P('Tick-Tock Timekeeper', 'platform', 'You are late. You are always late.', '⏰', 'a strict, punctual headmaster', ['freeze', 'Pause Button of Time', 'TIME OUT!']),
  vase: P('Lady Vasey of the Flowers', 'ice', 'Admire me from a distance, please.', '🌸', 'a delicate, elegant diva', ['balloon', 'Petal Parachute', 'BLOOM AND ZOOM!']),
  'potted plant': P('Fernando the Desk Fern', 'bouncy', 'Photosynthesis is my cardio.', '🌿', 'a calm, wise plant guru', ['shield', 'Leafy Bulwark', 'GO GREEN!']),
  'teddy bear': P('Captain Cuddles', 'bouncy', 'Hug first. Ask questions never.', '🧸', 'a gentle, huggable protector', ['shield', 'Hug Bubble', 'CUDDLE SHIELD!']),
  banana: P('Señor Banana', 'ice', 'Slippery when peeled. Slippery when not.', '🍌', 'a slippery comedian', ['boomerang', 'Banana-rang', 'PEEL OUT!']),
  apple: P('Sir Crunchalot', 'bouncy', 'An apple a day keeps the gremlins away.', '🍎', 'a healthy, peppy fitness coach', ['fireball', 'Crunch Cannon', 'APPLE-Y EVER AFTER!']),
  orange: P('The Citrus Duke', 'bouncy', 'Zest is best.', '🍊', 'a zesty, bouncy optimist', ['fireball', 'Zest Blaster', 'SQUEEZE THE DAY!']),
  sandwich: P('Lord Sandwich the Layered', 'platform', 'I contain many layers. Like an onion. With onion.', '🥪', 'a layered, mysterious noble', ['giant', 'Club Sandwich Growth', 'DOUBLE DECKER!']),
  donut: P('Sprinkles McGlaze', 'bouncy', 'Hole-y moly, a visitor!', '🍩', 'a sugar-rushed party animal', ['rocket_boots', 'Sugar Rush Boots', 'SUGAR RUSH!']),
  cake: P('Her Frostedness', 'platform', 'Today is somebody\'s birthday. Probably.', '🎂', 'a celebratory, slightly smug queen', ['giant', 'Layer Cake Growth', 'PARTY TIME!']),
  pizza: P('The Pepperoni Pontiff', 'lava', 'Hot. Cheesy. Dangerous.', '🍕', 'a hot-headed foodie', ['fireball', 'Pepperoni Inferno', 'EXTRA CHEESE!']),
  bowl: P('Bowlbert the Hollow', 'bouncy', 'I am empty inside. Literally.', '🥣', 'a philosophical, hollow thinker', ['magnet', 'Cereal Gravity', 'SNAP CRACKLE POP!']),
  spoon: P('Spoonathan', 'platform', 'There is no spoon. Just kidding, it is me.', '🥄', 'a dreamy, punny philosopher', ['boomerang', 'Spoon Boomerang', 'SPOON-TASTIC!']),
  fork: P('Forkenstein', 'lava', 'Pointy end first. Always.', '🍴', 'a mad scientist of cutlery', ['sword', 'Trident of Dinner', 'FORK YEAH!']),
  knife: P('Sir Butterblade', 'lava', 'I mostly spread butter. Mostly.', '🔪', 'an edgy but secretly soft knight', ['sword', 'Butter Blade', 'SPREAD THE LOVE!']),
  toothbrush: P('Bristlebeard', 'bouncy', 'Twice a day, or I come for you.', '🪥', 'a hygiene-obsessed pirate', ['freeze', 'Minty Freeze', 'MINTY FRESH!']),
  handbag: P('Bagatha the Bottomless', 'platform', 'I contain everything. Except what you need.', '👜', 'a mysterious hoarder', ['magnet', 'Purse Pull', 'WHERE ARE MY KEYS?!']),
  backpack: P('Backpack Brutus', 'platform', 'I carry the weight of homework.', '🎒', 'a tired but loyal adventurer', ['jetpack', 'Strap-On Jetpack', 'LIFT OFF!']),
  umbrella: P('Brolly the Brave', 'platform', 'Rain? Not on my watch.', '☂️', 'a gallant, protective gentleman', ['balloon', 'Umbrella Glide', 'MARY POPPINS MODE!']),
  'sports ball': P('Bouncy McBallface', 'bouncy', 'Boing boing BOING!', '⚽', 'a hyper sports fan', ['rocket_boots', 'Kickoff Boots', 'GOOOOAL!']),
  tv: P('The Glowing Rectangle', 'platform', 'Stay tuned. Forever.', '📺', 'a dramatic soap-opera narrator', ['freeze', 'Pause Screen', 'WE\'LL BE RIGHT BACK!']),
  'hair drier': P('Blowy the Hairstorm', 'bouncy', 'I am basically a tiny hurricane.', '🌪️', 'a windy show-off', ['jetpack', 'Hairdryer Thrusters', 'BLOW-OUT!']),
};
const GENERIC = P('', 'platform', 'Hello, tiny one. I am a very real object.', '🙂', 'a curious desk dweller', ['balloon', 'Mystery Float', 'WHATEVER THIS IS, WHEEE!']);
const COLORS = { sword: '#c7d4e8', jetpack: '#ff9a3c', shield: '#8bd17c', boomerang: '#f2f2f2', magnet: '#ff5a6a', giant: '#c58bff', tiny: '#7af7ff', freeze: '#9fe4ff', fireball: '#ff7a1a', teleport: '#c9a4ff', balloon: '#ff7ac8', rocket_boots: '#ff8a5a' };

/** Persona for a detected label (title-cased generic fallback). */
export function personaFor(label) {
  const p = PERSONAS[label] || { ...GENERIC, name: `${label.replace(/\b\w/g, c => c.toUpperCase())} the Mysterious` };
  return p;
}

export function powerupFor(label) {
  const p = personaFor(label);
  const [effect, name, shout] = p.pu;
  return { source_label: label, name, effect, color: COLORS[effect] || '#ffd24a', duration_s: 14, shout };
}

export class ObjectSpotter {
  constructor() { this.detector = null; this.status = 'idle'; this._loading = null; this.lastMs = 0; }

  init() {
    if (this._loading) return this._loading;
    this.status = 'loading';
    this._loading = (async () => {
      try {
        const vision = await import(`${CONFIG.MEDIAPIPE_ROOT}/vision_bundle.mjs`);
        const fileset = await vision.FilesetResolver.forVisionTasks(`${CONFIG.MEDIAPIPE_ROOT}/wasm`);
        const opts = delegate => ({
          baseOptions: { modelAssetPath: MODEL, delegate },
          runningMode: 'VIDEO', scoreThreshold: 0.32, maxResults: 8,
          categoryDenylist: ['person', 'dining table', 'chair', 'bed', 'couch', 'toilet', 'car', 'bus', 'train', 'airplane'],
        });
        try { this.detector = await vision.ObjectDetector.createFromOptions(fileset, opts('GPU')); }
        catch { this.detector = await vision.ObjectDetector.createFromOptions(fileset, opts('CPU')); }
        // Warm up once (first GPU run compiles shaders and can take seconds) so play never stalls.
        const warm = document.createElement('canvas'); warm.width = 320; warm.height = 180;
        warm.getContext('2d').fillRect(0, 0, 10, 10);
        try { this._ts = performance.now(); this.detector.detectForVideo(warm, this._ts); } catch { /* ignore */ }
        this.status = 'ready';
      } catch (e) {
        console.warn('[vision] ObjectDetector unavailable:', e?.message || e);
        this.status = 'failed';
      }
    })();
    return this._loading;
  }

  /**
   * Detect objects in a video/canvas. Returns [{label, score, box:[x1,y1,x2,y2] 0-1000 unmirrored}].
   */
  detect(source, width, height) {
    if (!this.detector || !width || !height) return [];
    const t0 = performance.now();
    let res;
    try {
      this._ts = Math.max((this._ts || 0) + 1, performance.now());
      res = this.detector.detectForVideo(source, this._ts);
    } catch (e) { return []; }
    this.lastMs = performance.now() - t0;
    return (res?.detections || []).map(d => {
      const b = d.boundingBox, c = d.categories?.[0] || {};
      return {
        label: String(c.categoryName || 'thing').toLowerCase(), score: c.score || 0,
        box: [b.originX / width * 1000, b.originY / height * 1000, (b.originX + b.width) / width * 1000, (b.originY + b.height) / height * 1000]
          .map(v => Math.max(0, Math.min(1000, v))),
      };
    }).filter(d => d.box[2] - d.box[0] > 20 && d.box[3] - d.box[1] > 15);
  }
}

/** IoU of two 0-1000 boxes. */
export function iou(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]), x2 = Math.min(a[2], b[2]), y2 = Math.min(a[3], b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return u > 0 ? inter / u : 0;
}

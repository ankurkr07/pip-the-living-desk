// DEMO / FALLBACK content: a procedural fake desk with hardcoded living objects,
// scripted power-ups (incl. one prewritten wildcard), and the full 3D dungeon
// "THE LEGEND OF THE LAST SAMOSA". Used whenever the camera or Claude is unavailable.

export const DEMO_FRAME = { w: 1280, h: 720 };

// AR objects. box = [x1,y1,x2,y2] in 0-1000 UNMIRRORED image coords (like the director returns).
export const DEMO_OBJECTS = [
  { id: 'phone', label: 'phone', name: 'Lord Scrollington, the Glass Slab', role: 'ice', mood: '😎', quip: 'Mind the screen. It is 90% fingerprints.', box: [90, 690, 300, 745], draw: 'phone' },
  { id: 'samosa', label: 'samosa', name: 'The Last Samosa', role: 'lava', mood: '🔥', quip: 'I am spicy. Do NOT stand on me.', box: [335, 600, 470, 720], draw: 'samosa' },
  { id: 'chai', label: 'chai cup', name: 'Chai Cup, Steeped Tyrant', role: 'platform', mood: '😤', quip: 'I have been brewing a grudge since 9am.', box: [520, 455, 640, 720], draw: 'chai' },
  { id: 'cable', label: 'charger cable', name: 'Coily the Charger Cable', role: 'bouncy', mood: '🤪', quip: 'Boing! I am 4% charged and 100% springy!', box: [660, 655, 860, 715], draw: 'cable' },
  { id: 'stapler', label: 'stapler', name: 'Sir Staples, Jaw of Paperwork', role: 'platform', mood: '🧐', quip: 'Stand still. I fasten things. Permanently.', box: [690, 545, 850, 640], draw: 'stapler' },
  { id: 'sticky', label: 'sticky note', name: 'Sticky Nora', role: 'platform', mood: '🥰', quip: 'Remember: buy milk. And love yourself.', box: [870, 640, 990, 705], draw: 'sticky' },
  { id: 'coins', label: 'two coins', name: 'The Twin Rupees', role: 'platform', mood: '🤑', quip: 'We are worth exactly two of us.', box: [235, 575, 315, 610], draw: 'coins' },
  { id: 'wallet', label: 'wallet', name: 'Wally the Fat Wallet', role: 'bouncy', mood: '😌', quip: 'Mostly receipts. Very cushiony though.', box: [880, 500, 990, 600], draw: 'wallet' },
];

// Demo goals in order; reaching one grants that object's power-up.
export const DEMO_GOAL_ORDER = ['stapler', 'chai', 'wallet', 'cable', 'phone', 'coins', 'sticky'];

export const DEMO_POWERUPS = {
  stapler: { source_label: 'stapler', name: 'The Staple Saber', effect: 'sword', color: '#c7d4e8', duration_s: 14, shout: 'FASTEN YOUR DOOM!' },
  chai: {
    source_label: 'chai cup', name: 'Chai Steam Hover', effect: 'wildcard', color: '#d9a066', duration_s: 16, shout: 'STEAMY TIME!',
    wildcard_idea: 'Pip hovers on puffs of chai steam and the hot steam scalds enemies below him.',
  },
  wallet: { source_label: 'wallet', name: 'Fortress of Receipts', effect: 'shield', color: '#8bd17c', duration_s: 14, shout: 'NO REFUNDS!' },
  cable: { source_label: 'charger cable', name: 'Lasso of Low Battery', effect: 'boomerang', color: '#f5f5f5', duration_s: 14, shout: 'YEE-HAW AT 4%!' },
  phone: { source_label: 'phone', name: 'Airdrop Blink', effect: 'teleport', color: '#7ad7ff', duration_s: 12, shout: 'ACCEPT FILE: PIP!' },
  coins: { source_label: 'two coins', name: 'Coin Gravity Well', effect: 'magnet', color: '#ffd24a', duration_s: 14, shout: 'MONEY CALLS ME!' },
  sticky: { source_label: 'sticky note', name: 'Post-It Paraglider', effect: 'balloon', color: '#ffe95a', duration_s: 12, shout: 'NOTE TO SELF: FLY!' },
  samosa: { source_label: 'samosa', name: 'Spicy Samosa Inferno', effect: 'fireball', color: '#ff7a1a', duration_s: 14, shout: 'TASTE THE TRIANGLE!' },
};

// Camera mode without an API key: every second star grants one of these.
export const STAR_POWERUPS = [
  { source_label: 'a fallen star', name: 'Starlight Saber', effect: 'sword', color: '#ffe066', duration_s: 14, shout: 'SHINY AND STABBY!' },
  { source_label: 'a fallen star', name: 'Comet Boots', effect: 'rocket_boots', color: '#ff8a5a', duration_s: 14, shout: 'BOOTS GO BRRR!' },
  { source_label: 'a fallen star', name: 'Chai Steam Hover', effect: 'wildcard', color: '#d9a066', duration_s: 16, shout: 'STEAMY TIME!', wildcard_idea: DEMO_POWERUPS.chai.wildcard_idea },
  { source_label: 'a fallen star', name: 'Nebula Bubble', effect: 'shield', color: '#9fd8ff', duration_s: 14, shout: 'BUBBLE MODE!' },
  { source_label: 'a fallen star', name: 'Supernova Snack', effect: 'fireball', color: '#ff7a1a', duration_s: 14, shout: 'PEW PEW PEW!' },
  { source_label: 'a fallen star', name: 'Moon Balloon', effect: 'balloon', color: '#c58bff', duration_s: 12, shout: 'UP UP AND AWAY!' },
];

// The prewritten wildcard (runs through the same sandbox as Claude-written ones).
export const DEMO_WILDCARD = {
  name: 'Chai Steam Hover',
  description: 'Pip rides warm chai steam. Puffs below him scald anything nasty.',
  onStart: `
api.state.puff = 0;
api.state.lift = 0;
api.pip.setGravityScale(0.3);
api.pip.setTint('#ffd9a8');
api.say('Steam powers… ACTIVATE!');
api.sound('whoosh');`,
  onUpdate: `
api.state.puff += dt;
api.state.lift += dt;
if (api.pip.vy < 1.2) api.pip.impulse(0, 11 * dt, 0);
if (api.input.isDown('up') || api.input.isDown('space')) api.pip.impulse(0, 14 * dt, 0);
if (api.state.puff > 0.3) {
  api.state.puff = 0;
  api.spawnProjectile(api.pip.x, api.pip.y - 0.7, api.pip.z, (Math.random() - 0.5) * 2, -4, 0, '#fff1dc', 0.45);
}
api.spawnParticle(api.pip.x + (Math.random() - 0.5) * 0.7, api.pip.y - 0.8, api.pip.z, '#fff4e6', 0.3, (Math.random() - 0.5) * 0.6, -0.6, 0, 0.8);
if (api.state.lift > 3) { api.state.lift = 0; const r = Math.random(); api.say(r < 0.33 ? 'Smells like cardamom!' : r < 0.66 ? 'I am a cloud now.' : 'Sip sip hooray!'); }`,
};

export const DEMO_PIP_SAYS = [
  'Is that samosa… looking at me?',
  'The chai cup is steaming. Ominously.',
  'Sticky Nora winked at me. I think.',
  'That phone screen is a skating rink of fingerprints.',
  'Two coins. Exactly my rent.',
  'The stapler has teeth. Why does it have teeth.',
  'Coily the cable is doing squats.',
  'The wallet smells of old receipts and ambition.',
];

export const DEMO_NARRATION = [
  'The desk stirs. Eight objects open their eyes for the first time today.',
  'Somewhere, a samosa contemplates its own spiciness.',
  'The Chai Cup cools by one degree. Its anger does not.',
  'Rumour has it the Last Samosa grants wishes. Rumour is a liar.',
];

// ---------------------------------------------------------------------------
// The demo dungeon (Act 3). Same schema the architect returns.
// floor: top-down 0-1000 on the table, x as in the (unmirrored) photo, z = 0 far … 1000 near.
// ---------------------------------------------------------------------------
export const DEMO_WORLD = {
  title: 'THE LEGEND OF THE LAST SAMOSA',
  intro: 'Shrunk to the size of a crumb, Pip lands on the great Desk. Somewhere beyond the Phone Glacier lies the Last Samosa — guarded, golden, and very, very spicy.',
  table_width_cm: 80,
  treasure_id: 'samosa',
  boss: { object_id: 'chai', title: 'Chai Cup, Steeped Tyrant of the Desk', attacks: ['stomp_shockwave', 'projectile_volley'] },
  death_lines: [
    'The Carpet Abyss accepts all. It is not picky.',
    'Pip has become one with the dust bunnies. Temporarily.',
    'A brave fall. A stupid fall. But brave.',
    'The Desk laughs. The Desk always laughs.',
  ],
  win_line: 'The Last Samosa is Pip\'s. The Desk will sing of this snack for generations.',
  quests: [
    { id: 'q1', type: 'collect', targets: ['coins'], description: 'Gather the 3 Lost Rupees that rolled away from the Twin Rupees. They are very embarrassed.' },
    { id: 'q2', type: 'deliver', targets: ['sticky', 'wallet'], description: 'Carry Sticky Nora\'s love letter to Wally the Wallet. It is mostly hearts. And one receipt.' },
    { id: 'q3', type: 'talk', targets: ['phone'], description: 'Ask Lord Scrollington for the Wi-Fi password. He will be dramatic about it.' },
  ],
  objects: [
    {
      id: 'phone', label: 'phone', name: 'Lord Scrollington, the Glass Slab', personality: 'vain, notification-addicted aristocrat who speaks in captions',
      mood: '😎', image_box: [90, 690, 300, 745], floor: { x: 210, z: 690, w: 160, d: 280, rotation_deg: 14 }, height_cm: 1, shape: 'flat',
      behavior: 'slippery', params: { power: 5 }, voice: { pitch: 0.8, rate: 1.1 }, loves_id: 'cable', hates_id: 'chai',
      quips: ['Mind the screen. It is 90% fingerprints.', 'The Wi-Fi password? Earn it, crumb.', 'I have 4,000 unread messages and zero regrets.'],
      secret: 'The Wi-Fi password is "samosa123". Tell no one.',
    },
    {
      id: 'samosa', label: 'samosa', name: 'The Last Samosa', personality: 'ancient, wise, smug pastry who knows it is precious',
      mood: '😏', image_box: [335, 600, 470, 720], floor: { x: 500, z: 470, w: 150, d: 150, rotation_deg: 0 }, height_cm: 4, shape: 'cylinder',
      behavior: 'solid', params: { power: 3, sides: 3 }, voice: { pitch: 0.6, rate: 0.85 }, loves_id: 'chai', hates_id: 'wallet',
      quips: ['I am the last. Treat me with crumbs of respect.', 'Many have tried to eat me. Their names are lost to the crumbs.', 'Persuade me, little one. Flattery is a start.'],
      secret: 'My filling is mostly potato. The legend is mostly marketing.',
    },
    {
      id: 'chai', label: 'chai cup', name: 'Chai Cup, Steeped Tyrant', personality: 'grumpy, overheated tyrant who has been brewing a grudge since morning',
      mood: '😤', image_box: [520, 455, 640, 720], floor: { x: 690, z: 300, w: 150, d: 150, rotation_deg: 0 }, height_cm: 9, shape: 'cylinder',
      behavior: 'solid', params: { power: 6 }, voice: { pitch: 0.55, rate: 0.9 }, loves_id: 'samosa', hates_id: 'phone',
      quips: ['I have been brewing a grudge since 9am.', 'Kneel before the steam!', 'You are not my type. My type is cardamom.'],
      secret: 'I am actually decaf. Do not tell anyone.',
    },
    {
      id: 'cable', label: 'charger cable', name: 'Coily the Charger Cable', personality: 'hyperactive, always on low battery, motivational gym bro',
      mood: '🤪', image_box: [660, 655, 860, 715], floor: { x: 420, z: 800, w: 320, d: 70, rotation_deg: -8 }, height_cm: 1, shape: 'flat',
      behavior: 'conveyor', params: { power: 4, direction: 'right' }, voice: { pitch: 1.5, rate: 1.35 }, loves_id: 'phone', hates_id: 'stapler',
      quips: ['Ride the cable, bro! Gains!', 'I am at 4% and still giving 110%!', 'Do not unplug me. I have abandonment issues.'],
      secret: 'I only charge things on Tuesdays.',
    },
    {
      id: 'stapler', label: 'stapler', name: 'Sir Staples, Jaw of Paperwork', personality: 'pompous knight of bureaucracy, speaks like a royal decree',
      mood: '🧐', image_box: [690, 545, 850, 640], floor: { x: 800, z: 620, w: 120, d: 250, rotation_deg: 22 }, height_cm: 5, shape: 'box',
      behavior: 'cannon', params: { power: 6, direction: 'forward' }, voice: { pitch: 0.75, rate: 0.95 }, loves_id: 'sticky', hates_id: 'cable',
      quips: ['By decree, you shall be LAUNCHED.', 'Stand still. I fasten things. Permanently.', 'Paperwork is the true dungeon.'],
      secret: 'I am out of staples. I have been for years.',
    },
    {
      id: 'sticky', label: 'sticky note', name: 'Sticky Nora', personality: 'hopeless romantic who writes everything down and clings to people',
      mood: '🥰', image_box: [870, 640, 990, 705], floor: { x: 290, z: 380, w: 170, d: 170, rotation_deg: -10 }, height_cm: 0.2, shape: 'flat',
      behavior: 'sticky', params: { power: 5 }, voice: { pitch: 1.6, rate: 1.05 }, loves_id: 'wallet', hates_id: 'phone',
      quips: ['Remember: buy milk. And love yourself.', 'You are stuck with me now. Literally.', 'Please give Wally my letter!'],
      secret: 'I have a crush on the Wallet. Everyone knows.',
    },
    {
      id: 'coins', label: 'two coins', name: 'The Twin Rupees', personality: 'twin coins who finish each other\'s sentences and love money puns',
      mood: '🤑', image_box: [235, 575, 315, 610], floor: { x: 130, z: 300, w: 100, d: 100, rotation_deg: 0 }, height_cm: 0.4, shape: 'cylinder',
      behavior: 'teleporter', params: { power: 5, pair_id: 'wallet' }, voice: { pitch: 1.3, rate: 1.25 }, loves_id: 'wallet', hates_id: 'cable',
      quips: ['We are worth exactly two of us.', 'Heads you win—', '—tails we teleport you!'],
      secret: 'One of us is a fake. We will never say which.',
    },
    {
      id: 'wallet', label: 'wallet', name: 'Wally the Fat Wallet', personality: 'sleepy, generous, cushiony uncle stuffed with receipts',
      mood: '😌', image_box: [880, 500, 990, 600], floor: { x: 880, z: 230, w: 180, d: 150, rotation_deg: 6 }, height_cm: 2.5, shape: 'box',
      behavior: 'bouncy', params: { power: 7 }, voice: { pitch: 0.9, rate: 0.85 }, loves_id: 'sticky', hates_id: 'samosa',
      quips: ['Mostly receipts. Very cushiony though.', 'Bounce gently, I am full of memories.', 'Has anyone seen my loyalty card?'],
      secret: 'There is a 20-rupee note hidden in my lining from 2019.',
    },
  ],
};

// Reality Sync in demo mode (key Y): the "real" desk changes.
export const DEMO_SYNC_CHANGE = {
  move: { coins: { floor: { x: 560, z: 820, w: 100, d: 100, rotation_deg: 0 }, box: [560, 650, 640, 690] } },
  remove: ['sticky'],
  add: [{
    id: 'eraser', label: 'eraser', name: 'Erasmus the Eraser', personality: 'nihilist who wants to undo everything, including himself',
    mood: '😶', image_box: [420, 520, 500, 575], floor: { x: 560, z: 600, w: 110, d: 70, rotation_deg: 30 }, height_cm: 2, shape: 'box',
    behavior: 'crumble', params: { power: 4 }, voice: { pitch: 0.7, rate: 0.8 }, loves_id: 'sticky', hates_id: 'phone',
    quips: ['I erase things. Even myself, eventually.', 'Hello. I am new. I will soon be less.', 'Step on me and I crumble. Like my dreams.'],
    secret: 'I erased the answer key in 2021. I am not sorry.',
    draw: 'eraser',
  }],
};

// REMIX: wildly different personality packs (offline fallback).
export const REMIX_PERSONAS = [
  { personality: 'a retired pirate captain who sees everything as treasure', prefix: 'Captain', mood: '🏴‍☠️', quips: ['Arr, ye crumb!', 'This desk be MY sea.', 'I buried a staple here in 1998.'] },
  { personality: 'an over-caffeinated sports commentator', prefix: 'Commentator', mood: '📣', quips: ['AND PIP IS ON THE MOVE!', 'WHAT A JUMP, FOLKS!', 'Unbelievable scenes on the desk tonight!'] },
  { personality: 'a dramatic Shakespearean actor', prefix: 'The Bard', mood: '🎭', quips: ['To bounce, or not to bounce!', 'Alas, poor Pip, I knew him well.', 'All the desk\'s a stage!'] },
  { personality: 'a sleepy cat who refuses to move', prefix: 'Sir Nap', mood: '😼', quips: ['Mrrp. No.', 'I was here first. Forever.', 'Pet me or perish.'] },
  { personality: 'a conspiracy theorist convinced the lamp is watching', prefix: 'Agent', mood: '🕵️', quips: ['The lamp KNOWS.', 'Trust no stapler.', 'Wake up, Pip!'] },
  { personality: 'a cheerful kindergarten teacher', prefix: 'Miss', mood: '🌈', quips: ['Good job, sweetie!', 'Inside voices, please!', 'Who wants a gold star?'] },
  { personality: 'a villain monologuing about their evil plan', prefix: 'Doctor', mood: '😈', quips: ['You fool! You FOOL!', 'Phase two begins NOW.', 'Mwahaha… ahem.'] },
  { personality: 'a yoga instructor who is suspiciously intense', prefix: 'Guru', mood: '🧘', quips: ['Breathe in. Bounce out.', 'Feel the desk. BE the desk.', 'Namaste… away from my mat.'] },
];

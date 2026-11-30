# PIP: THE LIVING DESK

## Vision
A tiny creature named Pip lives inside the user's webcam. The real world is his level, live. Act 1 (LIVE): augmented reality on the live camera feed; hands are terrain; real objects come alive with googly eyes and roles; holding an object up to the camera summons a power-up invented by Claude. Act 2 (SHRINK): a cinematic shrink ray freezes the frame and folds it into a 3D diorama of the real table. Act 3 (DUNGEON): Pip explores the 3D desk where the same objects are giant living characters with quests, voice conversations, a live AI Dungeon Master, a boss, and a treasure; the real table stays linked through Reality Sync. Ending: Pip unshrinks back into the live camera holding the treasure. Objects remember the player across sessions.

## Tech
- Plain ES modules, no bundler. index.html + /src. Served with `python3 -m http.server 8000`.
- Three.js r160 from https://unpkg.com/three@0.160.0/build/three.module.js and addons from https://unpkg.com/three@0.160.0/examples/jsm/ via importmap.
- MediaPipe Tasks Vision https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14 with HandLandmarker model https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
- Claude API called from the browser: POST https://api.anthropic.com/v1/messages, headers x-api-key, anthropic-version: 2023-06-01, anthropic-dangerous-direct-browser-access: true, content-type: application/json. Model "claude-fable-5-2". Key stored in localStorage.
- WebAudio for all sound (no files). speechSynthesis and webkitSpeechRecognition for voice.
- One shared Pip 3D model used in both AR and 3D modes.

## File structure
index.html, styles.css
src/main.js (state machine: MENU, LIVE, SHRINKING, DUNGEON, UNSHRINKING, WIN)
src/config.js, src/api.js (request queue, JSON extraction between first "{" and last "}", retries, never blocks render loop)
src/camera.js (getUserMedia, device select, mirrored display, frame capture to downscaled JPEG, motion detector via frame differencing)
src/hands.js (HandLandmarker, colliders, pinch, fist, velocities)
src/pip/pip-model.js (shared Three.js creature), src/pip/pip-brain.js (auto-walk AI, emotions, speech)
src/live/physics2d.js, src/live/director.js, src/live/overlays.js (googly eyes on real objects, role outlines), src/live/enemies.js
src/powerups/palette.js, src/powerups/wildcard.js (sandboxed runtime mechanics)
src/dungeon/architect.js, world3d.js, objects3d.js, physics3d.js, quests.js, boss.js, sync.js
src/voice.js, src/dm.js, src/memory.js (localStorage object memory), src/audio.js, src/ui.js, src/demo-data.js

## Pip (the star)
Cute low-poly creature: round body, big head, huge expressive eyes with highlights, antenna with glowing tip, stubby animated legs, fluttering scarf. Emotions: happy, scared (shake, sweat drop), dizzy (spinning stars), sleepy (Zzz after 10s idle), excited, heroic (with a power-up). Squash and stretch, dust puffs, blob shadow. Speaks via speech bubbles and speechSynthesis (pitch 1.7, rate 1.15). Pip walks ON HIS OWN toward the current goal like Lemmings: follows surfaces, hops small gaps, stops and panics at edges ("UM. BRIDGE PLEASE?"). Arrow keys plus space optionally override.

## ACT 1: LIVE (AR)
- Full-screen mirrored webcam. Transparent Three.js canvas for Pip and effects. 2D overlay canvas for outlines and eyes. All coordinates consistently mirrored.
- HANDS (every frame): palm polygon from landmarks 0,5,9,13,17 with walkable top edges; finger capsules; moving-platform physics using landmark velocity; palm tilt makes Pip slide. PINCH (thumb tip 4 near index tip 8) near Pip grabs him with a dangling wobble; release throws with hand velocity; fast throws make him scream. FIST near Pip: he hides, immune. Soft cyan glow outline on hand colliders.
- FLOOR: screen bottom is The Void: lose a heart, Pip parachutes back from the top.
- DIRECTOR (Claude, every 3.5s, one request in flight): send a 512px JPEG frame plus compact state. Boxes lerp smoothly between updates. Director system prompt:
  "You are the live game director of PIP, an AR game where a tiny creature lives on a webcam feed. Ignore faces and bodies except hands. Identify up to 6 real objects; keep the same id for objects seen before. For each: box [x1,y1,x2,y2] in 0-1000 unmirrored image coords, label, name (funny in-world title), role platform|bouncy|lava|ice chosen logically and funnily, mood, quip (under 12 words, specific to what you see). Choose goal_id if the goal was reached or is missing. If an object is HELD UP close to the camera and is not already a power-up, invent one: {source_label, name (epic and funny), effect from: sword|jetpack|shield|boomerang|magnet|giant|tiny|freeze|fireball|teleport|balloon|rocket_boots|wildcard, color, duration_s 8-20, shout under 8 words}. Use wildcard ONLY when the object suggests a mechanic none of the others capture, and then add wildcard_idea: one sentence describing the new mechanic. Write pip_says: one line under 14 words reacting to something SPECIFIC visible right now, as a brave but anxious tiny creature. Optional narrator line. Return ONLY JSON {objects, goal_id, powerup, pip_says, narrator}."
- LIVING OBJECTS IN AR: each detected object gets a pair of googly eyes drawn on the live video at the top-centre of its box; pupils track Pip; random blinks. Name tag and mood emoji above. Role effects: lava red heat shimmer, ice blue frost edge, bouncy green wobble outline, platform subtle white top line. When Pip first touches an object it says its quip in a bubble.
- GOAL: golden pulsing outline and floating star; dashed path hint; +100, confetti, fanfare, new goal.
- ENEMIES: Dust Gremlins drift in every 20s; touching one costs a heart; power-ups beat them.
- POWER-UP SUMMON: a glowing card flies from the real object's screen position to Pip, fanfare, Pip shouts, timer ring around Pip. COLLECTION strip at the bottom shows every power-up with its real source object.
- HUD: score, 3 hearts, active power-up and timer, goal name, red LIVE dot "director watching" during Claude calls, narrator ticker with typewriter effect, mute, D key toggles debug colliders.
- TRANSITION TRIGGER: after 3 power-ups collected (or key S), a glowing SHRINK PORTAL opens on the goal object. When Pip reaches it, Act 2 begins.

## WILDCARD MECHANICS (runtime-invented)
When effect is "wildcard", call Claude with system prompt:
  "You write a game mechanic as JavaScript for a sandbox. Write the bodies of two functions: onStart(api) and onUpdate(api, dt, t). Use ONLY the api object: api.pip {x,y,z,vx,vy,vz,scale}, api.pip.impulse(x,y,z), api.pip.setGravityScale(s), api.pip.setScale(s), api.pip.setTint(hex), api.spawnParticle(x,y,z,color,size,vx,vy,vz,life), api.spawnProjectile(x,y,z,vx,vy,vz,color,radius), api.enemies (array with x,y,z and damage()), api.objects (read-only boxes), api.input (isDown(key)), api.say(text), api.shake(amount), api.sound(name), api.state (a plain object you may use for memory). No other globals. Under 40 lines total. Make it surprising and fun and true to this idea: <wildcard_idea>. Return ONLY JSON {name, description, onStart, onUpdate}."
Sandbox: reject code containing window, document, fetch, eval, Function, import, globalThis, XMLHttpRequest, localStorage, constructor, prototype, __proto__; compile with new Function('api','dt','t', body) inside try/catch; if it throws or takes over 4ms in a frame, disable it and fall back to the nearest palette effect. The api works in both 2D (z=0) and 3D. Wildcards show a special rainbow "NEW MECHANIC INVENTED" card.

## ACT 2: SHRINK RAY
Freeze the current frame. Call the ARCHITECT with the frame plus the known objects (ids, names, personalities, roles) so identities carry over. Architect system prompt:
  "Reconstruct a TOP-DOWN 3D layout of this table from a photo taken at any angle. Reuse the given ids and personalities for objects that match. For each object: image_box [x1,y1,x2,y2] 0-1000 (for texture), floor {x,z,w,d,rotation_deg} on a 1000x1000 top-down table correcting for perspective, height_cm realistic, shape box|cylinder|flat|sphere, behavior solid|bouncy|slippery|sticky|cannon|conveyor|hazard|crumble|teleporter|floaty with params {power 1-10, direction left|right|up|forward, pair_id}, voice {pitch 0.5-2, rate 0.7-1.4}, loves_id, hates_id, 3 quips. table_width_cm. treasure_id (most precious-looking; guarded, opens only if persuaded by voice or after the boss falls). boss {object_id (largest), title, attacks: 2 of stomp_shockwave|projectile_volley|charge|summon_minions}. 3 quests of type reach|collect|deliver|talk with targets and funny descriptions. title, intro, death_lines (4), win_line. Return ONLY JSON."
Cinematic (about 6s, skippable): whoosh and rising synth; the frozen frame is a plane facing the camera; the camera dives in while the plane rotates down into the desk; objects rise out with overshoot bounce and pops; eyes open last; Pip falls from the sky with a tiny scream and lands; title and intro typewriter.

## ACT 3: DUNGEON (3D)
- Desk plane textured with the frozen frame; beyond the edges The Carpet Abyss (dark void with dust motes). ACESFilmic tone mapping, soft shadows, warm desk-lamp key light, cool rim light, subtle bloom, tilt-shift blur overlay so it looks miniature.
- Objects built by shape with the cropped photo texture on top and front faces, tinted sides. 3D googly eyes tracking Pip, blinking, breathing idle animation, wobble when landed on. CSS2D name tags with mood and behaviour icons.
- Third-person chase camera with mouse orbit and scroll zoom. WASD relative to camera, Space jump, double jump, Shift dash, E interact, R respawn. Coyote time and jump buffer. Falling off: "You fell into the Carpet Abyss", respawn at the last safe surface.
- Behaviours: bouncy trampoline; slippery ice with shine sweep; sticky goo; cannon (enter the top, rumble, arc launch with smoke); conveyor with animated arrows; hazard red pulse; crumble falls apart into cubes and rebuilds after 5s; teleporter purple swirl to pair; floaty low gravity with sparkles.
- Power-ups collected in Act 1 appear as an inventory bar (keys 1 to 6) and work in 3D, including wildcards.
- Quests panel, coins, HUD as in Act 1.
- VOICE: hold T near an object to talk (webkitSpeechRecognition with a live transcript bubble; text input fallback). Claude system prompt: "You are this object in the game PIP: THE LIVING DESK. Stay fully in character, funny, under 25 words. You may remember past sessions: <memory>. Decide an action." Return {reply, mood, action: none|give_coin|become_ally|attack|open_treasure|reveal_secret, secret}. Speak with the object's voice settings. become_ally: the object's spirit follows Pip and blocks projectiles. open_treasure requires genuine persuasion.
- LIVE DUNGEON MASTER: every 25s and right after deaths or quest completions, send compact text state; system prompt: "You are the live Dungeon Master. Chaotic, fair, funny. Choose ONE event that makes the next 20 seconds memorable, reacting to what the player is doing." Return {narration, event: {type, target_id, other_id}} with type object_mutiny|rival_banter|earthquake|coin_rain|lights_out|low_gravity|minion_swarm|object_grows. Cinematic narration ticker.
- BOSS: after 2 quests, the boss object's eyes turn red, it rises with a roar and camera shake, health bar. Attacks as specified with telegraphed warnings (ground rings, landing circles). Weak point glowing on top: land on it 3 times. Each hit: flash and quip.
- REALITY SYNC: a picture-in-picture live camera feed in the corner labelled LIVE REALITY. Motion detector: when significant motion in the real scene is followed by 1.5s of stillness (or key Y), capture and call the architect with the current world and the instruction "The real table changed. Keep ids and personalities for objects still present even if moved; add new objects with full personalities; omit removed ones." Animate: moved objects slide over 1.5s with surprised eyes, new objects rise and introduce themselves, removed objects sink with a sad bubble. DM narrates. Pip is lifted onto the nearest surface if overlapped.

## ENDING
Treasure opens: confetti, slow orbit around the diorama, win_line. UNSHRINK cinematic: the diorama flattens back into the live camera feed and Pip pops out into AR holding the treasure as a 3D trophy that sits on the player's palm. Stats screen: time, coins, deaths, power-ups invented (with source objects), allies made. Buttons: PLAY AGAIN, REMIX (same table, wildly different personalities), SAVE POSTCARD (PNG of the diorama with title overlay).

## OBJECT MEMORY
memory.js stores per object label: nickname, times met, how the player treated it (thrown at, befriended, defeated), and one memorable quote. Pass it to the director, architect and voice prompts so objects greet returning players ("YOU. The one who threw Pip at me on Monday.").

## DEMO / FALLBACK MODE
If the camera or API fails, or the key D+M is pressed on the menu: a procedural fake desk scene with hardcoded objects (Phone, Samosa, Chai Cup, Charger Cable, Stapler, Sticky Note, Two Coins, Wallet), simulated hand-free play using the keyboard, scripted power-ups (including one prewritten wildcard), and the full 3D dungeon from demo-data.js titled "THE LEGEND OF THE LAST SAMOSA". Every Claude failure falls back gracefully; the game never strands the player.

## Phases
1. Foundation and Act 1 core: menu, camera, hands, colliders, Pip model and brain, pinch/throw/fist, void, HUD, audio basics, debug view, hands-only goals with no key.
2. Director: living objects in AR, googly eyes, roles, goals, pip_says voice, enemies, palette power-up summon, collection strip.
3. Wildcard mechanics sandbox.
4. Shrink ray and the 3D dungeon world, objects, physics, behaviours, quests, carried inventory.
5. Voice conversations, live Dungeon Master, boss, treasure persuasion.
6. Reality Sync, unshrink ending, postcard, object memory, demo mode, polish pass.

## Quality bar
60fps; Claude calls never block rendering; no console errors; consistent mirroring; every phase leaves the game fully playable; code commented and modular. At the end of each phase, mentally playtest and fix before reporting.

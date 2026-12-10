# Slaptral Plane

A 3D third-person, one-on-one **slap fight** against a computer bot, in the browser.
Blobby noodle-limbed fighters duel on pastel islands floating through a melting,
ever-morphing dream void. Win a round by draining the bot's health **or** slapping it
off the islands into the void. First to two rounds takes the match.

Built with Three.js (vendored, no build step). Plays on computer (keyboard + mouse) and
on phones (touch joystick + buttons; landscape recommended).

## Run it

Any static file server works, e.g.

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` straight from disk won't work: ES modules need http.)

## Controls

| | Computer | Phone |
|---|---|---|
| Move | WASD / arrows | drag left side |
| Camera | mouse (click the arena to capture it) | drag right side |
| Slap | left click / J | SLAP |
| Heavy slap | hold right click / K, release to swing | hold HEAVY |
| Guard · parry | hold F / Q / L (tap to parry) | GUARD |
| Dash | Shift | DASH |
| Jump (double) | Space | JUMP |
| Astral Palm | E | ASTRAL |
| Lock-on toggle | Tab / R / middle click | LOCK |
| Pause | Esc / P | II |

## How the fighting works

- **Slap chain** — three lights in a row (left, right, finisher). The first two keep the
  bot in hitstun and close; the finisher launches. A blocked finisher is unsafe.
- **Directional slaps** — the stick direction at the moment you slap picks the move:
  *forward/neutral* push, *left/right* sweep (sends the bot sideways — steer it toward an
  edge), *back* lift (launches for an air combo), *airborne* spike (slams down, lethal over
  the void). Heavies are directional too.
- **Knockback grows as health drops**, so chip damage sets up ring-outs.
- **Heavy** — hold to charge, release to swing. Breaks guards. Full charge glows and has
  armour against one slap. Tap guard or dash while charging to **feint**.
- **Guard** blocks but costs stamina; empty stamina = guard break. **Parry** by pressing
  guard just before a hit (≈0.15 s window, with an anti-mash cooldown): the attacker reels
  wide open. You can parry from inside blockstun, so "block the jabs, parry the finisher"
  is a real read.
- **Dash** has invulnerability frames. Dash just as a slap lands for a **Phase**: the world
  slows for everyone but you, and your next slap hits 1.5× harder with extra knockback.
- **Cancels** — after a slap connects (hit or block) you can cancel into dash, jump or the
  Astral Palm. Lift → jump-cancel → air spike is the bread-and-butter air combo.
- **Directional influence** — hold a direction while flying from a hit to steer.
- **Tech** — tap guard just before crashing down after a big hit to bounce up instantly
  instead of lying there.
- **Recovery** — one air jump and one air dash per airtime, and you auto-mantle a ledge
  you get within arm's reach of.
- **Rhythm** — slaps pressed on the music's eighth-note pulse (watch the ring at the
  bottom) are *on beat*: they hit harder and chain into **Flow**.
- **Groove** fills from clean play (hits, on-beat slaps, parries, phases). When full, the
  **Astral Palm** is available: an enormous unblockable spirit hand. It can still be parried
  or dodged.

## The bot

Four levels: **Practice** (a passive dummy), **Chill**, **Trippy** and **Enlightened**.
The bot reacts with human-ish delays, blocks and parries (including reading the rhythm of
your strings), punishes whiffs and blocked finishers, interrupts or dodges heavies, picks
slap directions that push you toward the void, avoids being cornered, chases you across
islands, and recovers from off-stage with jumps, air dashes and ledge mantles.

## Code map

- `src/main.js` — game loop (fixed 60 Hz step), rounds, camera, hit resolution, HUD, post-FX
- `src/fighter.js` — fighter model, procedural animation, movement and combat state machine
- `src/combat.js` — move frame data and knockback maths
- `src/ai.js` — the bot
- `src/arena.js` — floating islands (collision + visuals) and the morphing backdrop
- `src/materials.js`, `src/noise.js` — toon / wobble / psychedelic shaders
- `src/noodle.js` — rubber-hose limb geometry
- `src/fx.js` — particles, impact bursts, popups, screen shake
- `src/audio.js` — fully synthesised music and sound effects (WebAudio)
- `src/input.js` — keyboard, mouse and touch

All characters, art, music and sound are original and generated in code.

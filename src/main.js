import * as THREE from 'three';
import { U } from './materials.js';
import { Arena } from './arena.js';
import { Fighter, PHYS } from './fighter.js';
import { Brain, LEVELS } from './ai.js';
import { FX } from './fx.js';
import { Audio, EIGHTH, BEAT } from './audio.js';
import { Input } from './input.js';
import { knockVector, HEAVY, LIGHT } from './combat.js';

THREE.ColorManagement.enabled = false;

const $ = (id) => document.getElementById(id);
const STEP = 1 / 60;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerpAngle = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; };
const SLAPS = ['SLAP!', 'THWAP!', 'SMACK!', 'WHAP!', 'BOP!', 'FWAP!'];
const isTouch = matchMedia('(pointer: coarse)').matches;

const PLAYER = { name: 'YOU', body: 0xffa8cf, head: 0xffc2de, hands: 0x9ff5d0, limbs: 0xff86bd, accent: 0xfff09a, cheek: 0xff6fa8, eyes: 2, antenna: true, seed: 1.3 };
const BOT = { name: 'THE HUM', body: 0xb7a0ff, head: 0xcbb9ff, hands: 0xfff09a, limbs: 0x9a82f2, accent: 0x9ff5d0, cheek: 0xff9ecb, eyes: 3, halo: true, headStretch: 1.12, seed: 4.1 };

class Game {
  constructor() {
    const canvas = $('c');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.pr = Math.min(devicePixelRatio || 1, isTouch ? 1.5 : 2);
    this.renderer.setPixelRatio(this.pr);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1500);
    this.camera.position.set(0, 8, 16);
    this.setupPost();

    this.arena = new Arena(this.scene);
    this.player = new Fighter(this.scene, PLAYER);
    this.bot = new Fighter(this.scene, BOT);
    this.fx = new FX(this.scene, this.camera, $('popups'));
    this.audio = new Audio();
    this.input = new Input(canvas, $('touch'));
    this.brain = new Brain(this.bot, this.player, this.arena, 'trippy');

    this.state = 'menu'; this.level = 'trippy';
    this.now = 0; this.acc = 0; this.hitstopT = 0; this.slow = null; this.trip = 0;
    this.beatWindow = 0.055;
    this.lockOn = true;
    this.cam = { yaw: Math.PI, pitch: 0.32, lookOff: 0, pos: new THREE.Vector3(0, 8, 16), focus: new THREE.Vector3() };
    this.pin = this.blankInput();
    this.wins = [0, 0]; this.round = 1; this.timer = 90; this.stateT = 0; this.ringouts = 0;
    this.hpGhost = [100, 100];
    this.fpsAcc = 0; this.fpsFrames = 0; this.qualityStep = 0;

    this.player.reset(new THREE.Vector3(0, 0, 4), Math.PI);
    this.bot.reset(new THREE.Vector3(0, 0, -4), 0);

    this.bindUI();
    addEventListener('resize', () => this.resize());
    this.resize();
    this.last = performance.now();
    $('loading').classList.add('hidden');
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------ rendering setup
  setupPost() {
    const gl2 = this.renderer.capabilities.isWebGL2;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { samples: gl2 ? 4 : 0 });
    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.rt.texture }, uTime: U.uTime, uWarp: { value: 0.3 }, uAber: { value: 0.0015 }, uPhase: { value: 0 }, uHurt: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse; uniform float uTime; uniform float uWarp; uniform float uAber; uniform float uPhase; uniform float uHurt;
        varying vec2 vUv;
        void main(){
          vec2 uv = vUv; vec2 c = uv - 0.5; float r2 = dot(c, c);
          uv += vec2(sin(uv.y * 11.0 + uTime * 1.9), cos(uv.x * 9.0 + uTime * 1.6)) * 0.0022 * uWarp * (0.4 + r2 * 3.0);
          uv += c * sin(r2 * 18.0 - uTime * 6.0) * 0.012 * uPhase;
          vec2 dir = c * uAber * (0.6 + r2 * 4.0);
          vec3 col = vec3(texture2D(tDiffuse, uv + dir).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - dir).b);
          col = mix(col, col.gbr * 0.9 + 0.08, uPhase * 0.35);
          float grain = fract(sin(dot(floor(gl_FragCoord.xy) + floor(uTime * 12.0) * 37.0, vec2(12.9898, 78.233))) * 43758.5453);
          col += (grain - 0.5) * 0.04;
          col *= 1.0 - r2 * 0.6;
          col = mix(col, vec3(0.55, 0.1, 0.35), smoothstep(0.12, 0.5, r2) * uHurt * 0.5);
          gl_FragColor = vec4(col, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat);
    quad.frustumCulled = false; this.postScene.add(quad);
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(w, h, false);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.rt.setSize(s.x, s.y);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 72 : 60;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ UI
  bindUI() {
    const click = (id, fn) => $(id).addEventListener('click', (e) => { this.audio.init(); this.audio.play('ui'); fn(e); });
    document.querySelectorAll('#diff button').forEach(b => b.addEventListener('click', () => {
      this.audio.init(); this.audio.play('ui'); this.startMatch(b.dataset.level);
    }));
    click('howBtn', () => this.show('howto'));
    click('howBtn2', () => { this.returnTo = 'pause'; this.show('howto'); });
    document.querySelector('.closeHow').addEventListener('click', () => { this.show(this.returnTo === 'pause' ? 'pause' : 'menu'); this.returnTo = null; });
    const snd = () => { this.audio.setMuted(!this.audio.muted); $('soundBtn').textContent = $('soundBtn2').textContent = 'Sound: ' + (this.audio.muted ? 'off' : 'on'); };
    click('soundBtn', snd); click('soundBtn2', snd);
    click('resumeBtn', () => this.resume());
    click('restartBtn', () => { this.show(null); this.startMatch(this.level); });
    click('quitBtn', () => this.toMenu());
    click('lockBtn', () => { this.lockOn = !this.lockOn; this.syncLock(); });
    click('againBtn', () => this.startMatch(this.level));
    click('menuBtn', () => this.toMenu());
    $('sens').addEventListener('input', (e) => { this.input.sens = +e.target.value; });
    $('deviceHint').textContent = isTouch ? 'Tip: play in landscape. Left thumb moves, right thumb looks.' : 'Click the arena to capture the mouse. Esc pauses.';
    if (isTouch) document.body.classList.add('touch');
    this.renderer.domElement.addEventListener('click', () => this.audio.init());
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'fight') this.pause(); });
    this.pipsEls = [$('pips1'), $('pips2')];
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement) this.wasLocked = true;
      else if (this.wasLocked && (this.state === 'fight' || this.state === 'countdown')) { this.wasLocked = false; this.pause(); }
    });
  }
  show(which) {
    for (const id of ['menu', 'howto', 'pause', 'result']) $(id).classList.toggle('hidden', id !== which);
  }
  syncLock() {
    $('lockBtn').textContent = 'Lock-on: ' + (this.lockOn ? 'on' : 'off');
    $('lockInd').classList.toggle('off', !this.lockOn);
    document.querySelector('.lockb').classList.toggle('off', !this.lockOn);
  }
  setPlayUI(on) {
    $('hud').classList.toggle('hidden', !on);
    $('touch').classList.toggle('hidden', !(on && (isTouch || this.input.touchMode)));
    this.input.enabled = on;
  }
  banner(html, dur = 1) {
    const b = $('banner'); b.innerHTML = html; b.classList.add('show');
    clearTimeout(this.bannerTO); this.bannerTO = setTimeout(() => b.classList.remove('show'), dur * 1000);
  }

  // ------------------------------------------------------------ flow
  startMatch(level) {
    this.level = level; this.brain.setLevel(level);
    $('botName').textContent = 'THE HUM' + (level === 'practice' ? ' (dummy)' : '');
    this.wins = [0, 0]; this.round = 1; this.ringouts = 0;
    this.player.stats = { hits: 0, parries: 0, phases: 0, maxCombo: 0 };
    this.matchStats = { hits: 0, parries: 0, phases: 0, maxCombo: 0, onBeat: 0, dealt: 0 };
    this.show(null); this.setPlayUI(true); this.syncLock();
    this.startRound();
  }
  startRound() {
    this.player.reset(new THREE.Vector3(0, 0, 4.5), Math.PI);
    this.bot.reset(new THREE.Vector3(0, 0, -4.5), 0);
    this.brain.reset();
    this.cam.yaw = Math.PI; this.cam.lookOff = 0;
    this.timer = 90; this.state = 'countdown'; this.stateT = 0; this.slow = null; this.hitstopT = 0;
    this.hpGhost = [100, 100];
    this.banner(`ROUND ${this.round}<small>first to 2</small>`, 1.0);
    this.audio.play('count', 1);
    this.renderPips();
  }
  renderPips() {
    for (let i = 0; i < 2; i++) this.pipsEls[i].innerHTML = '<i' + (this.wins[i] > 0 ? ' class="on"' : '') + '></i><i' + (this.wins[i] > 1 ? ' class="on"' : '') + '></i>';
  }
  endRound(winner, reason) {
    if (this.state !== 'fight') return;
    this.state = 'roundEnd'; this.stateT = 0;
    if (winner >= 0) this.wins[winner]++;
    this.renderPips();
    const who = winner === 0 ? 'you take the round' : winner === 1 ? 'the hum takes the round' : 'nobody scores';
    this.banner(`${reason}<small>${who}</small>`, 2.2);
    this.slow = { t: 1.2, scale: 0.3, except: null };
    if (reason === 'RING OUT!') { this.audio.play('ringout'); if (winner === 0) this.ringouts++; }
    else this.audio.play('ko');
    this.trip = Math.max(this.trip, 1);
  }
  endMatch() {
    this.state = 'over';
    this.setPlayUI(false); this.input.exitLock();
    const won = this.wins[0] > this.wins[1];
    $('resTitle').textContent = won ? 'You transcend!' : 'The Hum hums on';
    $('resSub').textContent = `${this.wins[0]} – ${this.wins[1]} against ${LEVELS[this.level].name}.` + (won ? ' The void accepts your offering.' : ' The void giggles. Again?');
    const s = this.matchStats;
    $('resStats').innerHTML = [
      ['Slaps landed', s.hits], ['Best combo', s.maxCombo], ['Parries', s.parries], ['Phase dodges', s.phases],
      ['On-beat slaps', s.onBeat], ['Ring-outs', this.ringouts],
    ].map(([k, v]) => `<div>${k}</div><div><b>${v}</b></div>`).join('');
    this.show('result');
  }
  toMenu() {
    this.state = 'menu'; this.setPlayUI(false); this.input.exitLock(); this.show('menu'); this.slow = null;
    this.player.reset(new THREE.Vector3(0, 0, 4), Math.PI); this.bot.reset(new THREE.Vector3(0, 0, -4), 0);
  }
  pause() {
    if (this.state !== 'fight' && this.state !== 'countdown') return;
    this.prevState = this.state; this.state = 'paused'; this.pausedAt = performance.now(); this.wasLocked = false; this.input.exitLock(); this.show('pause');
    $('touch').classList.add('hidden');
  }
  resume() {
    if (this.state !== 'paused') return;
    this.state = this.prevState; this.show(null); this.setPlayUI(true); this.last = performance.now();
  }

  // ------------------------------------------------------------ hooks used by fighters
  beatOffset() { const t = this.audio.now(), x = t / EIGHTH; return (x - Math.round(x)) * EIGHTH; }
  sfx(name, f, k) { this.audio.play(name, k); }
  popup(text, f, cls) { this.fx.popup(f.chest().add(new THREE.Vector3(0, 1.3, 0)), text, cls); }
  notify(ev, data) { this.brain.notify(ev, data); }
  hitstop(d) { this.hitstopT = Math.max(this.hitstopT, d); }
  onAstral(f) {
    this.audio.play('astral'); this.popup('ASTRAL PALM!', f, 'big');
    this.slow = { t: 0.35, scale: 0.45, except: f };
    this.trip = Math.max(this.trip, 1.4);
    this.fx.ring(f.chest(), 0xffffff, 3, 0, 0.5);
  }

  resolveHit(att, def, mv) {
    const fA = att.forward();
    const toAx = att.pos.x - def.pos.x, toAz = att.pos.z - def.pos.z, tl = Math.hypot(toAx, toAz) || 1;
    const fD = def.forward();
    const facing = (fD.x * toAx + fD.z * toAz) / tl > -0.15;
    const contact = def.chest().add(new THREE.Vector3(toAx / tl * 0.35, 0.15, toAz / tl * 0.35));
    const colors = [att.cfg.accent, att.cfg.hands, 0xffffff];
    const isP = att === this.player;

    // 1. invulnerable dash (perfect timing = Phase)
    if (def.iframes > 0) {
      if (def.action?.type === 'dash' && def.action.t <= PHYS.perfect) {
        def.phase = 1.0; def.empowered = 1.6; def.groove = Math.min(100, def.groove + 18);
        this.slow = { t: 0.7, scale: 0.3, except: def };
        this.popup('PHASE!', def, 'good'); this.audio.play('phase');
        this.trip = Math.max(this.trip, 1.2);
        if (def === this.player) this.matchStats.phases++;
      }
      return;
    }
    // 2. parry
    if (this.now <= def.parryUntil && facing && (!def.action || def.action.type === 'block') && !def.ko) {
      const dur = mv.kind === 'astral' ? 1.0 : mv.kind === 'heavy' ? 0.75 : 0.55;
      att.stagger(dur, -3, fA);
      def.parryFlash = 1; def.groove = Math.min(100, def.groove + 22);
      def.parryUntil = -1; def.lastParryOpen = -9; def.action = null;
      this.hitstop(0.14); this.fx.shake(0.35);
      this.fx.ring(contact, 0x7ff8ff, 1.8, 0, 0.4); this.fx.ring(contact, 0xffffff, 1.2, 1, 0.25);
      this.fx.burst(contact, [0x7ff8ff, 0xffffff, 0xc8b6ff], 18, 7);
      this.popup('PARRY!', def, 'parry'); this.audio.play('parry');
      this.notify('parried', { attacker: att, defender: def });
      if (def === this.player) this.matchStats.parries++;
      return;
    }
    // 3. guard
    const blocking = (def.guarding || def.action?.type === 'block') && facing;
    if (blocking && !mv.unblockable) {
      att.action.connected = true;
      if (mv.guardBreak || def.stamina < 12) {
        def.hp = Math.max(1, def.hp - mv.dmg * 0.4);
        def.stagger(0.7, 3.5, fA); def.stamina = Math.max(def.stamina, 25);
        this.popup('GUARD BREAK', def, 'bad'); this.audio.play('guardbreak');
        this.hitstop(0.1); this.fx.shake(0.4);
        this.fx.impact(contact, [0xff8a8a, 0xffffff], 1);
        this.notify('guardbreak', { attacker: att, defender: def });
        return;
      }
      def.action = { type: 'block', t: 0, dur: mv.blockstun };
      def.spendStamina(12);
      def.hp = Math.max(1, def.hp - 1);
      def.vel.x = fA.x * 4; def.vel.z = fA.z * 4;
      def.groove = Math.min(100, def.groove + 3);
      this.audio.play('block'); this.hitstop(0.035);
      this.fx.ring(contact, 0xa8e4ff, 0.8, 0, 0.2);
      this.notify('blocked', { attacker: att, defender: def, kind: mv.kind });
      return;
    }
    // 4. full-charge armour
    const da = def.action;
    if (da?.type === 'heavy' && da.armor && da.t < HEAVY.swing + HEAVY.active) {
      def.hp = Math.max(0, def.hp - mv.dmg * 0.5); def.hitFlash = 0.7;
      att.action.connected = true;
      this.popup('ARMOR', def, 'small'); this.audio.play('block'); this.hitstop(0.06);
      if (def.hp <= 0) { def.ko = true; }
      return;
    }
    // 5. clean hit
    const counter = def.inAttack();
    const punish = da?.type === 'stagger';
    const emp = att.empowered > 0;
    let dmg = mv.dmg * (mv.onBeat ? 1.15 : 1) * (1 + att.flow * 0.05) * (emp ? 1.5 : 1) * (counter ? 1.25 : 1) * (punish ? 1.2 : 1) * (da?.type === 'down' ? 0.7 : 1);
    dmg = Math.round(dmg * 10) / 10;
    def.hp = Math.max(0, def.hp - dmg);
    const scale = 1 + 1.4 * (1 - def.hp / def.maxHp);
    const ko = def.hp <= 0;
    const kb = knockVector(att, def, mv, scale * (emp ? 1.25 : 1) * (ko ? 1.5 : 1), new THREE.Vector3());
    let stun = mv.hitstun * (0.85 + 0.15 * scale) * (counter ? 1.3 : 1);
    if (mv.dir === 'lift') stun = Math.max(stun, 0.6);
    if (kb.y > 0.5 || !def.grounded) stun = Math.min(stun, mv.dir === 'lift' ? 0.62 : 0.52); // airborne: let them fight to recover
    def.takeHit(kb, ko ? 3 : stun);
    if (ko) def.ko = true;
    att.action.connected = true; att.empowered = 0;
    att.groove = Math.min(100, att.groove + (mv.kind === 'light' ? 6 : 10) + (mv.onBeat ? 6 : 0) + att.flow * 2 + (counter ? 4 : 0));
    def.groove = Math.min(100, def.groove + 3);
    att.comboCount = (att.comboTimer > 0 ? att.comboCount : 0) + 1; att.comboTimer = 1.1;

    const strength = clamp(Math.hypot(kb.x, kb.y, kb.z) / 18, 0.2, 1.6);
    this.hitstop(mv.hitstop * (counter ? 1.3 : 1) * (ko ? 2.5 : 1));
    this.fx.shake(0.12 + strength * 0.35);
    this.fx.impact(contact, colors, strength);
    this.audio.play('slap', strength);
    this.trip = Math.max(this.trip, strength * 0.7);
    const big = mv.kind !== 'light';
    this.popup(mv.kind === 'astral' ? 'COSMIC SLAP!' : SLAPS[Math.floor(Math.random() * SLAPS.length)], def, big ? 'big' : '');
    if (counter) this.popup('COUNTER', att, 'small');
    if (emp) this.popup('PHASED!', att, 'good');
    if (mv.onBeat && isP) this.popup(att.flow >= 2 ? `ON BEAT ×${att.flow}` : 'ON BEAT', att, 'beat');
    if (att.comboCount >= 3 && isP) this.popup(`${att.comboCount} HIT`, att, 'small');
    this.notify('hit', { attacker: att, defender: def, dir: mv.dir, kind: mv.kind });
    if (isP) {
      const s = this.matchStats; s.hits++; s.maxCombo = Math.max(s.maxCombo, att.comboCount); if (mv.onBeat) s.onBeat++;
    }
  }

  // ------------------------------------------------------------ loop
  blankInput() { return { x: 0, y: 0, lookX: 0, lookY: 0, light: false, heavyDown: false, heavy: false, guard: false, dash: false, jump: false, astral: false, lock: false, pause: false }; }

  frame(t) {
    requestAnimationFrame((tt) => this.frame(tt));
    const dt = Math.min(0.1, (t - this.last) / 1000); this.last = t;
    const s = this.input.sample();
    const pin = this.pin;
    pin.x = s.x; pin.y = s.y; pin.heavy = s.heavy; pin.guard = s.guard;
    for (const k of ['light', 'heavyDown', 'dash', 'jump', 'astral']) pin[k] = pin[k] || s[k];
    if (s.pause) { if (this.state === 'paused') { if (performance.now() - this.pausedAt > 350) this.resume(); } else this.pause(); }
    if (s.lock && this.state !== 'paused') { this.lockOn = !this.lockOn; this.syncLock(); }

    if (this.state !== 'paused' && this.state !== 'over') {
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n < 8) { this.step(STEP); this.acc -= STEP; n++; }
      if (n === 8) this.acc = 0;
    }
    this.render(dt, s);
    this.adaptQuality(dt);
  }

  playerInput() {
    const p = this.pin, y = this.cam.yaw;
    const fx = Math.sin(y), fz = Math.cos(y), rx = -fz, rz = fx;
    const inp = { mx: rx * p.x + fx * p.y, mz: rz * p.x + fz * p.y, light: p.light, heavyDown: p.heavyDown, heavy: p.heavy, guard: p.guard, dash: p.dash, jump: p.jump, astral: p.astral, lock: this.lockOn };
    p.light = p.heavyDown = p.dash = p.jump = p.astral = false;
    return inp;
  }

  step(dt) {
    let ws = 1;
    if (this.slow) { this.slow.t -= dt; ws = this.slow.scale; if (this.slow.t <= 0) this.slow = null; }
    if (this.hitstopT > 0) { this.hitstopT -= dt; return; }
    const wdt = dt * ws;
    this.now += wdt;
    this.arena.step(this.now);
    this.stateT += dt;

    const idle = { mx: 0, mz: 0, light: false, heavyDown: false, heavy: false, guard: false, dash: false, jump: false, astral: false, lock: true };
    let pIn = idle, bIn = idle;
    if (this.state === 'fight') { pIn = this.playerInput(); bIn = this.brain.think(wdt, this); }
    else {
      if (this.state === 'countdown' && this.stateT >= 1.0) { this.state = 'fight'; this.stateT = 0; this.banner('SLAP!', 0.6); this.audio.play('count', 2); }
      this.pin.light = this.pin.heavyDown = this.pin.dash = this.pin.jump = this.pin.astral = false;
    }
    const fdt = (f) => (this.slow && this.slow.except === f && f.phase > 0) ? dt * 0.85 : (this.slow && this.slow.except === f ? dt * 0.8 : wdt);
    this.player.update(fdt(this.player), pIn, { arena: this.arena, foe: this.bot, game: this });
    this.bot.update(fdt(this.bot), bIn, { arena: this.arena, foe: this.player, game: this });
    this.separate(this.player, this.bot);

    for (const [i, f] of [[0, this.player], [1, this.bot]]) {
      if (!f.out && (f.pos.y < -24 || Math.hypot(f.pos.x, f.pos.z) > 90)) {
        f.out = true;
        if (this.state === 'fight') this.endRound(1 - i, 'RING OUT!');
      }
    }
    if (this.state === 'fight') {
      if (this.player.ko) this.endRound(1, 'K.O.!');
      else if (this.bot.ko) this.endRound(0, 'K.O.!');
      this.timer -= wdt;
      if (this.timer <= 0 && this.state === 'fight') {
        const a = this.player.hp, b = this.bot.hp;
        this.endRound(a > b ? 0 : b > a ? 1 : -1, 'TIME!');
      }
    }
    if (this.state === 'roundEnd' && this.stateT > 2.6) {
      if (this.wins[0] >= 2 || this.wins[1] >= 2) this.endMatch();
      else { this.round++; this.startRound(); }
    }
  }

  separate(a, b) {
    if (a.out || b.out) return;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), min = PHYS.radius * 2;
    if (d < min && Math.abs(a.pos.y - b.pos.y) < 1.8) {
      const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0, push = (min - d) / 2;
      a.pos.x -= nx * push; a.pos.z -= nz * push; b.pos.x += nx * push; b.pos.z += nz * push;
    }
  }

  // ------------------------------------------------------------ camera & render
  updateCamera(dt, s) {
    const c = this.cam, p = this.player, b = this.bot;
    if (this.state === 'menu' || this.state === 'over') {
      c.yaw += dt * 0.12;
      c.focus.set(0, 1.2, 0);
      const dist = isTouch && innerWidth < innerHeight ? 22 : 15;
      this.camera.position.set(-Math.sin(c.yaw) * dist, 6.5 + Math.sin(this.now * 0.2) * 1.5, -Math.cos(c.yaw) * dist);
      this.camera.lookAt(c.focus);
      return;
    }
    const pc = p.chest();
    const live = this.state !== 'paused';
    if (this.lockOn && !b.out) {
      const want = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
      if (live) c.lookOff = clamp(c.lookOff - s.lookX, -1.0, 1.0);
      c.lookOff *= Math.exp(-dt * 0.8);
      c.yaw = lerpAngle(c.yaw, want + c.lookOff, 1 - Math.exp(-dt * 6));
    } else if (live) c.yaw -= s.lookX;
    if (live) c.pitch = clamp(c.pitch + s.lookY, -0.15, 1.15);
    const d = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    const focus = pc.clone();
    if (this.lockOn && !b.out) focus.lerp(b.chest(), 0.28);
    focus.y = Math.max(focus.y, -7);
    c.focus.lerp(focus, 1 - Math.exp(-dt * 10));
    const dist = (isTouch && innerWidth < innerHeight ? 7.8 : 6.4) + (this.lockOn ? clamp(d - 3, 0, 10) * 0.33 : 0);
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
    const side = 1.75; // over-the-shoulder, so the player never hides the bot
    const want = new THREE.Vector3(c.focus.x - fx * Math.cos(c.pitch) * dist + rx * side, c.focus.y + Math.sin(c.pitch) * dist + 0.9, c.focus.z - fz * Math.cos(c.pitch) * dist + rz * side);
    c.pos.lerp(want, 1 - Math.exp(-dt * 12));
    const sh = this.fx.shakeAmt * 0.35;
    this.camera.position.copy(c.pos).add(new THREE.Vector3((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh));
    this.camera.lookAt(c.focus.x + rx * side * 0.3 + fx * 1.5, c.focus.y + 0.1, c.focus.z + rz * side * 0.3 + fz * 1.5);
  }

  render(dt, s) {
    const t = performance.now() / 1000;
    U.uTime.value = t;
    const at = this.audio.now();
    U.uBeat.value = Math.exp(-((at % BEAT + BEAT) % BEAT) * 7);
    this.trip = Math.max(0, this.trip - dt * 1.2);
    const phase = (this.slow && this.slow.except) ? 1 : 0;
    this.postMat.uniforms.uPhase.value += (phase - this.postMat.uniforms.uPhase.value) * Math.min(1, dt * 8);
    U.uTrip.value = this.trip;
    this.postMat.uniforms.uWarp.value = 0.35 + this.trip * 1.6 + this.postMat.uniforms.uPhase.value * 1.5;
    this.postMat.uniforms.uAber.value = 0.0015 + this.trip * 0.006 + this.fx.shakeAmt * 0.01;
    const hurt = this.state === 'fight' ? clamp(1 - this.player.hp / 40, 0, 1) * (0.6 + 0.4 * Math.sin(t * 6)) : 0;
    this.postMat.uniforms.uHurt.value = hurt;

    const animDt = this.state === 'paused' ? 0 : dt * (this.slow ? this.slow.scale : 1) * (this.hitstopT > 0 ? 0.05 : 1);
    this.arena.animate(t);
    for (const f of [this.player, this.bot]) {
      f.animate(Math.max(animDt, 1e-4), t, this.arena, this.camera);
      const a = f.action;
      if (a && (a.type === 'light' || a.type === 'heavy') && !a.hitDone && animDt > 0) {
        const hi = a.side === 1 ? 0 : 1;
        this.fx.trail(f.handWorld(hi), a.type === 'heavy' ? f.cfg.accent : 0xffffff);
      }
      if (a?.type === 'dash' && animDt > 0) this.fx.trail(f.chest(), f.cfg.accent);
      if ((f.phase > 0 || f.empowered > 0) && animDt > 0 && Math.random() < 0.5) this.fx.trail(f.handWorld(Math.random() < 0.5 ? 0 : 1), 0x7ff8ff);
      if (f.out && f.pos.y > -60 && animDt > 0 && Math.random() < 0.6) this.fx.trail(f.chest(), f.cfg.body);
    }
    this.fx.update(this.state === 'paused' ? 0 : dt);
    this.updateCamera(dt, s);
    this.audio.intensity = this.state === 'fight' ? clamp((200 - this.player.hp - this.bot.hp) / 120 + this.trip * 0.3, 0, 1) : 0;
    this.audio.update(this.state === 'fight' || this.state === 'countdown' || this.state === 'roundEnd' || this.state === 'paused');
    if (this.state !== 'menu' && this.state !== 'over') this.updateHUD(dt, at);

    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
  }

  updateHUD(dt, at) {
    const fs = [this.player, this.bot];
    for (let i = 0; i < 2; i++) {
      const f = fs[i], n = i + 1;
      this.hpGhost[i] = f.hp < this.hpGhost[i] ? this.hpGhost[i] - dt * 30 : f.hp;
      this.hpGhost[i] = Math.max(this.hpGhost[i], f.hp);
      $('hp' + n).style.transform = `scaleX(${f.hp / f.maxHp})`;
      $('hpG' + n).style.transform = `scaleX(${this.hpGhost[i] / f.maxHp})`;
      $('st' + n).style.transform = `scaleX(${f.stamina / 100})`;
      $('st' + n).parentElement.classList.toggle('low', f.stamina < 20);
      $('gr' + n).style.transform = `scaleX(${f.groove / 100})`;
      const full = f.groove >= 100;
      $('gr' + n).parentElement.classList.toggle('full', full);
      $('grTag' + n).textContent = full ? (i === 0 ? (isTouch || this.input.touchMode ? 'ASTRAL READY' : 'ASTRAL READY · E') : 'ASTRAL READY') : 'GROOVE';
    }
    $('astralBtn').classList.toggle('ready', this.player.groove >= 100);
    $('timer').textContent = Math.max(0, Math.ceil(this.timer));
    // beat ring: shrinks onto the dot at each eighth-note
    const u = ((at / EIGHTH) % 1 + 1) % 1;
    const ring = document.querySelector('#beat .ring');
    const quarter = Math.round(at / EIGHTH) % 2 === 0;
    ring.style.transform = `scale(${1 + (1 - u) * 0.9})`;
    ring.style.opacity = (quarter ? 0.95 : 0.55) * (0.4 + u * 0.6);
    const off = Math.abs(this.beatOffset()) <= this.beatWindow;
    $('beat').classList.toggle('hit', off);
    $('flow').textContent = this.player.flow >= 2 ? `FLOW ×${this.player.flow}` : '';
    const touchVis = (isTouch || this.input.touchMode) && (this.state === 'fight' || this.state === 'countdown' || this.state === 'roundEnd');
    $('touch').classList.toggle('hidden', !touchVis);
    if (touchVis) document.body.classList.add('touch');
  }

  adaptQuality(dt) {
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc >= 2.5) {
      const fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0; this.fpsFrames = 0;
      if (fps < 42 && this.pr > 0.75 && this.qualityStep < 3) { this.pr = Math.max(0.75, this.pr * 0.8); this.qualityStep++; this.resize(); }
    }
  }
}

try { window.game = new Game(); }
catch (e) {
  console.error(e);
  $('loading').textContent = 'This dimension needs WebGL. Try another browser.';
}

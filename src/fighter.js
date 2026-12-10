import * as THREE from 'three';
import { toonMaterial, outlineMaterial, inked, spiritMaterial } from './materials.js';
import { Noodle } from './noodle.js';
import { LIGHT, AIR, HEAVY, ASTRAL, slapDir, describe, inRange } from './combat.js';

export const PHYS = {
  radius: 0.45, height: 2.3, walk: 6.4, guardWalk: 2.3, chargeWalk: 2.6, accel: 60, airAccel: 15, friction: 42, hitFriction: 7,
  gravity: 28, jump: 10.2, airJump: 10.4, dashSpeed: 16, dashTime: 0.18, dashCost: 20, dashCd: 0.3,
  iframes: 0.15, perfect: 0.11, parryWindow: 0.15, parryCooldown: 0.38,
};

const easeOut = (u) => 1 - (1 - u) * (1 - u);
const easeInOut = (u) => u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

// hand paths in fighter-local space. side=+1 right hand (local -x)
function path(dir, side, big) {
  const X = (v) => -side * v, k = big ? 1.25 : 1;
  switch (dir) {
    case 'sweepL': case 'sweepR':
      return [V(X(1.05 * k), 1.3, -0.3), V(X(0.2), 1.35, 1.25 * k), V(X(-0.95 * k), 1.25, 0.7)];
    case 'lift':
      return [V(X(0.45), 0.55, 0.25), V(X(0.15), 1.4, 1.2 * k), V(X(0.0), 2.5 * (big ? 1.1 : 1), 0.55)];
    case 'spike':
      return [V(X(0.35), 2.7, -0.05), V(X(0.15), 1.8, 1.25 * k), V(X(0.05), 0.6, 0.85)];
    default:
      return [V(X(0.85 * k), 1.6 + (big ? 0.5 : 0), -0.25 * k), V(X(0.35), 1.5, 1.35 * k), V(X(-0.45), 1.25, 0.85)];
  }
}

export class Fighter {
  constructor(scene, cfg) {
    this.cfg = cfg; this.name = cfg.name; this.scene = scene;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.yaw = 0;
    this.maxHp = 100;
    this.build();
    this.reset(new THREE.Vector3(), 0);
  }

  reset(pos, yaw) {
    this.pos.copy(pos); this.vel.set(0, 0, 0); this.yaw = yaw;
    this.hp = this.maxHp; this.stamina = 100; this.staminaDelay = 0; this.groove = 0;
    this.grounded = false; this.ground = null; this.coyote = 0; this.airJumps = 1; this.airDash = 1;
    this.action = null; this.buffer = null; this.guarding = false; this.prevGuard = false;
    this.parryUntil = -1; this.lastParryOpen = -9; this.lastGuardPress = -9;
    this.comboIdx = 0; this.comboWindow = 0; this.iframes = 0; this.dashCd = 0;
    this.phase = 0; this.empowered = 0; this.flow = 0; this.lastFlowT = -9;
    this.out = false; this.ko = false; this.hitFlash = 0; this.parryFlash = 0;
    this.stats = { hits: 0, parries: 0, phases: 0, maxCombo: 0, combo: 0 };
    this.comboCount = 0; this.comboTimer = 0;
    // visual state
    this.walkPhase = 0; this.squash = 0; this.squashV = 0; this.headOff.set(0, 0, 0); this.headVel.set(0, 0, 0);
    this.prevVel.set(0, 0, 0);
    for (let i = 0; i < 2; i++) this.handPos[i].copy(this.restHand(i ? -1 : 1));
    this.antTip?.copy(this.pos).add(V(0, 3, 0)); this.antVel?.set(0, 0, 0);
    this.ghost.visible = false;
    this.syncRoot();
  }

  forward() { return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) }; }
  chest(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + 1.3, this.pos.z); }
  get airborne() { return !this.grounded; }
  get busy() { return !!this.action; }

  // ------------------------------------------------------------ model
  build() {
    const c = this.cfg;
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.bodyMat = toonMaterial({ color: c.body, wobble: 0.02 });
    this.headMat = toonMaterial({ color: c.head, wobble: 0.025 });
    this.handMat = toonMaterial({ color: c.hands, wobble: 0.015 });
    this.limbMat = toonMaterial({ color: c.limbs, wobble: 0.01 });
    const ol = outlineMaterial(0.032);

    const torsoGeo = new THREE.SphereGeometry(0.42, 28, 18); torsoGeo.scale(1, 1.22, 0.88);
    this.torso = inked(torsoGeo, this.bodyMat, 0.035); this.root.add(this.torso);
    // belly swirl
    const swirl = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.03, 8, 24, Math.PI * 1.6), toonMaterial({ color: c.accent, wobble: 0.01 }));
    swirl.position.set(0, -0.05, 0.37); this.torso.add(swirl);

    this.headG = new THREE.Group(); this.root.add(this.headG);
    const headGeo = new THREE.SphereGeometry(0.46, 30, 22); headGeo.scale(1, c.headStretch || 1, 0.95);
    this.headG.add(inked(headGeo, this.headMat, 0.035));
    this.eyes = [];
    const eyeWhite = toonMaterial({ color: 0xffffff, wobble: 0.006 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1a0a28 });
    const eyePos = c.eyes === 3 ? [[-0.17, 0.1], [0.17, 0.1], [0, 0.3]] : [[-0.16, 0.08], [0.16, 0.08]];
    for (const [x, y] of eyePos) {
      const e = new THREE.Group();
      const w = inked(new THREE.SphereGeometry(0.115, 16, 12), eyeWhite, 0.02);
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), pupilMat); p.position.z = 0.085;
      e.add(w, p); e.position.set(x, y, 0.39); e.userData.pupil = p;
      this.headG.add(e); this.eyes.push(e);
    }
    this.mouth = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), new THREE.MeshBasicMaterial({ color: 0x3a0f3f }));
    this.mouth.position.set(0, -0.17, 0.42); this.mouth.scale.set(1.2, 0.35, 0.5); this.headG.add(this.mouth);
    // cheeks
    for (const s of [-1, 1]) {
      const ck = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: c.cheek, transparent: true, opacity: 0.75 }));
      ck.position.set(s * 0.27, -0.08, 0.36); ck.scale.set(1, 0.6, 0.4); this.headG.add(ck);
    }

    this.handPos = [V(0, 0, 0), V(0, 0, 0)];
    this.hands = [];
    const handGeo = new THREE.SphereGeometry(0.2, 18, 12); handGeo.scale(1.0, 1.15, 0.5);
    const thumbGeo = new THREE.SphereGeometry(0.075, 10, 8);
    for (let i = 0; i < 2; i++) {
      const h = inked(handGeo, this.handMat, 0.03);
      const th = inked(thumbGeo, this.handMat, 0.025); th.position.set(i ? -0.17 : 0.17, -0.05, 0.03); h.add(th);
      this.root.add(h); this.hands.push(h);
    }
    this.arms = [0, 1].map(() => new Noodle(this.limbMat, ol, { r0: 0.075, r1: 0.06 }));
    this.legs = [0, 1].map(() => new Noodle(this.limbMat, ol, { r0: 0.08, r1: 0.065 }));
    for (const n of [...this.arms, ...this.legs]) this.root.add(n.group);
    const footGeo = new THREE.SphereGeometry(0.15, 14, 10); footGeo.scale(1.0, 0.6, 1.55);
    this.feet = [0, 1].map(() => { const f = inked(footGeo, this.handMat, 0.03); this.root.add(f); return f; });
    this.footPos = [V(0, 0, 0), V(0, 0, 0)];

    if (c.antenna) {
      this.antenna = new Noodle(this.limbMat, ol, { segs: 8, radial: 6, r0: 0.035, r1: 0.025 });
      this.root.add(this.antenna.group);
      this.antBall = inked(new THREE.IcosahedronGeometry(0.1, 0), toonMaterial({ color: c.accent, wobble: 0.01 }), 0.025);
      this.root.add(this.antBall);
      this.antTip = V(0, 0, 0); this.antVel = V(0, 0, 0);
    }
    if (c.halo) {
      this.halo = new THREE.Group();
      const hm = toonMaterial({ color: c.accent, wobble: 0.01, iri: 0.5 });
      for (let i = 0; i < 6; i++) {
        const o = inked(new THREE.OctahedronGeometry(0.075, 0), hm, 0.02);
        const a = i / 6 * Math.PI * 2; o.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
        this.halo.add(o);
      }
      this.halo.position.y = 0.62; this.headG.add(this.halo);
    }
    this.headOff = V(0, 0, 0); this.headVel = V(0, 0, 0); this.prevVel = V(0, 0, 0);

    // contact shadow
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ color: 0x2a0a40, transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.shadow.rotation.x = -Math.PI / 2; this.scene.add(this.shadow);

    // the astral hand
    const ghostGeo = new THREE.SphereGeometry(1, 24, 16); ghostGeo.scale(1.0, 1.2, 0.45);
    this.ghost = new THREE.Group();
    const gm = spiritMaterial(0.7);
    this.ghost.add(new THREE.Mesh(ghostGeo, gm));
    for (let i = 0; i < 4; i++) {
      const fg = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.9, 6, 10), gm);
      fg.position.set(-0.6 + i * 0.4, 1.25 + (i === 1 || i === 2 ? 0.15 : 0), 0); this.ghost.add(fg);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.7, 6, 10), gm); thumb.position.set(1.05, 0.1, 0); thumb.rotation.z = -0.9; this.ghost.add(thumb);
    this.ghost.visible = false; this.scene.add(this.ghost);
  }

  restHand(side) {
    const X = (v) => -side * v;
    return V(X(0.46), 1.38, 0.38);
  }

  // ------------------------------------------------------------ simulation
  update(dt, inp, ctx) {
    const { game } = ctx;
    const now = game.now;
    if (this.out) { this.vel.y -= PHYS.gravity * dt; this.pos.addScaledVector(this.vel, dt); return; }
    this.iframes = Math.max(0, this.iframes - dt);
    this.dashCd -= dt; this.phase = Math.max(0, this.phase - dt); this.empowered = Math.max(0, this.empowered - dt);
    this.staminaDelay -= dt;
    if (this.staminaDelay <= 0) this.stamina = Math.min(100, this.stamina + 28 * dt);
    this.comboWindow -= dt; if (this.comboWindow <= 0) this.comboIdx = 0;
    this.comboTimer -= dt; if (this.comboTimer <= 0) this.comboCount = 0;
    if (this.flow && now - this.lastFlowT > 1.4) this.flow = 0;
    this.coyote -= dt;

    // guard edge -> parry window (anti-mash cooldown)
    const guardDown = inp.guard && !this.prevGuard; this.prevGuard = inp.guard;
    if (guardDown) {
      this.lastGuardPress = now;
      if (now - this.lastParryOpen >= PHYS.parryCooldown) { this.parryUntil = now + PHYS.parryWindow; this.lastParryOpen = now; }
    }

    // input buffer (rhythm judged at the moment of the press)
    const press = (k) => { this.buffer = { k, t: 0, mx: inp.mx, mz: inp.mz, beat: game.beatOffset() }; };
    if (inp.light) press('light');
    if (inp.heavyDown) press('heavy');
    if (inp.dash) press('dash');
    if (inp.jump) press('jump');
    if (inp.astral) press('astral');
    if (guardDown && this.action?.type === 'charge') press('feint');
    if (this.buffer) { this.buffer.t += dt; if (this.buffer.t > 0.18) this.buffer = null; }

    if (this.action) this.tickAction(dt, inp, ctx);
    if (this.buffer && !this.ko && this.tryStart(this.buffer, inp, ctx)) this.buffer = null;

    this.guarding = !!inp.guard && !this.action && this.grounded && !this.ko;
    this.physics(dt, inp, ctx);
    this.face(dt, inp, ctx);
  }

  canCancel(k) {
    const a = this.action;
    if (!a) return true;
    if (a.type === 'light') {
      const b = a.air ? AIR : LIGHT[a.i];
      if (a.t < b.startup + b.active) return false;
      if (k === 'light') return !a.air && a.i < 2;
      if (k === 'dash' || k === 'jump' || k === 'astral') return a.connected;
      return false;
    }
    if (a.type === 'charge') return k === 'dash' || k === 'feint';
    if (a.type === 'tech') return a.t > 0.1 && k !== 'astral';
    return false;
  }

  tryStart(b, inp, ctx) {
    const { game, foe } = ctx;
    const k = b.k;
    if (!this.canCancel(k)) return false;
    const f = this.forward();
    switch (k) {
      case 'jump': {
        if (this.grounded || this.coyote > 0) { this.vel.y = PHYS.jump; this.leaveGround(); game.sfx('jump', this); }
        else if (this.airJumps > 0) { this.airJumps--; this.vel.y = PHYS.airJump; game.sfx('jump2', this); game.fx.puff(this.pos, this.cfg.accent); }
        else return false;
        if (this.action?.type === 'light') this.action = null;
        this.squashV -= 6;
        return true;
      }
      case 'dash': {
        if (this.dashCd > 0 || this.stamina < 8) return false;
        if (!this.grounded && this.airDash <= 0) return false;
        if (this.action?.type === 'charge') game.popup('FEINT', this, 'small');
        let dx = b.mx, dz = b.mz; const m = Math.hypot(dx, dz);
        if (m < 0.3) { dx = -f.x; dz = -f.z; } else { dx /= m; dz /= m; }
        if (!this.grounded) this.airDash--;
        this.spendStamina(PHYS.dashCost);
        this.action = { type: 'dash', t: 0, dx, dz, air: !this.grounded };
        this.iframes = PHYS.iframes; this.dashCd = PHYS.dashCd;
        game.sfx('dash', this);
        return true;
      }
      case 'feint': {
        this.action = null; this.spendStamina(10); game.popup('FEINT', this, 'small'); game.sfx('feint', this);
        return true;
      }
      case 'light': {
        const air = !this.grounded;
        let i = this.action?.type === 'light' ? this.action.i + 1 : (this.comboWindow > 0 ? this.comboIdx : 0);
        if (i > 2) i = 0;
        const dir = slapDir(f, b.mx, b.mz, air);
        const side = dir === 'sweepR' ? -1 : dir === 'sweepL' ? 1 : (i % 2 === 0 ? 1 : -1);
        this.action = { type: 'light', t: 0, i: air ? 0 : i, air, dir, side, connected: false, hitDone: false, onBeat: this.judgeBeat(b.beat, game) };
        game.sfx('whoosh', this, air ? 0.8 : (i === 2 ? 0.7 : 1));
        return true;
      }
      case 'heavy': {
        if (this.action) return false;
        this.action = { type: 'charge', t: 0, released: false };
        return true;
      }
      case 'astral': {
        if (this.groove < 100) return false;
        this.groove = 0;
        this.action = { type: 'astral', t: 0, hitDone: false, connected: false, onBeat: this.judgeBeat(b.beat, game) };
        this.vel.x *= 0.2; this.vel.z *= 0.2;
        game.onAstral(this);
        return true;
      }
    }
    return false;
  }

  judgeBeat(off, game) {
    const on = Math.abs(off) <= game.beatWindow;
    if (on) { this.flow = (game.now - this.lastFlowT < 1.4) ? Math.min(4, this.flow + 1) : 1; this.lastFlowT = game.now; }
    else this.flow = 0;
    return on;
  }

  spendStamina(n) { this.stamina = Math.max(0, this.stamina - n); this.staminaDelay = 0.6; }

  tickAction(dt, inp, ctx) {
    const { game, foe } = ctx;
    const a = this.action;
    a.t += dt;
    const f = this.forward();
    switch (a.type) {
      case 'light': {
        const b = a.air ? AIR : LIGHT[a.i];
        if (!a.lunged && a.t >= b.startup && this.grounded) { a.lunged = true; this.vel.x += f.x * b.lunge; this.vel.z += f.z * b.lunge; }
        if (!a.hitDone && a.t >= b.startup && a.t <= b.startup + b.active) this.checkHit(ctx);
        if (a.t >= b.startup + b.active + b.recovery) {
          this.action = null; this.comboIdx = a.air ? 0 : (a.i + 1) % 3; this.comboWindow = a.i < 2 ? 0.3 : 0;
        }
        break;
      }
      case 'charge': {
        if (!inp.heavy) a.released = true;
        const charge = clamp((a.t - HEAVY.minCharge) / (HEAVY.fullCharge - HEAVY.minCharge), 0, 1);
        if (charge >= 1 && !a.full) { a.full = true; game.sfx('full', this); game.fx.ring(this.chest(_v), this.cfg.accent, 1.6); }
        if ((a.released && a.t >= HEAVY.minCharge) || a.t >= HEAVY.maxHold) {
          this.spendStamina(12);
          const dir = slapDir(f, inp.mx, inp.mz, !this.grounded);
          this.action = { type: 'heavy', t: 0, charge, dir: dir === 'spike' ? 'spike' : dir, side: 1, hitDone: false, connected: false,
            armor: charge >= 1, onBeat: this.judgeBeat(game.beatOffset(), game), lunged: false };
          game.sfx('whoosh', this, 0.5);
          game.notify('heavyRelease', { attacker: this, t: a.t });
        }
        break;
      }
      case 'heavy': {
        const H = HEAVY;
        if (!a.lunged && a.t >= H.swing && this.grounded) {
          a.lunged = true; const l = H.lunge[0] + (H.lunge[1] - H.lunge[0]) * a.charge;
          this.vel.x += f.x * l; this.vel.z += f.z * l;
        }
        if (!a.hitDone && a.t >= H.swing && a.t <= H.swing + H.active) this.checkHit(ctx);
        if (a.t >= H.swing + H.active + H.recovery) this.action = null;
        break;
      }
      case 'astral': {
        if (!a.hitDone && a.t >= ASTRAL.startup && a.t <= ASTRAL.startup + ASTRAL.active) this.checkHit(ctx);
        if (a.t >= ASTRAL.startup + ASTRAL.active + ASTRAL.recovery) this.action = null;
        break;
      }
      case 'dash': {
        if (a.t >= PHYS.dashTime) { this.action = null; this.vel.x *= 0.38; this.vel.z *= 0.38; }
        break;
      }
      case 'hitstun': {
        if (a.t >= a.dur) this.action = null;
        break;
      }
      case 'stagger': case 'down': case 'tech': case 'block': case 'climb': {
        if (a.t >= a.dur) this.action = null;
        break;
      }
    }
  }

  checkHit(ctx) {
    const { foe, game } = ctx;
    const mv = describe(this);
    if (!mv || foe.out) return;
    if (!inRange(this, foe, mv)) return;
    this.action.hitDone = true;
    game.resolveHit(this, foe, mv);
  }

  leaveGround() { this.grounded = false; this.ground = null; this.coyote = 0; }

  physics(dt, inp, ctx) {
    const { arena } = ctx;
    const a = this.action, v = this.vel, P = PHYS;
    let mx = inp.mx, mz = inp.mz, maxSpeed = P.walk, control = true;
    if (this.ko) { mx = mz = 0; }
    if (a) {
      switch (a.type) {
        case 'light': case 'heavy': case 'astral': case 'stagger': case 'down': case 'block': case 'climb': mx = mz = 0; break;
        case 'charge': maxSpeed = P.chargeWalk; break;
        case 'tech': maxSpeed = 7; break;
        case 'dash': control = false; break;
        case 'hitstun': control = false; break;
      }
    }
    if (this.guarding) maxSpeed = P.guardWalk;

    if (a?.type === 'dash') {
      const sp = P.dashSpeed * (a.air ? 0.9 : 1);
      v.x = a.dx * sp; v.z = a.dz * sp;
      if (a.air) v.y = Math.max(v.y * 0.5, 0.6);
    } else if (a?.type === 'hitstun' || this.ko) {
      // directional influence: a little steering while flying
      v.x += mx * 9 * dt; v.z += mz * 9 * dt;
      if (this.grounded) { const s = Math.hypot(v.x, v.z), ns = Math.max(0, s - P.hitFriction * dt); if (s > 0) { v.x *= ns / s; v.z *= ns / s; } }
    } else if (this.grounded) {
      const tx = mx * maxSpeed, tz = mz * maxSpeed;
      const hasIn = Math.hypot(mx, mz) > 0.05;
      const rate = (hasIn ? P.accel : P.friction) * dt;
      const dx = tx - v.x, dz = tz - v.z, d = Math.hypot(dx, dz);
      if (d <= rate) { v.x = tx; v.z = tz; } else { v.x += dx / d * rate; v.z += dz / d * rate; }
    } else if (control) {
      const s0 = Math.hypot(v.x, v.z);
      v.x += mx * P.airAccel * dt; v.z += mz * P.airAccel * dt;
      const s1 = Math.hypot(v.x, v.z), lim = Math.max(maxSpeed, s0);
      if (s1 > lim) { v.x *= lim / s1; v.z *= lim / s1; }
      v.x *= 1 - 0.35 * dt; v.z *= 1 - 0.35 * dt;
    }

    // gravity
    if (!this.grounded) {
      let g = P.gravity;
      if (a?.type === 'dash' && a.air) g *= 0.15;
      if (a?.type === 'astral' && a.t < ASTRAL.startup + ASTRAL.active) g *= 0.1;
      if (a?.type === 'hitstun' && !this.ko) g *= 0.68;
      v.y -= g * dt;
      if (v.y < -40) v.y = -40;
    }

    // ride moving platforms
    if (this.grounded && this.ground) this.yaw += this.ground.carry(this.pos);

    const prevY = this.pos.y;
    this.pos.addScaledVector(v, dt);

    // stay on / walk off the ground we stand on
    if (this.grounded) {
      const p = this.ground;
      if (v.y > 0.01) this.leaveGround();
      else if (!p || p.inside(this.pos.x, this.pos.z) < 0) { this.leaveGround(); this.coyote = 0.08; }
      else { this.pos.y = p.top; v.y = 0; }
    }
    // landing is resolved before side pushes, so a fast fall onto a top never gets shoved sideways
    if (!this.grounded && v.y <= 0) {
      let best = null;
      for (const p of arena.platforms) {
        if (p.inside(this.pos.x, this.pos.z) >= 0 && prevY >= p.top - 0.35 && this.pos.y <= p.top + 0.001 && (!best || p.top > best.top)) best = p;
      }
      if (best) this.land(best, ctx);
    }
    // head bump & sides
    for (const p of arena.platforms) {
      if (p === this.ground) continue;
      const bottom = p.top - p.thick;
      if (p.inside(this.pos.x, this.pos.z) > 0 && prevY + 1.9 <= bottom + 0.1 && this.pos.y + 1.9 > bottom) {
        this.pos.y = bottom - 1.9; if (v.y > 0) v.y = 0; continue;
      }
      if (this.pos.y < p.top - 0.12 && this.pos.y + 1.9 > bottom && !(prevY >= p.top - 0.35 && p.inside(this.pos.x, this.pos.z) >= 0)) p.pushOut(this.pos, P.radius, v);
    }
    // ledge mantle: a falling body within arm's reach of a lip pulls itself up
    if (!this.grounded && !this.ko && v.y < 3 && a?.type !== 'hitstun' && a?.type !== 'astral') {
      for (const p of arena.platforms) {
        const ins = p.inside(this.pos.x, this.pos.z);
        if (ins > -0.8 && ins < 0.8 && this.pos.y < p.top && this.pos.y > p.top - 1.3) {
          const [cx, cz] = p.closest(this.pos.x, this.pos.z, 0.4);
          this.pos.set(cx, p.top, cz); v.set(0, 0, 0);
          this.grounded = true; this.ground = p; this.airJumps = 1; this.airDash = 1;
          this.action = { type: 'climb', t: 0, dur: 0.22 };
          this.squashV += 5;
          ctx.game.sfx('tech', this);
          break;
        }
      }
    }
  }

  land(p, ctx) {
    const { game } = ctx;
    const impact = -this.vel.y;
    this.pos.y = p.top; this.grounded = true; this.ground = p; this.airJumps = 1; this.airDash = 1;
    this.squashV += Math.min(impact, 20) * 0.5;
    if (impact > 4) game.fx.puff(this.pos, 0xffffff, 6);
    const a = this.action;
    if (a?.type === 'hitstun' && impact > 5 && a.dur - a.t > 0.06) {
      if (game.now - this.lastGuardPress < 0.25) {
        // tech: instantly recover with a roll
        this.action = { type: 'tech', t: 0, dur: 0.2 };
        this.iframes = 0.3; this.groove = Math.min(100, this.groove + 6);
        game.popup('TECH!', this, 'good'); game.sfx('tech', this);
      } else {
        this.action = { type: 'down', t: 0, dur: 0.42 };
        this.vel.x *= 0.4; this.vel.z *= 0.4;
        game.sfx('thud', this);
      }
      this.vel.y = 0;
    } else this.vel.y = 0;
  }

  face(dt, inp, ctx) {
    const { foe } = ctx;
    const a = this.action;
    let target = null, rate = 14;
    const dxF = foe.pos.x - this.pos.x, dzF = foe.pos.z - this.pos.z, dF = Math.hypot(dxF, dzF);
    const toFoe = Math.atan2(dxF, dzF);
    if (a) {
      if (a.type === 'light' || a.type === 'heavy' || a.type === 'astral') {
        const st = a.type === 'light' ? (a.air ? AIR : LIGHT[a.i]).startup : a.type === 'heavy' ? HEAVY.swing : ASTRAL.startup;
        if (a.t < st && dF < 5 && !foe.out) { target = toFoe; rate = 16; }
      } else if (a.type === 'charge') { target = (inp.lock || dF < 5) ? toFoe : (Math.hypot(inp.mx, inp.mz) > 0.1 ? Math.atan2(inp.mx, inp.mz) : null); rate = 6; }
      else if (a.type === 'tech') target = toFoe;
    } else {
      if (inp.lock && !foe.out) target = toFoe;
      else if (Math.hypot(inp.mx, inp.mz) > 0.1) target = Math.atan2(inp.mx, inp.mz);
      if (this.guarding && !foe.out && dF < 6) target = toFoe;
    }
    if (target !== null) {
      const d = angDiff(this.yaw, target);
      this.yaw += clamp(d, -rate * dt, rate * dt);
    }
  }

  // ------------------------------------------------------------ hit reactions (called by game)
  takeHit(kb, stun) {
    this.action = { type: 'hitstun', t: 0, dur: stun };
    this.vel.copy(kb);
    if (kb.y > 0.5) { this.leaveGround(); this.pos.y += 0.02; }
    this.buffer = null; this.guarding = false;
    this.hitFlash = 1;
  }
  stagger(dur, push, f) {
    this.action = { type: 'stagger', t: 0, dur };
    this.vel.x = f.x * push; this.vel.z = f.z * push;
    this.buffer = null;
  }
  inAttack() {
    const a = this.action; if (!a) return false;
    return a.type === 'light' || a.type === 'heavy' || a.type === 'charge' || a.type === 'astral';
  }

  // ------------------------------------------------------------ visuals
  syncRoot() {
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }

  animate(dt, time, arena, cam) {
    if (this.out && this.pos.y < -60) { this.root.visible = false; this.shadow.visible = false; this.ghost.visible = false; return; }
    this.root.visible = true;
    this.syncRoot();
    const a = this.action;
    const f = this.forward();
    // local velocity
    const lvx = this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw);
    const lvz = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
    const speed = Math.hypot(this.vel.x, this.vel.z);

    // squash spring
    this.squashV += (-this.squash * 220 - this.squashV * 14) * dt;
    this.squash += this.squashV * dt;
    const sq = clamp(this.squash * 0.03, -0.25, 0.3);

    // head jelly spring (driven by acceleration)
    const ax = (this.vel.x - this.prevVel.x) / Math.max(dt, 1e-3), ay = (this.vel.y - this.prevVel.y) / Math.max(dt, 1e-3), az = (this.vel.z - this.prevVel.z) / Math.max(dt, 1e-3);
    this.prevVel.copy(this.vel);
    const lax = ax * Math.cos(this.yaw) - az * Math.sin(this.yaw), laz = ax * Math.sin(this.yaw) + az * Math.cos(this.yaw);
    this.headVel.x += (-this.headOff.x * 260 - this.headVel.x * 9 - clamp(lax, -200, 200) * 0.12) * dt;
    this.headVel.y += (-this.headOff.y * 260 - this.headVel.y * 9 - clamp(ay, -200, 200) * 0.05) * dt;
    this.headVel.z += (-this.headOff.z * 260 - this.headVel.z * 9 - clamp(laz, -200, 200) * 0.12) * dt;
    this.headOff.addScaledVector(this.headVel, dt);
    this.headOff.clampLength(0, 0.35);

    // body
    if (this.grounded && speed > 0.5 && (!a || a.type === 'charge' || a.type === 'tech')) this.walkPhase += dt * (4 + speed * 1.25);
    const bob = this.grounded ? Math.abs(Math.sin(this.walkPhase)) * 0.06 * Math.min(1, speed / 4) : 0;
    const breathe = Math.sin(time * 2.4) * 0.015;
    let lean = clamp(lvz * 0.035, -0.25, 0.3), tilt = clamp(-lvx * 0.03, -0.25, 0.25);
    let crouch = 0;
    if (a?.type === 'charge') { lean = -0.25 - Math.min(a.t, 1) * 0.15; crouch = 0.08; }
    if (a?.type === 'heavy') lean = a.t < 0.2 ? 0.35 : 0.2;
    if (a?.type === 'stagger') { lean = -0.2 + Math.sin(a.t * 18) * 0.12; tilt = Math.sin(a.t * 11) * 0.25; }
    if (a?.type === 'down') { lean = -1.25; crouch = 0.55; }
    if (a?.type === 'hitstun') { lean = -0.4; tilt = Math.sin(time * 20) * 0.2; }
    if (this.guarding) { crouch = 0.1; lean = 0.12; }
    const torsoY = 1.28 + bob + breathe - crouch - sq * 0.4;
    this.torso.position.set(0, torsoY, 0);
    this.torso.rotation.set(lean, 0, tilt);
    this.torso.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
    const headBase = V(0, torsoY + 0.78 - sq * 0.2, 0);
    if (a?.type === 'down') headBase.set(0, 0.5, -0.7);
    this.headG.position.copy(headBase).add(this.headOff);
    this.headG.rotation.set(lean * 0.6 + this.headOff.z * 0.8, 0, tilt * 0.6 - this.headOff.x * 0.8);
    if (a?.type === 'stagger') this.headG.rotation.y = Math.sin(a.t * 14) * 0.5;
    else this.headG.rotation.y = 0;
    if (this.halo) { this.halo.rotation.y = time * 1.8; this.halo.position.y = 0.62 + Math.sin(time * 3) * 0.04; }

    // face
    const blink = (Math.sin(time * 0.9 + this.cfg.seed) > 0.985) ? 0.1 : 1;
    const hurt = a?.type === 'hitstun' || a?.type === 'stagger' || a?.type === 'down' || this.ko;
    for (const e of this.eyes) { e.scale.set(1, hurt ? 0.25 : blink, 1); e.userData.pupil.position.x = Math.sin(time * 0.7 + this.cfg.seed) * 0.02; }
    const attacking = a && (a.type === 'light' || a.type === 'heavy' || a.type === 'astral' || a.type === 'charge');
    const mo = hurt ? 1.6 : attacking ? 1.1 : 0.35;
    this.mouth.scale.y += (mo * (hurt ? 1 : 0.6) - this.mouth.scale.y) * Math.min(1, dt * 18);
    this.mouth.scale.x = hurt ? 0.9 : 1.2;

    // hands
    const shoulderY = torsoY + 0.25;
    const targets = [this.restHand(1), this.restHand(-1)];
    const idleBob = Math.sin(time * 3.2) * 0.05;
    targets[0].y += idleBob; targets[1].y -= idleBob;
    let snap = 18;
    if (a && a.type !== 'block') {
      if (a.type === 'light' || a.type === 'heavy') {
        const b = a.type === 'light' ? (a.air ? AIR : LIGHT[a.i]) : null;
        const st = b ? b.startup : HEAVY.swing, ac = b ? b.active : HEAVY.active, rc = b ? b.recovery : HEAVY.recovery;
        const big = a.type === 'heavy' || (b && a.i === 2);
        const hi = a.side === 1 ? 0 : 1;
        const [w, m, e] = path(a.dir, a.side, big);
        let p;
        if (a.type === 'heavy') {
          if (a.t < st + ac) { const u = clamp(a.t / (st + ac), 0, 1); p = this.bez(w, m, e, easeOut(u)); }
          else p = e.clone().lerp(targets[hi], easeInOut(clamp((a.t - st - ac) / rc, 0, 1)));
        } else if (a.t < st) p = targets[hi].clone().lerp(w, easeOut(a.t / st));
        else if (a.t < st + ac) p = this.bez(w, m, e, easeOut((a.t - st) / ac));
        else p = e.clone().lerp(targets[hi], easeInOut(clamp((a.t - st - ac) / rc, 0, 1)));
        targets[hi] = p; snap = 70;
        targets[1 - hi].set(targets[1 - hi].x * 0.7, 1.5, 0.45);
      } else if (a.type === 'charge') {
        const [w] = path('push', 1, true);
        const tr = Math.min(a.t, 1) * 0.06;
        targets[0] = w.clone().add(V(Math.sin(time * 60) * tr, Math.cos(time * 53) * tr, 0)).add(V(0, 0, -Math.min(a.t, 0.9) * 0.4));
        targets[1].set(-0.4, 1.55, 0.6);
        snap = 30;
      } else if (a.type === 'astral') {
        const u = clamp(a.t / ASTRAL.startup, 0, 1);
        const push = a.t > ASTRAL.startup ? clamp((a.t - ASTRAL.startup) / 0.1, 0, 1) : 0;
        targets[0].set(-0.12, 1.9 + u * 0.3 - push * 0.4, 0.2 + push * 0.9);
        targets[1].set(0.12, 1.9 + u * 0.3 - push * 0.4, 0.2 + push * 0.9);
        snap = 30;
      } else if (a.type === 'dash') {
        targets[0].set(-0.55, 1.35, -0.6); targets[1].set(0.55, 1.35, -0.6);
      } else if (a.type === 'stagger' || a.type === 'hitstun' || a.type === 'down') {
        const k = a.type === 'down' ? 0.3 : 1;
        targets[0].set(-0.7, 1.7 + Math.sin(time * 17) * 0.35 * k, Math.cos(time * 13) * 0.3 - lvz * 0.04);
        targets[1].set(0.7, 1.7 + Math.cos(time * 15) * 0.35 * k, Math.sin(time * 11) * 0.3 - lvz * 0.04);
        if (a.type === 'down') { targets[0].set(-0.6, 0.35, -0.3); targets[1].set(0.6, 0.35, -0.1); }
      }
    } else if (this.guarding || a?.type === 'block') {
      targets[0].set(-0.17, 1.82, 0.5); targets[1].set(0.17, 1.82, 0.52);
      snap = 30;
    } else if (!this.grounded) {
      targets[0].set(-0.62, 1.85, 0.1); targets[1].set(0.62, 1.85, 0.1);
    }
    const k = 1 - Math.exp(-dt * snap);
    for (let i = 0; i < 2; i++) {
      const prev = _v3.copy(this.handPos[i]);
      this.handPos[i].lerp(targets[i], k);
      const h = this.hands[i];
      h.position.copy(this.handPos[i]);
      // palm faces the direction of travel when swinging, else forward
      const mv = _v2.copy(this.handPos[i]).sub(prev);
      const sh = V(i === 0 ? -0.34 : 0.34, shoulderY, 0);
      if (mv.lengthSq() > 0.0004) { _m.lookAt(V(0, 0, 0), mv, V(0, 1, 0)); h.quaternion.setFromRotationMatrix(_m); }
      else { _m.lookAt(sh, this.handPos[i], V(0, 1, 0)); _q.setFromRotationMatrix(_m); h.quaternion.slerp(_q, k); }
      const hs = (a?.type === 'charge' && i === 0) ? 1 + Math.min(a.t, 1) * 0.5 : (a?.type === 'heavy' && i === 0 ? 1.3 : 1);
      h.scale.setScalar(hs);
      // rubber-hose arm with a soft elbow
      const mid = _v.copy(sh).add(this.handPos[i]).multiplyScalar(0.5);
      const len = sh.distanceTo(this.handPos[i]);
      const bend = Math.max(0, 0.95 - len) * 0.45 + 0.08;
      mid.x += (i === 0 ? -1 : 1) * bend; mid.y -= bend * 0.8;
      this.arms[i].update(sh, mid, this.handPos[i]);
    }

    // legs
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1, X = -side;
      const hip = V(X * 0.17, torsoY - 0.38, 0);
      let foot;
      if (a?.type === 'down') foot = V(X * 0.3, 0.15, 0.6 + i * 0.1);
      else if (this.grounded) {
        const ph = this.walkPhase + (i ? Math.PI : 0);
        const amt = Math.min(1, speed / 4);
        const dirx = speed > 0.3 ? lvx / speed : 0, dirz = speed > 0.3 ? lvz / speed : 1;
        const stride = Math.sin(ph) * 0.42 * amt;
        foot = V(X * 0.2 + dirx * stride, 0.08 + Math.max(0, Math.cos(ph)) * 0.25 * amt, dirz * stride + (this.guarding ? (i ? -0.25 : 0.2) : 0));
        if (a?.type === 'charge') foot.z += i ? -0.35 : 0.25;
      } else {
        const fl = a?.type === 'hitstun' ? Math.sin(time * 18 + i * 2) * 0.3 : 0;
        foot = V(X * 0.26, 0.42 + fl + (i ? 0.1 : 0), 0.15 - lvz * 0.015 + fl * 0.5);
      }
      this.footPos[i].lerp(foot, 1 - Math.exp(-dt * 30));
      const knee = _v.copy(hip).add(this.footPos[i]).multiplyScalar(0.5);
      knee.z += 0.18; knee.x += X * 0.05;
      this.legs[i].update(hip, knee, this.footPos[i]);
      this.feet[i].position.copy(this.footPos[i]).add(V(0, 0.04, 0.07));
    }

    // antenna (spring)
    if (this.antenna) {
      const base = V(0, 0.42, -0.05).applyEuler(this.headG.rotation).add(this.headG.position);
      const baseW = base.clone().applyMatrix4(this.root.matrixWorld);
      const rest = baseW.clone().add(V(-f.x * 0.25, 0.55, -f.z * 0.25));
      this.antVel.addScaledVector(_v.copy(rest).sub(this.antTip), 120 * dt);
      this.antVel.multiplyScalar(Math.exp(-dt * 6));
      this.antTip.addScaledVector(this.antVel, dt);
      if (this.antTip.distanceTo(baseW) > 1.2) this.antTip.copy(rest);
      this.root.updateMatrixWorld();
      const tipL = this.root.worldToLocal(this.antTip.clone());
      const ctrl = base.clone().add(V(0, 0.3, 0));
      this.antenna.update(base, ctrl, tipL);
      this.antBall.position.copy(tipL); this.antBall.rotation.y = time * 2;
    }

    // flashes
    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
    this.parryFlash = Math.max(0, this.parryFlash - dt * 3);
    const charge = a?.type === 'charge' ? clamp((a.t - HEAVY.minCharge) / (HEAVY.fullCharge - HEAVY.minCharge), 0, 1) : 0;
    const full = charge >= 1 ? (Math.sin(time * 30) > 0 ? 0.6 : 0.3) : charge * 0.4;
    for (const m of [this.bodyMat, this.headMat]) {
      m.uniforms.uFlash.value = Math.max(this.hitFlash, this.parryFlash * 0.7);
      m.uniforms.uFlashColor.value.set(this.parryFlash > this.hitFlash ? 0x7ff8ff : 0xffffff);
      m.uniforms.uIri.value = this.phase > 0 || this.empowered > 0 ? 0.8 : (this.groove >= 100 ? 0.35 + Math.sin(time * 6) * 0.2 : 0);
    }
    this.handMat.uniforms.uFlash.value = Math.max(full, this.hitFlash * 0.5);
    this.handMat.uniforms.uFlashColor.value.set(charge >= 1 ? 0xfffbd0 : 0xff7fd0);
    this.handMat.uniforms.uIri.value = this.empowered > 0 ? 0.9 : 0;

    // shadow on the ground beneath
    const g = arena.groundBelow(this.pos.x, this.pos.z, this.pos.y + 0.05);
    if (g) {
      this.shadow.visible = true;
      const h = this.pos.y - g.top;
      this.shadow.position.set(this.pos.x, g.top + 0.03, this.pos.z);
      const s = Math.max(0.35, 1 - h * 0.08);
      this.shadow.scale.setScalar(s);
      this.shadow.material.opacity = 0.38 * s;
    } else this.shadow.visible = false;

    // astral ghost hand
    if (a?.type === 'astral') {
      this.ghost.visible = true;
      const u = clamp(a.t / ASTRAL.startup, 0, 1);
      const push = a.t > ASTRAL.startup ? clamp((a.t - ASTRAL.startup) / ASTRAL.active, 0, 1) : 0;
      const fade = a.t > ASTRAL.startup + ASTRAL.active ? 1 - clamp((a.t - ASTRAL.startup - ASTRAL.active) / 0.35, 0, 1) : 1;
      const dist = 0.6 + push * 2.6;
      this.ghost.position.set(this.pos.x + f.x * dist, this.pos.y + 1.6 + (1 - u) * 1.5 - push * 0.3, this.pos.z + f.z * dist);
      this.ghost.rotation.set(-0.2 + push * 0.4, this.yaw, Math.sin(time * 4) * 0.1);
      this.ghost.scale.setScalar((0.4 + u * 0.9) * (1 + push * 0.4) * Math.max(0.01, fade));
    } else this.ghost.visible = false;
  }

  bez(a, b, c, u) {
    const iu = 1 - u;
    return V(0, 0, 0).addScaledVector(a, iu * iu).addScaledVector(b, 2 * iu * u).addScaledVector(c, u * u);
  }

  handWorld(i, out = new THREE.Vector3()) { return out.copy(this.handPos[i]).applyMatrix4(this.root.matrixWorld); }
}

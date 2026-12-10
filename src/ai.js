import { LIGHT, HEAVY, ASTRAL, knockVector } from './combat.js';
import * as THREE from 'three';

export const LEVELS = {
  practice:    { name: 'Practice Dummy', passive: true },
  chill:       { name: 'Chill',       react: 0.34, parry: 0.12, block: 0.35, dodge: 0.25, aggro: 0.45, combo: 0.45, punish: 0.4,  edge: 0.35, recover: 0.75, rhythm: 0.15, heavyRead: 0.3, astral: 0.4 },
  trippy:      { name: 'Trippy',      react: 0.24, parry: 0.32, block: 0.55, dodge: 0.42, aggro: 0.62, combo: 0.75, punish: 0.72, edge: 0.7,  recover: 0.93, rhythm: 0.45, heavyRead: 0.6, astral: 0.75 },
  enlightened: { name: 'Enlightened', react: 0.15, parry: 0.58, block: 0.7,  dodge: 0.55, aggro: 0.78, combo: 0.95, punish: 0.95, edge: 1.0,  recover: 1.0,  rhythm: 0.8,  heavyRead: 0.9, astral: 1 },
};

const R = Math.random;
const _k = new THREE.Vector3();

export class Brain {
  constructor(me, foe, arena, level) {
    this.me = me; this.foe = foe; this.arena = arena; this.setLevel(level);
    this.reset();
  }
  setLevel(level) { this.L = LEVELS[level]; this.levelKey = level; }
  reset() {
    this.plan = null; this.pending = []; this.guardUntil = 0; this.guardOffUntil = 0; this.lastFoeAction = null;
    this.strafe = R() < 0.5 ? 1 : -1; this.strafeT = 0; this.decideT = 0; this.heavyHold = 0.5;
    this.foeCharge = 0.5; this.cool = 0.6; this.foeLights = []; this.guardBias = 0;
  }

  schedule(delay, fn) { this.pending.push({ at: this.now + delay, fn }); }

  // events from the game
  notify(ev, data) {
    const L = this.L; if (L.passive) return;
    if (ev === 'blocked' && data.attacker === this.foe && data.kind === 'light' && R() < L.parry) {
      // read the rhythm of the chain: let go, then re-press just before the next slap lands
      this.guardOffUntil = this.now + 0.07;
      this.schedule(0.1 + R() * 0.05, () => { this.guardUntil = this.now + 0.3; });
    }
    if (ev === 'blocked' && data.attacker === this.me) this.lastBlocked = true;
    if (ev === 'blocked' && data.attacker === this.foe && data.kind === 'finisher' && R() < L.punish) {
      // a blocked finisher is unsafe: punish it
      this.guardUntil = 0; this.plan = this.comboPlan(3);
    }
    if (ev === 'parried' && data.attacker === this.me) this.cool = 0.4 + R() * 0.4;
    if (ev === 'hit' && data.attacker === this.me && data.dir === 'lift' && R() < L.combo * 0.8) {
      this.plan = { kind: 'air', t: 0 };
    }
    if (ev === 'heavyRelease' && data.attacker === this.foe) this.foeCharge = this.foeCharge * 0.6 + data.t * 0.4;
  }

  think(dt, game) {
    this.now = game.now;
    const me = this.me, foe = this.foe, L = this.L;
    const inp = { mx: 0, mz: 0, light: false, heavyDown: false, heavy: false, guard: false, dash: false, jump: false, astral: false, lock: true };
    if (me.out || me.ko) return inp;
    this.cool -= dt;

    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].at <= this.now) { const p = this.pending[i]; this.pending.splice(i, 1); p.fn(inp); }

    const dx = foe.pos.x - me.pos.x, dz = foe.pos.z - me.pos.z, d = Math.hypot(dx, dz) || 0.001;
    const fx = dx / d, fz = dz / d;

    // recovering from the void takes priority over everything
    if (this.recover(inp, game)) return inp;
    if (me.action?.type === 'hitstun' && me.ground) { // drift back toward solid ground
      const g = me.ground, ex = g.cx - me.pos.x, ez = g.cz - me.pos.z, e = Math.hypot(ex, ez) || 1;
      inp.mx = ex / e; inp.mz = ez / e; return inp;
    }

    if (L.passive) {
      const p = me.ground; // walk back toward the middle of the island
      if (p && p.inside(me.pos.x, me.pos.z) < 1.5) { const ex = p.cx - me.pos.x, ez = p.cz - me.pos.z, e = Math.hypot(ex, ez) || 1; inp.mx = ex / e * 0.6; inp.mz = ez / e * 0.6; }
      if (me.ground && me.ground.def.name !== 'mandala' && me.grounded && !me.action) this.leap(inp, this.arena.platforms[0]);
      return inp;
    }

    // react to what the foe starts doing (after a human-ish delay)
    const fa = foe.action;
    if (fa !== this.lastFoeAction) {
      this.lastFoeAction = fa;
      if (fa) this.onFoeAction(fa, d);
      if (fa?.type === 'light') { this.foeLights.push(this.now); if (this.foeLights.length > 4) this.foeLights.shift(); }
    }

    if (this.guardUntil > this.now && this.guardOffUntil <= this.now) inp.guard = true;

    // ---- active plan
    if (this.plan) {
      if (this.runPlan(inp, dt, game, d, fx, fz)) return this.finish(inp, d, fx, fz);
    }

    // ---- decisions
    this.decideT -= dt;
    const meFree = !me.action;
    const foeStag = fa && (fa.type === 'stagger' || fa.type === 'down');
    const foeRecovering = fa && ((fa.type === 'light' && fa.t > (LIGHT[fa.i]?.startup ?? 0.1) + 0.07 && !fa.connected) || (fa.type === 'heavy' && fa.t > HEAVY.swing + HEAVY.active && !fa.connected));

    if (meFree && me.groove >= 100 && d < 3.1 && (foeStag || foeRecovering || R() < L.astral * dt * 1.5) && R() < L.astral) {
      inp.astral = true; return this.finish(inp, d, fx, fz);
    }
    if (meFree && foeStag && d < 2.4 && R() < L.punish) {
      const left = fa.dur - fa.t;
      if (left > 0.45 && d < 2.2) this.plan = { kind: 'heavy', hold: Math.min(left - 0.25, 0.9), dir: this.bestDir(true), t: 0 };
      else this.plan = this.comboPlan(3);
      return this.finish(inp, d, fx, fz);
    }
    if (meFree && foeRecovering && d < 2.3 && R() < L.punish * 0.8) {
      this.plan = this.comboPlan(1 + Math.floor(L.combo * 2.5)); return this.finish(inp, d, fx, fz);
    }
    // closing speed (positive = foe walking into us)
    const closing = -((foe.vel.x - me.vel.x) * fx + (foe.vel.z - me.vel.z) * fz);
    if (meFree && d < 2.15 && d > 1.4 && closing > 2 && !foe.action && R() < L.aggro * 0.5) {
      // poke the foe as it steps into range
      this.plan = this.comboPlan(1 + Math.round(L.combo * 2)); return this.finish(inp, d, fx, fz);
    }
    if (meFree && d < 2.6 && this.guardUntil < this.now && this.decideT <= 0) {
      const mashing = this.foeLights.length >= 2 && this.now - this.foeLights[this.foeLights.length - 2] < 0.9;
      if ((mashing || (foe.inAttack() && foe.action.type !== 'charge')) && R() < L.block * 0.9) {
        this.guardUntil = this.now + 0.3 + R() * 0.35; this.decideT = 0.25;
      }
    }
    if (meFree && this.decideT <= 0 && this.cool <= 0) {
      this.decideT = 0.12 + R() * 0.18;
      if (d < 1.95 && R() < L.aggro) {
        if (foe.guarding && R() < L.heavyRead) this.plan = { kind: 'heavy', hold: 0.22 + R() * 0.25, dir: this.bestDir(true), t: 0 };
        else if (R() < 0.15 * L.heavyRead && foe.stamina < 30) this.plan = { kind: 'heavy', hold: 0.3, dir: 'push', t: 0 };
        else this.plan = this.comboPlan(1 + Math.round(L.combo * 2 * R() + L.combo * 0.6));
      } else if (d < 4.2 && d > 2.4 && R() < L.aggro * 0.25 && me.stamina > 40 && this.safeStep(fx, fz, 3.4) && this.safeStep(fx, fz, 1.7)) {
        inp.dash = true; inp.mx = fx; inp.mz = fz; // dash in
      } else if (d < 2.6 && foe.inAttack() && R() < L.block) {
        this.guardUntil = this.now + 0.35 + R() * 0.3;
      }
    }
    return this.finish(inp, d, fx, fz);
  }

  onFoeAction(fa, d) {
    const L = this.L, react = L.react * (0.8 + R() * 0.5);
    if (fa.type === 'charge' && d < 4.5) {
      const r = R();
      this.schedule(react, (inp) => {
        const f = this.foe.action; if (!f || f.type !== 'charge') return;
        const dd = this.me.pos.distanceTo(this.foe.pos);
        if (dd < 1.8 && r < L.heavyRead * 0.55 && !this.me.action) { this.plan = this.comboPlan(1 + (L.combo > 0.7 ? 2 : 0)); }
        else if (f.t > HEAVY.fullCharge - 0.1 && r < L.heavyRead) { this.plan = { kind: 'evade', t: 0, dur: 0.5, dash: true }; }
        else if (r < L.heavyRead * 0.55 + L.dodge) { this.plan = { kind: 'evade', t: 0, dur: 0.55, dash: R() < 0.6 }; }
        else if (r < L.heavyRead * 0.55 + L.dodge + L.parry * 0.6) {
          const due = Math.max(0.02, this.foeCharge + HEAVY.swing - f.t - 0.06);
          this.guardOffUntil = this.now + due - 0.03;
          this.schedule(due, () => { this.guardUntil = this.now + 0.3; });
        } else this.guardUntil = this.now + 0.8;
      });
    } else if (fa.type === 'astral' && d < 6) {
      this.schedule(react * 0.9, () => {
        if (R() < L.parry * 0.7) {
          const due = Math.max(0.01, ASTRAL.startup - (this.foe.action?.t ?? ASTRAL.startup) - 0.05);
          this.guardOffUntil = this.now + due - 0.03;
          this.schedule(due, () => { this.guardUntil = this.now + 0.3; });
        } else if (R() < L.dodge + 0.25) this.plan = { kind: 'evade', t: 0, dur: 0.6, dash: true };
      });
    } else if (fa.type === 'light' && d < 2.3 && this.foeLights.length >= 2 && this.now - this.foeLights[this.foeLights.length - 1] < 0.7 && R() < L.parry * 0.55) {
      // they keep pressing at a steady rhythm: time a parry on the read
      const due = Math.max(0, (LIGHT[fa.i]?.startup ?? 0.09) - 0.05);
      this.guardOffUntil = this.now + Math.max(0, due - 0.02);
      this.schedule(due, () => { this.guardUntil = this.now + 0.25; });
    } else if (fa.type === 'light' && d < 2.3 && !this.me.action && R() < L.block * 0.5) {
      this.schedule(react, () => { this.guardUntil = this.now + 0.3 + R() * 0.3; });
    }
  }

  comboPlan(n) {
    n = Math.max(1, Math.min(3, n));
    const dirs = [];
    for (let i = 0; i < n; i++) dirs.push(i === n - 1 && n === 3 ? this.bestDir(true) : (i === n - 1 ? this.bestDir(false) : 'push'));
    return { kind: 'combo', dirs, step: 0, t: 0, wait: 0 };
  }

  // choose the knock direction that most threatens a ring-out
  bestDir(big) {
    const L = this.L, me = this.me, foe = this.foe;
    if (R() > L.edge) return ['push', 'push', 'sweepL', 'sweepR', 'lift'][Math.floor(R() * 5)];
    const fake = { forward: () => { const dx = foe.pos.x - me.pos.x, dz = foe.pos.z - me.pos.z, d = Math.hypot(dx, dz) || 1; return { x: dx / d, z: dz / d }; } };
    const scale = 1 + 1.4 * (1 - foe.hp / foe.maxHp);
    let best = 'push', bestS = -1;
    for (const dir of ['push', 'sweepL', 'sweepR', 'lift']) {
      knockVector(fake, foe, { dir, kb: big ? 9.2 : 4.2, lift: big ? 4.8 : 2.2 }, scale, _k);
      const h = Math.hypot(_k.x, _k.z) || 1;
      const travel = big ? 3 + scale * 3 : 1.5 + scale;
      let s = 0;
      for (const t of [0.5, 1]) {
        const x = foe.pos.x + _k.x / h * travel * t, z = foe.pos.z + _k.z / h * travel * t;
        const g = this.arena.groundBelow(x, z, foe.pos.y + 0.5);
        if (!g) s += t === 1 ? 6 : 10;
        else s += Math.max(0, 1.5 - g.inside(x, z));
      }
      if (dir === 'lift') s = s * 0.3 + (L.combo > 0.7 ? 1.5 : 0) + R() * 0.5;
      if (s > bestS + 0.01) { bestS = s; best = dir; }
    }
    return best;
  }

  dirVec(dir) {
    const f = this.me.forward();
    switch (dir) {
      case 'sweepR': return [-f.z, f.x];
      case 'sweepL': return [f.z, -f.x];
      case 'lift': return [-f.x, -f.z];
      default: return [f.x, f.z];
    }
  }

  runPlan(inp, dt, game, d, fx, fz) {
    const p = this.plan, me = this.me, L = this.L;
    p.t += dt;
    if (me.action && (me.action.type === 'hitstun' || me.action.type === 'stagger' || me.action.type === 'down')) { this.plan = null; return false; }
    switch (p.kind) {
      case 'combo': {
        if (p.step >= p.dirs.length) { if (!me.action) this.plan = null; return true; }
        if (p.t > 2) { this.plan = null; return false; }
        const a = me.action;
        if (p.step > 0 && a?.type === 'light' && a.hitDone && !a.connected) { this.plan = null; return true; }
        if (p.step > 0 && a?.type === 'light' && this.lastBlocked && R() < 0.5) {
          this.lastBlocked = false;
          if (R() < L.heavyRead * 0.5) { this.plan = { kind: 'heavy', hold: 0.22, dir: 'push', t: 0 }; return true; }
        }
        const ready = !a || (a.type === 'light' && a.t >= LIGHT[a.i].startup + LIGHT[a.i].active && a.i < 2);
        if (!ready) return true;
        if (p.step === 0 && d > 1.9) { if (this.safeStep(fx, fz, 1.0)) { inp.mx = fx; inp.mz = fz; } return true; } // close in first
        if (this.foe.pos.y - me.pos.y > 1.1) { // launched out of reach: chase into the air or let it go
          this.plan = me.grounded && R() < L.combo ? { kind: 'air', t: 0 } : null; return true;
        }
        // rhythm: try to land presses on the beat grid (only within the combo budget)
        if (R() < L.rhythm && Math.abs(game.beatOffset()) > game.beatWindow * 0.8 && p.wait < 0.12) { p.wait += dt; return true; }
        p.wait = 0;
        const [vx, vz] = this.dirVec(p.dirs[p.step]);
        inp.mx = vx; inp.mz = vz; inp.light = true; p.step++;
        return true;
      }
      case 'heavy': {
        if (p.t < 0.02) { inp.heavyDown = true; inp.heavy = true; return true; }
        if (p.t < p.hold) { inp.heavy = true; const [vx, vz] = this.dirVec(p.dir); inp.mx = vx * 0.3; inp.mz = vz * 0.3; return true; }
        const [vx, vz] = this.dirVec(p.dir); inp.mx = vx; inp.mz = vz;
        if (p.t > p.hold + 0.1) this.plan = null;
        return true;
      }
      case 'evade': {
        const f = this.me.forward();
        const side = this.strafe;
        const ax = -fx * 0.7 + -fz * side * 0.7, az = -fz * 0.7 + fx * side * 0.7;
        if (this.safeStep(ax, az, 1.6)) { inp.mx = ax; inp.mz = az; }
        else { inp.mx = -fz * side; inp.mz = fx * side; }
        if (p.dash && p.t < 0.05) inp.dash = true;
        if (p.t > p.dur) this.plan = null;
        return true;
      }
      case 'air': {
        const foe = this.foe;
        if (p.t < 0.04) { inp.jump = true; return true; }
        inp.mx = fx; inp.mz = fz;
        const dy = foe.pos.y - me.pos.y;
        if (!me.grounded && d < 1.7 && dy < 0.6 && dy > -2.2 && !me.action) { inp.light = true; this.plan = null; return true; }
        if (me.grounded && p.t > 0.3 || p.t > 1.2) this.plan = null;
        return true;
      }
      case 'leap': {
        const t = p.target;
        const ex = t.x - me.pos.x, ez = t.z - me.pos.z, e = Math.hypot(ex, ez) || 1;
        inp.mx = ex / e; inp.mz = ez / e;
        if (p.t < 0.04 && me.grounded) inp.jump = true;
        if (!me.grounded && me.vel.y < 1 && me.airJumps > 0 && (me.pos.y < t.y + 1 || e > 3)) inp.jump = true;
        if (!me.grounded && me.airJumps === 0 && e > 2.2 && me.airDash > 0 && me.pos.y > t.y - 0.5) inp.dash = true;
        if ((me.grounded && p.t > 0.2) || p.t > 2) this.plan = null;
        return true;
      }
    }
    return false;
  }

  // movement & spacing when nothing else is driving the stick
  finish(inp, d, fx, fz) {
    const me = this.me, foe = this.foe;
    if (inp.mx || inp.mz || this.plan?.kind === 'heavy') return inp;
    this.strafeT -= 1 / 60;
    if (this.strafeT <= 0) { this.strafeT = 0.6 + R() * 1.4; if (R() < 0.45) this.strafe *= -1; }
    const wantDist = this.plan?.kind === 'combo' ? 1.2 : 2.3 + (1 - this.L.aggro) * 0.4;
    let ax = 0, az = 0;
    const g = me.ground;
    const edge = g ? g.inside(me.pos.x, me.pos.z) : 9;
    const awareness = this.L.edge;
    if (d > wantDist + 0.3) { ax = fx; az = fz; }
    else if (d < wantDist - 0.5 && edge > 3 * awareness) { ax = -fx * 0.7; az = -fz * 0.7; }
    ax += -fz * this.strafe * 0.55; az += fx * this.strafe * 0.55;
    // never get cornered: circle back toward the middle of the island
    if (g && edge < 3.2) {
      const cx = g.cx - me.pos.x, cz = g.cz - me.pos.z, c = Math.hypot(cx, cz) || 1;
      const w = (3.2 - edge) * 0.7 * awareness;
      ax += cx / c * w; az += cz / c * w;
      // pick the strafe side that curls toward the middle
      const tang = (-fz * cx + fx * cz) / c; if (Math.abs(tang) > 0.2) this.strafe = Math.sign(tang);
      if (edge < 1.6 && d < 2.6 && me.stamina > 30 && !me.action && R() < awareness * 0.05) { inp.dash = true; inp.mx = cx / c; inp.mz = cz / c; return inp; }
    }
    const m = Math.hypot(ax, az) || 1; ax /= m; az /= m;

    // foe is on another island: leap toward it
    if (me.grounded && foe.grounded && foe.ground && foe.ground !== me.ground && !me.action && d > 2) {
      if (this.leap(inp, foe.ground)) return inp;
    }
    if (this.safeStep(ax, az, 1.1)) { inp.mx = ax; inp.mz = az; return inp; }
    for (const rot of [0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) {
      const c = Math.cos(rot), s = Math.sin(rot);
      const rx = ax * c - az * s, rz = ax * s + az * c;
      if (this.safeStep(rx, rz, 1.1)) { inp.mx = rx * 0.8; inp.mz = rz * 0.8; this.strafe *= rot > 0 ? 1 : -1; return inp; }
    }
    return inp;
  }

  safeStep(x, z, dist) {
    const me = this.me;
    const g = this.arena.groundBelow(me.pos.x + x * dist, me.pos.z + z * dist, me.pos.y + 0.4);
    return !!g && g.top > me.pos.y - 1.0 && g.inside(me.pos.x + x * dist, me.pos.z + z * dist) > 0.25;
  }

  leap(inp, platform) {
    const me = this.me;
    const [x, z] = platform.closest(me.pos.x, me.pos.z, 1.0);
    const h = Math.hypot(x - me.pos.x, z - me.pos.z);
    if (h > 7.5 || platform.top - me.pos.y > 3.4) return false;
    // walk to the edge first, then jump
    const ex = (x - me.pos.x) / (h || 1), ez = (z - me.pos.z) / (h || 1);
    if (me.ground && me.ground.inside(me.pos.x, me.pos.z) > 1.2 && this.safeStep(ex, ez, 1.1)) { inp.mx = ex; inp.mz = ez; return true; }
    this.plan = { kind: 'leap', t: 0, target: { x, z, y: platform.top } };
    inp.mx = ex; inp.mz = ez; inp.jump = true;
    return true;
  }

  recover(inp, game) {
    const me = this.me, L = this.L;
    if (me.grounded) return false;
    const below = this.arena.groundBelow(me.pos.x, me.pos.z, me.pos.y + 0.1);
    if (below && below.top > me.pos.y - 6 && this.plan?.kind !== 'leap') return false;
    if (this.plan?.kind === 'leap' && below) return false;
    const t = this.arena.recoveryTarget(me.pos);
    if (!t) return false;
    const ex = t.x - me.pos.x, ez = t.z - me.pos.z, e = Math.hypot(ex, ez) || 1;
    inp.mx = ex / e; inp.mz = ez / e;
    if (this.plan?.kind === 'leap' && !below) { /* keep leap logic */ this.runPlan(inp, 1 / 60, game, 0, 0, 0); return true; }
    this.plan = null;
    if (me.action?.type === 'hitstun') return true;
    if (R() > L.recover && R() < 0.02) return true; // hesitate (lower levels sometimes fumble)
    const low = me.pos.y < t.y + 0.8;
    if (me.vel.y < 0.5 && me.airJumps > 0 && (low || e > 3.2)) inp.jump = true;
    else if (me.airJumps === 0 && me.airDash > 0 && e > 1.4 && me.pos.y > t.y - 2.2 && me.vel.y < 2 && !me.action) { inp.dash = true; }
    return true;
  }
}

// Move data (seconds / metres / m·s⁻¹) and hit resolution.
export const LIGHT = [
  { name: 'jab', startup: 0.09, active: 0.07, recovery: 0.17, dmg: 4, kb: 4.2, lift: 2.2, hitstun: 0.34, blockstun: 0.17, reach: 1.55, lunge: 2.4, hitstop: 0.05 },
  { name: 'jab', startup: 0.09, active: 0.07, recovery: 0.17, dmg: 4, kb: 4.2, lift: 2.2, hitstun: 0.34, blockstun: 0.17, reach: 1.55, lunge: 2.4, hitstop: 0.05 },
  { name: 'finisher', startup: 0.14, active: 0.08, recovery: 0.36, dmg: 7, kb: 9.2, lift: 4.8, hitstun: 0.5, blockstun: 0.22, reach: 1.7, lunge: 3.6, hitstop: 0.09 },
];
export const AIR = { name: 'spike', startup: 0.1, active: 0.1, recovery: 0.24, dmg: 5, kb: 6, lift: -13, hitstun: 0.5, blockstun: 0.15, reach: 1.55, lunge: 0, hitstop: 0.08 };
export const HEAVY = {
  minCharge: 0.2, fullCharge: 0.85, maxHold: 1.6, swing: 0.08, active: 0.1, recovery: 0.42,
  dmg: [9, 19], kb: [9, 18], lift: [4.5, 8], hitstun: [0.45, 0.72], reach: [1.85, 2.1], lunge: [3, 7.5],
};
export const ASTRAL = { startup: 0.42, active: 0.18, recovery: 0.6, dmg: 20, kb: 16.5, lift: 8, hitstun: 0.9, reach: 3.4, arc: -0.25 };

export const DIR_ARC = { push: 0.35, sweepL: -0.15, sweepR: -0.15, lift: 0.3, spike: 0.0 };

// Classify a slap from the stick, relative to facing.
export function slapDir(f, mx, mz, airborne) {
  if (airborne) return 'spike';
  const m = Math.hypot(mx, mz);
  if (m < 0.35) return 'push';
  const fwd = (mx * f.x + mz * f.z) / m;
  const right = (mx * -f.z + mz * f.x) / m;
  if (fwd > 0.55) return 'push';
  if (fwd < -0.55) return 'lift';
  return right > 0 ? 'sweepR' : 'sweepL';
}

// Build the concrete hit descriptor for a fighter's current action.
export function describe(att) {
  const a = att.action;
  if (a.type === 'light') {
    const b = a.air ? AIR : LIGHT[a.i];
    return { kind: a.air ? 'spike' : (a.i === 2 ? 'finisher' : 'light'), dir: a.dir, dmg: b.dmg, kb: b.kb, lift: b.lift, hitstun: b.hitstun, blockstun: b.blockstun,
      reach: b.reach * (a.dir.startsWith('sweep') ? 1.08 : 1), arc: DIR_ARC[a.dir], hitstop: b.hitstop, onBeat: a.onBeat, guardBreak: false, unblockable: false };
  }
  if (a.type === 'heavy') {
    const c = a.charge, H = HEAVY, L = (r) => r[0] + (r[1] - r[0]) * c;
    return { kind: 'heavy', dir: a.dir, dmg: L(H.dmg), kb: L(H.kb), lift: L(H.lift), hitstun: L(H.hitstun), blockstun: 0.3, reach: L(H.reach),
      arc: DIR_ARC[a.dir] - 0.1, hitstop: 0.08 + c * 0.08, onBeat: a.onBeat, guardBreak: true, unblockable: false, full: c >= 1 };
  }
  if (a.type === 'astral') {
    return { kind: 'astral', dir: 'push', dmg: ASTRAL.dmg, kb: ASTRAL.kb, lift: ASTRAL.lift, hitstun: ASTRAL.hitstun, blockstun: 0, reach: ASTRAL.reach,
      arc: ASTRAL.arc, hitstop: 0.2, onBeat: a.onBeat, guardBreak: true, unblockable: true };
  }
  return null;
}

export function inRange(att, def, mv) {
  const f = att.forward();
  const dx = def.pos.x - att.pos.x, dz = def.pos.z - att.pos.z, dy = def.pos.y - att.pos.y;
  const dist = Math.hypot(dx, dz);
  if (dist > mv.reach + 0.45) return false;
  const dyMin = mv.dir === 'spike' ? -2.4 : -1.3, dyMax = mv.dir === 'lift' ? 1.9 : 1.3;
  if (dy < dyMin || dy > dyMax) return false;
  if (dist > 0.35 && (dx * f.x + dz * f.z) / dist < mv.arc) return false;
  return true;
}

const SWEEP = 1.0;
export function knockVector(att, def, mv, scale, out) {
  const f = att.forward();
  let kx = f.x, kz = f.z;
  if (mv.dir === 'sweepR' || mv.dir === 'sweepL') {
    const s = mv.dir === 'sweepR' ? 1 : -1, c = Math.cos(SWEEP), sn = Math.sin(SWEEP) * s;
    kx = f.x * c + -f.z * sn; kz = f.z * c + f.x * sn;
  }
  let H = mv.kb * scale, V = mv.lift * Math.sqrt(scale);
  if (mv.dir === 'sweepR' || mv.dir === 'sweepL') { H *= 0.95; V *= 0.8; }
  else if (mv.dir === 'lift') { H *= 0.28; V = (Math.abs(mv.lift) * 1.6 + 6) * Math.sqrt(scale); }
  else if (mv.dir === 'spike') {
    if (!def.grounded) { H *= 0.8; V = mv.lift * Math.sqrt(scale); }
    else { H *= 0.4; V = 6.5; }
  }
  out.set(kx * H, V, kz * H);
  return out;
}

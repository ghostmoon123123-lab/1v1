import * as THREE from 'three';
import { platformMaterial, morphMaterial, skyMaterial, toonMaterial, inked, outlineMaterial, U } from './materials.js';

// Floating islands. Collision uses only the flat top + a solid slab of `thick` beneath it.
const DEFS = [
  { name: 'mandala', kind: 'disc', x: 0, z: 0, r: 8.5, top: 0, thick: 1.3, colors: [0xffb8e0, 0xc8b6ff, 0xfff0a0], pattern: 0, under: 'cone' },
  { name: 'lily', kind: 'disc', x: 12.6, z: 3, r: 3.6, top: 0.8, thick: 0.9, bob: [0.35, 0.7, 0], colors: [0xb4f7d6, 0xfff3a6, 0xff9ecb], pattern: 1, under: 'drip' },
  { name: 'slab', kind: 'box', x: -12.2, z: -3, hx: 3.2, hz: 2.5, yaw: 0.35, top: -0.6, thick: 1.0, colors: [0xffd0a8, 0xa8e4ff, 0xd5a8ff], pattern: 2, under: 'pyramid' },
  { name: 'spinner', kind: 'disc', x: -3.6, z: 12.6, r: 3.0, top: 1.6, thick: 0.8, spin: 0.35, colors: [0xd9ff9e, 0xffb0d0, 0x9edcff], pattern: 1, under: 'spire' },
  { name: 'perch', kind: 'disc', x: -10.6, z: 8.6, r: 1.9, top: 3.6, thick: 0.7, bob: [0.25, 1.1, 1.3], colors: [0xfff0a0, 0xff9ecb, 0xb4f7d6], pattern: 0, under: 'drip' },
  { name: 'drifter', kind: 'box', hx: 2.3, hz: 2.3, top: 0.3, thick: 0.8, orbit: [12.4, -1.62, 0.36, 0.22], colors: [0xa8e4ff, 0xffc4e8, 0xfff3a6], pattern: 2, under: 'pyramid' },
  { name: 'step', kind: 'disc', x: 9.4, z: -10.2, r: 2.3, top: -1.4, thick: 0.8, bob: [0.6, 0.5, 2.0], colors: [0xc8b6ff, 0xb4f7d6, 0xffd0a8], pattern: 0, under: 'cone' },
];

class Platform {
  constructor(def) {
    this.def = def;
    this.kind = def.kind;
    this.r = def.r || 0; this.hx = def.hx || 0; this.hz = def.hz || 0;
    this.thick = def.thick;
    this.cx = def.x || 0; this.cz = def.z || 0; this.top = def.top; this.yaw = def.yaw || 0;
    this.prev = { cx: this.cx, cz: this.cz, top: this.top, yaw: this.yaw };
    this.evaluate(0); this.prev = { cx: this.cx, cz: this.cz, top: this.top, yaw: this.yaw };
  }
  evaluate(t) {
    const d = this.def;
    this.top = d.top + (d.bob ? d.bob[0] * Math.sin(t * d.bob[1] + d.bob[2]) : 0);
    this.yaw = (d.yaw || 0) + (d.spin ? d.spin * t : 0);
    if (d.orbit) {
      const [rad, a0, amp, spd] = d.orbit;
      const a = a0 + amp * Math.sin(t * spd);
      this.cx = Math.cos(a) * rad; this.cz = Math.sin(a) * rad; this.yaw = -a;
    }
  }
  step(t) {
    this.prev.cx = this.cx; this.prev.cz = this.cz; this.prev.top = this.top; this.prev.yaw = this.yaw;
    this.evaluate(t);
  }
  toLocal(x, z, useYaw = this.yaw, cx = this.cx, cz = this.cz) {
    const dx = x - cx, dz = z - cz, c = Math.cos(-useYaw), s = Math.sin(-useYaw);
    return [dx * c + dz * s, -dx * s + dz * c];
  }
  // signed distance to the footprint edge (positive inside)
  inside(x, z) {
    if (this.kind === 'disc') return this.r - Math.hypot(x - this.cx, z - this.cz);
    const [lx, lz] = this.toLocal(x, z);
    return Math.min(this.hx - Math.abs(lx), this.hz - Math.abs(lz));
  }
  // closest point inside footprint (inset) to (x,z)
  closest(x, z, inset = 0.6) {
    if (this.kind === 'disc') {
      const dx = x - this.cx, dz = z - this.cz, d = Math.hypot(dx, dz), rr = Math.max(0.1, this.r - inset);
      if (d <= rr) return [x, z];
      return [this.cx + dx / d * rr, this.cz + dz / d * rr];
    }
    let [lx, lz] = this.toLocal(x, z);
    lx = Math.max(-this.hx + inset, Math.min(this.hx - inset, lx));
    lz = Math.max(-this.hz + inset, Math.min(this.hz - inset, lz));
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [this.cx + lx * c + lz * s, this.cz - lx * s + lz * c];
  }
  // carry a rider standing on the platform from prev to current transform
  carry(pos) {
    const p = this.prev;
    const [lx, lz] = this.toLocal(pos.x, pos.z, p.yaw, p.cx, p.cz);
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    pos.x = this.cx + lx * c + lz * s;
    pos.z = this.cz - lx * s + lz * c;
    pos.y = this.top;
    return this.yaw - p.yaw;
  }
  // push a body out of the slab's side. returns true if pushed
  pushOut(pos, radius, vel) {
    if (this.kind === 'disc') {
      const dx = pos.x - this.cx, dz = pos.z - this.cz, d = Math.hypot(dx, dz) || 0.0001;
      const lim = this.r + radius;
      if (d >= lim) return false;
      const nx = dx / d, nz = dz / d;
      pos.x = this.cx + nx * lim; pos.z = this.cz + nz * lim;
      const vn = vel.x * nx + vel.z * nz; if (vn < 0) { vel.x -= vn * nx; vel.z -= vn * nz; }
      return true;
    }
    const [lx, lz] = this.toLocal(pos.x, pos.z);
    const ex = this.hx + radius - Math.abs(lx), ez = this.hz + radius - Math.abs(lz);
    if (ex <= 0 || ez <= 0) return false;
    let nlx = 0, nlz = 0;
    if (ex < ez) nlx = Math.sign(lx) || 1; else nlz = Math.sign(lz) || 1;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const nx = nlx * c + nlz * s, nz = -nlx * s + nlz * c;
    const pen = ex < ez ? ex : ez;
    pos.x += nx * pen; pos.z += nz * pen;
    const vn = vel.x * nx + vel.z * nz; if (vn < 0) { vel.x -= vn * nx; vel.z -= vn * nz; }
    return true;
  }
}

export class Arena {
  constructor(scene) {
    this.scene = scene;
    this.platforms = DEFS.map(d => new Platform(d));
    this.group = new THREE.Group();
    scene.add(this.group);
    this.buildPlatforms();
    this.buildDecor();
    this.buildBackdrop();
  }

  step(t) { for (const p of this.platforms) p.step(t); }

  // highest platform whose top is at or below y (+tolerance) under (x,z)
  groundBelow(x, z, y, tol = 0.25) {
    let best = null;
    for (const p of this.platforms) {
      if (p.top <= y + tol && p.inside(x, z) >= 0 && (!best || p.top > best.top)) best = p;
    }
    return best;
  }

  // best place to recover towards
  recoveryTarget(pos) {
    let best = null, bestScore = Infinity;
    for (const p of this.platforms) {
      const [x, z] = p.closest(pos.x, pos.z, 0.9);
      const h = Math.hypot(x - pos.x, z - pos.z);
      const climb = Math.max(0, p.top - pos.y);
      const score = h + climb * 1.6 + (p.top < pos.y - 6 ? 4 : 0);
      if (score < bestScore) { bestScore = score; best = { platform: p, x, z, y: p.top, dist: h }; }
    }
    return best;
  }

  buildPlatforms() {
    this.platMeshes = [];
    for (const p of this.platforms) {
      const d = p.def;
      const holder = new THREE.Group();
      let geo, size;
      if (p.kind === 'disc') {
        geo = new THREE.CylinderGeometry(p.r, p.r * 0.96, p.thick, 64, 2);
        size = [p.r, 0];
      } else {
        geo = new THREE.BoxGeometry(p.hx * 2, p.thick, p.hz * 2, 8, 2, 8);
        size = [p.hx, p.hz];
      }
      geo.translate(0, -p.thick / 2, 0);
      const mat = platformMaterial({ a: d.colors[0], b: d.colors[1], c: d.colors[2], kind: p.kind === 'disc' ? 0 : 1, size, topY: 0, pattern: d.pattern });
      const mesh = new THREE.Mesh(geo, mat);
      const outline = new THREE.Mesh(geo, outlineMaterial(0.07, 0x26103a, 0.03));
      holder.add(outline, mesh);

      // the surreal underside
      const um = morphMaterial({ seed: Math.random() * 10, amp: 0.25, freq: 0.6, stripe: 6 });
      let under;
      const R = p.kind === 'disc' ? p.r : Math.max(p.hx, p.hz);
      if (d.under === 'cone') {
        const g = new THREE.ConeGeometry(R * 0.92, R * 1.6, 40, 16, true); g.rotateX(Math.PI); g.translate(0, -p.thick - R * 0.8, 0);
        under = new THREE.Mesh(g, um);
      } else if (d.under === 'drip') {
        const g = new THREE.SphereGeometry(R * 0.9, 40, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); g.scale(1, 1.4, 1); g.translate(0, -p.thick, 0);
        under = new THREE.Mesh(g, um);
      } else if (d.under === 'spire') {
        const g = new THREE.ConeGeometry(R * 0.85, R * 3.2, 24, 20, true); g.rotateX(Math.PI); g.translate(0, -p.thick - R * 1.6, 0);
        under = new THREE.Mesh(g, um);
      } else {
        const g = new THREE.ConeGeometry(R * 1.25, R * 2.0, 4, 12, true); g.rotateX(Math.PI); g.rotateY(Math.PI / 4); g.translate(0, -p.thick - R, 0);
        under = new THREE.Mesh(g, um);
      }
      holder.add(under);
      this.group.add(holder);
      this.platMeshes.push({ p, holder });
    }
  }

  buildDecor() {
    this.decor = [];
    const geos = [
      new THREE.TorusKnotGeometry(1.6, 0.45, 120, 14, 2, 3),
      new THREE.IcosahedronGeometry(1.8, 0),
      new THREE.TorusGeometry(2.2, 0.5, 16, 48),
      new THREE.OctahedronGeometry(1.7, 0),
      new THREE.TorusKnotGeometry(1.3, 0.35, 120, 12, 3, 5),
      new THREE.DodecahedronGeometry(1.6, 0),
      new THREE.SphereGeometry(1.6, 24, 16),
    ];
    const cols = [0xff9ecb, 0xb4f7d6, 0xc8b6ff, 0xfff0a0, 0xa8e4ff, 0xffc9a8, 0xd9ff9e];
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * Math.PI * 2 + Math.random() * 0.3;
      const rad = 22 + Math.random() * 22;
      const y = -14 + Math.random() * 34;
      const geo = geos[i % geos.length];
      const mat = toonMaterial({ color: cols[i % cols.length], wobble: 0.05, iri: 0.35 });
      const g = inked(geo, mat, 0.08, 0.05);
      g.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
      const s = 0.8 + Math.random() * 1.8; g.scale.setScalar(s);
      g.userData.spin = new THREE.Vector3((Math.random() - .5) * .6, (Math.random() - .5) * .6, (Math.random() - .5) * .6);
      g.userData.base = g.position.clone();
      g.userData.ph = Math.random() * 6;
      // eye-orbs: give the spheres a pupil
      if (geo.type === 'SphereGeometry') {
        const iris = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 12), toonMaterial({ color: 0x6a3cff, wobble: 0.01 }));
        iris.position.z = 1.15; iris.scale.z = 0.5; g.add(iris);
        const pup = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 10), new THREE.MeshBasicMaterial({ color: 0x150822 }));
        pup.position.z = 1.45; pup.scale.z = 0.4; g.add(pup);
        g.userData.eye = true;
      }
      this.group.add(g);
      this.decor.push(g);
    }
  }

  buildBackdrop() {
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), skyMaterial());
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    this.morphers = [];
    // a ring of melting colossal columns: the arena's warping "walls"
    const colGeo = new THREE.CylinderGeometry(7, 9, 260, 20, 60, true);
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2;
      const m = new THREE.Mesh(colGeo, morphMaterial({ seed: i * 0.37, amp: 3.2, freq: 0.06, twist: 0.012, stripe: 1 }));
      const rad = 135 + (i % 2) * 25;
      m.position.set(Math.cos(a) * rad, -20, Math.sin(a) * rad);
      this.scene.add(m); this.morphers.push(m);
    }
    // giant breathing blobs
    const blobGeo = new THREE.IcosahedronGeometry(1, 4);
    const spots = [[90, 40, -60, 26], [-110, 70, 30, 34], [40, -70, 120, 30], [-60, -50, -120, 28], [150, 10, 60, 22], [-30, 120, -30, 40], [20, -140, -10, 45]];
    spots.forEach((s, i) => {
      const m = new THREE.Mesh(blobGeo, morphMaterial({ seed: i * 1.3 + 2, amp: 0.35, freq: 1.1, stripe: 0 }));
      m.position.set(s[0], s[1], s[2]); m.scale.setScalar(s[3]);
      this.scene.add(m); this.morphers.push(m);
    });
    // an enormous slow torus halo on the horizon
    const halo = new THREE.Mesh(new THREE.TorusGeometry(230, 22, 24, 120), morphMaterial({ seed: 7, amp: 7, freq: 0.03, stripe: 2 }));
    halo.rotation.x = Math.PI / 2 + 0.25; halo.position.y = -30;
    this.halo = halo; this.scene.add(halo);
  }

  // visual update (real time)
  animate(time) {
    for (const { p, holder } of this.platMeshes) {
      holder.position.set(p.cx, p.top, p.cz);
      holder.rotation.y = p.yaw;
    }
    for (const g of this.decor) {
      const s = g.userData.spin;
      g.rotation.x += s.x * 0.016; g.rotation.y += s.y * 0.016; g.rotation.z += s.z * 0.016;
      g.position.y = g.userData.base.y + Math.sin(time * 0.4 + g.userData.ph) * 1.5;
    }
    this.halo.rotation.z = time * 0.02;
    for (let i = 0; i < this.morphers.length; i++) this.morphers[i].rotation.y = time * 0.03 * (i % 2 ? 1 : -1);
  }
}

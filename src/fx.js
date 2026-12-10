import * as THREE from 'three';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

function starGeometry(points = 8, inner = 0.45) {
  const sh = new THREE.Shape();
  for (let i = 0; i <= points * 2; i++) {
    const a = i / (points * 2) * Math.PI * 2, r = i % 2 ? inner : 1;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    i ? sh.lineTo(x, y) : sh.moveTo(x, y);
  }
  return new THREE.ShapeGeometry(sh);
}

export class FX {
  constructor(scene, camera, popLayer) {
    this.scene = scene; this.camera = camera; this.popLayer = popLayer;
    // particles
    this.N = 360;
    this.parts = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), this.N);
    this.parts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parts.frustumCulled = false;
    this.pdata = [];
    for (let i = 0; i < this.N; i++) { this.pdata.push({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 1, g: 1 }); this.parts.setColorAt(i, _c.set(0xffffff)); }
    this.pi = 0;
    scene.add(this.parts);
    // billboard bursts (rings & stars)
    this.bursts = [];
    const ring = new THREE.RingGeometry(0.75, 1, 40), star = starGeometry(9, 0.42), star2 = starGeometry(6, 0.55);
    for (let i = 0; i < 24; i++) {
      const geo = i % 3 === 0 ? ring : i % 3 === 1 ? star : star2;
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false; m.renderOrder = 5; scene.add(m);
      this.bursts.push({ m, life: 0, max: 1, size: 1, kind: i % 3 });
    }
    this.shakeAmt = 0;
    this.pops = [];
  }

  spawn(pos, vel, color, life, size, grav = 1) {
    const i = this.pi = (this.pi + 1) % this.N;
    const d = this.pdata[i];
    d.p.copy(pos); d.v.copy(vel); d.life = life; d.max = life; d.s = size; d.g = grav;
    this.parts.setColorAt(i, _c.set(color));
    this.parts.instanceColor.needsUpdate = true;
  }

  burst(pos, colors, count = 20, speed = 8, size = 1.4) {
    for (let k = 0; k < count; k++) {
      _s.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      this.spawn(pos, _s, colors[k % colors.length], 0.4 + Math.random() * 0.5, size * (0.6 + Math.random()), 1);
    }
  }
  puff(pos, color, count = 8) {
    for (let k = 0; k < count; k++) {
      const a = k / count * Math.PI * 2;
      _s.set(Math.cos(a) * 3, 0.5 + Math.random(), Math.sin(a) * 3);
      _p.copy(pos).y += 0.1;
      this.spawn(_p, _s, color, 0.35 + Math.random() * 0.2, 1.6, 0.2);
    }
  }
  trail(pos, color) { _s.set(0, 0.2, 0); this.spawn(pos, _s, color, 0.25, 1.3, 0); }

  ring(pos, color, size = 1, kind = 0, life = 0.35) {
    const b = this.bursts.find(b => b.life <= 0 && b.kind === kind) || this.bursts.find(b => b.life <= 0);
    if (!b) return;
    b.m.position.copy(pos); b.m.material.color.set(color); b.life = life; b.max = life; b.size = size; b.m.visible = true;
    b.m.rotation.z = Math.random() * 6;
  }

  impact(pos, colors, strength) {
    this.ring(pos, 0xffffff, 0.9 + strength * 0.6, 1, 0.22);
    this.ring(pos, colors[0], 1.2 + strength, 0, 0.35);
    if (strength > 0.8) this.ring(pos, colors[1] ?? colors[0], 1.8 + strength * 1.2, 2, 0.45);
    this.burst(pos, colors, 10 + Math.floor(strength * 16), 6 + strength * 6);
  }

  shake(a) { this.shakeAmt = Math.min(1.2, Math.max(this.shakeAmt, a)); }

  popup(worldPos, text, cls = '') {
    const el = document.createElement('div');
    el.className = 'pop ' + cls; el.textContent = text;
    el.style.setProperty('--r', ((Math.random() - 0.5) * 22).toFixed(1) + 'deg');
    this.popLayer.appendChild(el);
    // stack on top of popups that are still fresh nearby
    const p = worldPos.clone();
    const near = this.pops.filter(q => q.t < 0.45 && q.p.distanceToSquared(worldPos) < 9).length;
    p.y += near * 0.55;
    this.pops.push({ el, p, t: 0, life: cls.includes('big') ? 1.2 : 0.9 });
  }

  update(dt) {
    for (let i = 0; i < this.N; i++) {
      const d = this.pdata[i];
      if (d.life > 0) {
        d.life -= dt;
        d.v.y -= 14 * d.g * dt; d.v.multiplyScalar(1 - 1.8 * dt);
        d.p.addScaledVector(d.v, dt);
        const k = Math.max(0, d.life / d.max) * d.s;
        _m.compose(d.p, _q.identity(), _s.set(k, k, k));
      } else _m.makeScale(0, 0, 0);
      this.parts.setMatrixAt(i, _m);
    }
    this.parts.instanceMatrix.needsUpdate = true;
    for (const b of this.bursts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0) { b.m.visible = false; continue; }
      const u = 1 - b.life / b.max;
      b.m.quaternion.copy(this.camera.quaternion);
      b.m.rotateZ(u * 0.6);
      const s = b.size * (b.kind === 0 ? 0.3 + u * 1.4 : 0.5 + Math.sin(u * Math.PI) * 0.9);
      b.m.scale.setScalar(s);
      b.m.material.opacity = 1 - u * u;
    }
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.8);
    const w = innerWidth, h = innerHeight;
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i]; p.t += dt;
      if (p.t >= p.life) { p.el.remove(); this.pops.splice(i, 1); continue; }
      _p.copy(p.p); _p.y += p.t * 1.2;
      _p.project(this.camera);
      if (_p.z > 1) { p.el.style.opacity = 0; continue; }
      p.el.style.transform = `translate(${(_p.x * 0.5 + 0.5) * w}px, ${(-_p.y * 0.5 + 0.5) * h}px) translate(-50%,-50%) rotate(var(--r)) scale(${Math.min(1, p.t * 9) * (1 + Math.max(0, 0.15 - p.t))})`;
      p.el.style.opacity = p.t > p.life - 0.25 ? (p.life - p.t) / 0.25 : 1;
    }
  }
}

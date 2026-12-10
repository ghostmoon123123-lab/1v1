import * as THREE from 'three';

// A rubber-hose limb: a tube along a quadratic bezier, rewritten in place each frame.
const _a = new THREE.Vector3(), _t = new THREE.Vector3(), _n = new THREE.Vector3(), _b = new THREE.Vector3(), _ref = new THREE.Vector3();
export class Noodle {
  constructor(material, outlineMat, { segs = 12, radial = 8, r0 = 0.07, r1 = 0.06 } = {}) {
    this.segs = segs; this.radial = radial; this.r0 = r0; this.r1 = r1;
    const count = (segs + 1) * radial;
    this.pos = new Float32Array(count * 3);
    this.nrm = new Float32Array(count * 3);
    const idx = [];
    for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + (j + 1) % radial, c = (i + 1) * radial + j, d = (i + 1) * radial + (j + 1) % radial;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.geometry = g;
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false;
    this.outline = new THREE.Mesh(g, outlineMat); this.outline.frustumCulled = false;
    this.group = new THREE.Group(); this.group.add(this.outline, this.mesh);
  }
  update(p0, p1, p2) {
    const { segs, radial, pos, nrm } = this;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, iu = 1 - u;
      _a.set(0, 0, 0).addScaledVector(p0, iu * iu).addScaledVector(p1, 2 * iu * u).addScaledVector(p2, u * u);
      _t.copy(p1).sub(p0).multiplyScalar(2 * iu).addScaledVector(_b.copy(p2).sub(p1), 2 * u).normalize();
      _ref.set(0, 1, 0); if (Math.abs(_t.y) > 0.9) _ref.set(1, 0, 0);
      _n.crossVectors(_t, _ref).normalize();
      _b.crossVectors(_t, _n);
      const r = (this.r0 * iu + this.r1 * u) * (1 + Math.sin(u * Math.PI) * 0.18);
      for (let j = 0; j < radial; j++) {
        const th = j / radial * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
        const nx = _n.x * c + _b.x * s, ny = _n.y * c + _b.y * s, nz = _n.z * c + _b.z * s;
        const k = (i * radial + j) * 3;
        pos[k] = _a.x + nx * r; pos[k + 1] = _a.y + ny * r; pos[k + 2] = _a.z + nz * r;
        nrm[k] = nx; nrm[k + 1] = ny; nrm[k + 2] = nz;
      }
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.normal.needsUpdate = true;
  }
}

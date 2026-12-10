import * as THREE from 'three';
import { NOISE } from './noise.js';

// Uniforms shared by every material (same object reference => one update drives all).
export const U = {
  uTime: { value: 0 },
  uBeat: { value: 0 },     // 1 on the beat, decays to 0
  uTrip: { value: 0 },     // global "intensity" (big hits, phase, astral)
  uLightDir: { value: new THREE.Vector3(0.45, 0.8, 0.4).normalize() },
};

const toonVert = /* glsl */`
${NOISE}
uniform float uTime; uniform float uWobble; uniform float uOutline; uniform float uBoilRate;
varying vec3 vN; varying vec3 vW; varying vec3 vL;
void main(){
  vec3 p = position;
  float bt = floor(uTime * uBoilRate);
  float n = snoise(p * 1.9 + vec3(bt * 3.1, bt * 1.7, bt * 2.3));
  p += normal * (n * uWobble + uOutline);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vW = wp.xyz; vL = position;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const toonFrag = /* glsl */`
uniform vec3 uColor; uniform vec3 uShade; uniform vec3 uRim; uniform vec3 uFlashColor;
uniform vec3 uLightDir; uniform float uFlash; uniform float uTime; uniform float uOpacity; uniform float uIri;
varying vec3 vN; varying vec3 vW; varying vec3 vL;
vec3 pal(float t){ return 0.66 + 0.34*cos(6.28318*(t + vec3(0.0, 0.33, 0.67))); }
void main(){
  vec3 n = normalize(vN);
  vec3 v = normalize(cameraPosition - vW);
  float d = dot(n, uLightDir);
  float band = smoothstep(-0.02, 0.05, d);
  float hi = smoothstep(0.62, 0.68, d);
  vec3 base = mix(uColor, pal(dot(n, vec3(0.6, 0.9, 0.3)) * 0.6 + uTime * 0.05), uIri);
  vec3 col = mix(uShade, base, band);
  col = mix(col, base * 1.08 + 0.06, hi);
  float hatch = sin((gl_FragCoord.x - gl_FragCoord.y) * 0.85 + floor(uTime * 8.0) * 2.1);
  col *= 1.0 - (1.0 - band) * step(0.55, hatch) * 0.09;
  float rim = 1.0 - max(dot(n, v), 0.0);
  col += uRim * smoothstep(0.55, 0.7, rim) * 0.45;
  col = mix(col, uFlashColor, uFlash);
  gl_FragColor = vec4(col, uOpacity);
}`;

const outlineFrag = /* glsl */`
uniform vec3 uColor; uniform float uOpacity;
void main(){ gl_FragColor = vec4(uColor, uOpacity); }`;

export function toonMaterial({ color, shade, rim = 0xffffff, wobble = 0.018, boil = 8, iri = 0, opacity = 1 }) {
  const c = new THREE.Color(color);
  const s = shade !== undefined ? new THREE.Color(shade) : c.clone().multiplyScalar(0.74).lerp(new THREE.Color(0x6a3a92), 0.26);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime, uLightDir: U.uLightDir,
      uColor: { value: c }, uShade: { value: s }, uRim: { value: new THREE.Color(rim) },
      uFlashColor: { value: new THREE.Color(1, 1, 1) }, uFlash: { value: 0 },
      uWobble: { value: wobble }, uOutline: { value: 0 }, uBoilRate: { value: boil },
      uOpacity: { value: opacity }, uIri: { value: iri },
    },
    vertexShader: toonVert, fragmentShader: toonFrag,
    transparent: opacity < 1,
  });
}

const outlineCache = new Map();
export function outlineMaterial(thickness = 0.03, color = 0x26103a, wobble = 0.018) {
  const key = thickness + ':' + color + ':' + wobble;
  if (outlineCache.has(key)) return outlineCache.get(key);
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime, uWobble: { value: wobble }, uOutline: { value: thickness }, uBoilRate: { value: 8 },
      uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 },
    },
    vertexShader: toonVert, fragmentShader: outlineFrag, side: THREE.BackSide,
  });
  outlineCache.set(key, m);
  return m;
}

// Mesh + inverted-hull outline sharing a geometry.
export function inked(geometry, material, thickness = 0.03, wobble) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(geometry, material);
  const o = new THREE.Mesh(geometry, outlineMaterial(thickness, 0x26103a, wobble ?? material.uniforms?.uWobble?.value ?? 0.018));
  g.add(o); g.add(m);
  g.userData.mesh = m; g.userData.outline = o;
  return g;
}

// ---------- Platforms ----------
const platVert = /* glsl */`
${NOISE}
uniform float uTime; uniform float uOutline;
varying vec3 vN; varying vec3 vW; varying vec3 vL;
void main(){
  vec3 p = position;
  float bt = floor(uTime * 6.0);
  p += normal * (snoise(p * 0.7 + bt * 1.3) * 0.035 + uOutline);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vW = wp.xyz; vL = position;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const platFrag = /* glsl */`
${NOISE}
uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform vec3 uLightDir;
uniform float uTime; uniform float uBeat; uniform float uKind; uniform vec2 uSize; uniform float uTopY; uniform float uPattern;
varying vec3 vN; varying vec3 vW; varying vec3 vL;
void main(){
  vec3 n = normalize(vN);
  float d = dot(n, uLightDir);
  float band = smoothstep(-0.02, 0.05, d);
  vec3 col;
  if (vL.y > uTopY - 0.02 && n.y > 0.6) {
    vec2 p = vL.xz;
    float edge = uKind < 0.5 ? uSize.x - length(p) : min(uSize.x - abs(p.x), uSize.y - abs(p.y));
    float w = snoise(vec3(p * 0.25, uTime * 0.15)) * 1.2;
    float pat;
    if (uPattern < 0.5) pat = sin(length(p) * 2.6 - uTime * 1.6 + w * 2.0);
    else if (uPattern < 1.5) pat = sin(atan(p.y, p.x) * 4.0 + length(p) * 1.4 - uTime * 0.9 + w);
    else pat = sin(p.x * 1.6 + w * 2.5) * sin(p.y * 1.6 - w * 2.0 + uTime * 0.6);
    col = mix(uA, uB, smoothstep(-0.15, 0.15, pat));
    col = mix(col, uC, smoothstep(0.85, 0.95, abs(pat)) * 0.5);
    col *= 0.93 + uBeat * 0.1;
    // readable edge: dark ink line then a bright rim
    col = mix(col, vec3(0.16, 0.06, 0.24), smoothstep(0.75, 0.6, edge) * smoothstep(0.38, 0.5, edge));
    col = mix(col, vec3(1.0, 0.97, 0.86), smoothstep(0.38, 0.2, edge));
  } else {
    float s = fract(vL.y * 1.3 + atan(vL.z, vL.x) * 0.95 + uTime * 0.25);
    col = mix(uB, uC, step(0.5, s));
    col = mix(col * 0.62 + vec3(0.12, 0.02, 0.18), col, band);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export function platformMaterial({ a, b, c, kind, size, topY, pattern }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime, uBeat: U.uBeat, uLightDir: U.uLightDir, uOutline: { value: 0 },
      uA: { value: new THREE.Color(a) }, uB: { value: new THREE.Color(b) }, uC: { value: new THREE.Color(c) },
      uKind: { value: kind }, uSize: { value: new THREE.Vector2(size[0], size[1]) }, uTopY: { value: topY },
      uPattern: { value: pattern },
    },
    vertexShader: platVert, fragmentShader: platFrag,
  });
}

// ---------- Morphing background matter ----------
const morphVert = /* glsl */`
${NOISE}
uniform float uTime; uniform float uSeed; uniform float uAmp; uniform float uFreq; uniform float uTwist; uniform float uBeat;
varying vec3 vN; varying vec3 vW; varying float vNz;
void main(){
  vec3 p = position;
  float t = uTime * 0.18 + uSeed * 10.0;
  float n = snoise(p * uFreq + vec3(t, t * 0.7, -t * 0.5));
  float n2 = snoise(p * uFreq * 2.3 - vec3(t * 0.6));
  vNz = n;
  p += normal * (n * uAmp + n2 * uAmp * 0.35) * (1.0 + uBeat * 0.08);
  float a = p.y * uTwist + sin(uTime * 0.2 + uSeed) * uTwist * 20.0;
  p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
  p.x += sin(p.y * 0.04 + uTime * 0.35 + uSeed * 3.0) * uAmp * 1.2 * step(0.0001, uTwist);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const morphFrag = /* glsl */`
uniform float uTime; uniform float uSeed; uniform vec3 uLightDir; uniform float uBeat; uniform float uStripe;
varying vec3 vN; varying vec3 vW; varying float vNz;
vec3 pal(float t){ return 0.64 + 0.36*cos(6.28318*(t + vec3(0.0, 0.33, 0.67))); }
void main(){
  vec3 n = normalize(vN);
  vec3 v = normalize(cameraPosition - vW);
  float d = dot(n, uLightDir);
  float t = vNz * 0.6 + uSeed + uTime * 0.04 + vW.y * 0.004 * uStripe;
  vec3 col = pal(t);
  float s = fract(vNz * 3.0 + vW.y * 0.03 * uStripe - uTime * 0.2);
  col = mix(col, pal(t + 0.3), step(0.5, s) * 0.4);
  col *= mix(0.78, 1.05, smoothstep(-0.1, 0.1, d));
  float rim = 1.0 - max(dot(n, v), 0.0);
  col = mix(col, vec3(0.16, 0.05, 0.25), smoothstep(0.74, 0.82, rim) * 0.6);
  col += uBeat * 0.05;
  // dreamy aerial haze pushes the far matter back behind the fighters
  float fog = smoothstep(50.0, 240.0, length(vW - cameraPosition)) * 0.38;
  col = mix(col, vec3(0.95, 0.88, 0.97), fog);
  gl_FragColor = vec4(col, 1.0);
}`;
export function morphMaterial({ seed = 0, amp = 3, freq = 0.08, twist = 0, stripe = 1 }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime, uBeat: U.uBeat, uLightDir: U.uLightDir,
      uSeed: { value: seed }, uAmp: { value: amp }, uFreq: { value: freq }, uTwist: { value: twist }, uStripe: { value: stripe },
    },
    vertexShader: morphVert, fragmentShader: morphFrag,
  });
}

// ---------- Sky / void ----------
export function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uBeat: U.uBeat, uTrip: U.uTrip },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      ${NOISE}
      uniform float uTime; uniform float uBeat; uniform float uTrip;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float t = uTime * 0.045;
        vec3 q = d * 1.05;
        float w1 = snoise(q + vec3(0.0, 0.0, t));
        float w2 = snoise(q * 1.7 + vec3(w1 * 1.4, t * 1.3, 0.0));
        float f = snoise(q * 1.1 + vec3(w2 * 1.8, w1 * 1.8, t));
        float bands = f * 1.1 + d.y * 0.9 + uTime * 0.025 + uTrip * 0.3;
        vec3 col = pastel(bands);
        float st = abs(fract(bands * 2.5) - 0.5);
        col = mix(col, col * 0.82 + vec3(0.05, 0.0, 0.1), smoothstep(0.42, 0.47, st) * 0.6);
        // the void below: a slow pastel vortex sinking into violet
        float below = smoothstep(0.05, -0.75, d.y);
        float r = length(d.xz);
        float ang = atan(d.z, d.x);
        float sp = sin(ang * 5.0 + r * 14.0 - uTime * 1.3 + f * 2.0);
        vec3 vort = mix(vec3(0.22, 0.07, 0.36), pastel(r * 1.5 - uTime * 0.1), smoothstep(-0.2, 0.9, sp) * (0.4 + r * 0.6));
        vort = mix(vort, vec3(0.08, 0.02, 0.16), smoothstep(0.35, 0.0, r));
        col = mix(col, vort, below);
        col *= 0.96 + uBeat * 0.06;
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false,
  });
}

// Translucent rainbow spirit material (astral hand, phase ghosts)
export function spiritMaterial(opacity = 0.6) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uOpacity: { value: opacity } },
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vW;
      void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vW = wp.xyz; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform float uOpacity; varying vec3 vN; varying vec3 vW;
      vec3 pal(float t){ return 0.6 + 0.4*cos(6.28318*(t + vec3(0.0, 0.33, 0.67))); }
      void main(){
        vec3 v = normalize(cameraPosition - vW);
        float rim = 1.0 - abs(dot(normalize(vN), v));
        vec3 col = pal(rim * 1.5 + uTime * 0.6 + vW.y * 0.2);
        gl_FragColor = vec4(col, uOpacity * (0.35 + rim * 0.9));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

// Unifies keyboard+mouse and touch into one per-frame sample.
const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'jump', ShiftLeft: 'dash', ShiftRight: 'dash', KeyF: 'guard', KeyQ: 'guard', KeyL: 'guard',
  KeyJ: 'light', KeyK: 'heavy', KeyE: 'astral', KeyI: 'astral', Tab: 'lock', KeyR: 'lock', Escape: 'pause', KeyP: 'pause',
};
const EDGES = ['light', 'heavy', 'dash', 'jump', 'astral', 'lock', 'pause'];

export class Input {
  constructor(canvas, touchRoot) {
    this.canvas = canvas; this.touchRoot = touchRoot;
    this.held = new Set(); this.edges = new Set();
    this.lookX = 0; this.lookY = 0; this.sens = 1;
    this.stick = { x: 0, y: 0 }; this.touchMode = false; this.enabled = false;
    this.pointerLocked = false; this.lockFailed = false;
    this.bindKeyboard(); this.bindMouse(); this.bindTouch();
  }
  press(a) { if (!this.held.has(a)) this.edges.add(a); this.held.add(a); }
  release(a) { this.held.delete(a); }

  bindKeyboard() {
    addEventListener('keydown', (e) => {
      const a = KEYMAP[e.code]; if (!a) return;
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.repeat) return;
      this.press(a);
    });
    addEventListener('keyup', (e) => { const a = KEYMAP[e.code]; if (a) this.release(a); });
    addEventListener('blur', () => { this.held.clear(); });
  }

  bindMouse() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('mousedown', (e) => {
      if (this.touchMode || !this.enabled) return;
      if (!this.pointerLocked && !this.lockFailed) { this.requestLock(); return; } // first click only captures the mouse
      const a = e.button === 0 ? 'light' : e.button === 2 ? 'heavy' : e.button === 1 ? 'lock' : (e.button === 3 || e.button === 4) ? 'mguard' : null;
      if (a) { e.preventDefault(); this.press(a); }
    });
    addEventListener('mouseup', (e) => {
      const a = e.button === 0 ? 'light' : e.button === 2 ? 'heavy' : e.button === 1 ? 'lock' : (e.button === 3 || e.button === 4) ? 'mguard' : null;
      if (a) this.release(a);
    });
    addEventListener('mousemove', (e) => {
      if (this.touchMode || !this.enabled) return;
      if (this.pointerLocked || this.lockFailed) { this.lookX += e.movementX * 0.0024 * this.sens; this.lookY += e.movementY * 0.0024 * this.sens; }
    });
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === c; });
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; });
  }
  requestLock() {
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && p.catch) p.catch(() => { this.lockFailed = true; });
    } catch (e) { this.lockFailed = true; }
  }
  exitLock() { if (document.pointerLockElement) document.exitPointerLock?.(); }

  bindTouch() {
    const root = this.touchRoot;
    const base = root.querySelector('.stick-base'), knob = root.querySelector('.stick-knob');
    const ptrs = new Map();
    const R = 58;
    const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
    root.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      this.touchMode = true;
      e.preventDefault();
      const btn = e.target.closest('[data-btn]');
      if (btn) {
        const a = btn.dataset.btn;
        ptrs.set(e.pointerId, { kind: 'btn', a, el: btn });
        btn.classList.add('down');
        this.press(a);
        root.setPointerCapture?.(e.pointerId);
        return;
      }
      if (e.clientX < innerWidth * 0.45 && ![...ptrs.values()].some(p => p.kind === 'stick')) {
        ptrs.set(e.pointerId, { kind: 'stick', ox: e.clientX, oy: e.clientY });
        base.style.left = e.clientX + 'px'; base.style.top = e.clientY + 'px'; base.classList.add('on');
        setKnob(0, 0);
      } else ptrs.set(e.pointerId, { kind: 'look', x: e.clientX, y: e.clientY });
      root.setPointerCapture?.(e.pointerId);
    }, { passive: false });
    root.addEventListener('pointermove', (e) => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      e.preventDefault();
      if (p.kind === 'stick') {
        let dx = e.clientX - p.ox, dy = e.clientY - p.oy; const d = Math.hypot(dx, dy);
        if (d > R) { // the stick follows a dragging thumb
          p.ox += dx / d * (d - R); p.oy += dy / d * (d - R);
          base.style.left = p.ox + 'px'; base.style.top = p.oy + 'px';
          dx = dx / d * R; dy = dy / d * R;
        }
        setKnob(dx, dy);
        const m = Math.min(1, Math.hypot(dx, dy) / R);
        const dead = 0.12;
        this.stick.x = (dx / R) * (m < dead ? 0 : 1); this.stick.y = (-dy / R) * (m < dead ? 0 : 1);
      } else if (p.kind === 'look') {
        this.lookX += (e.clientX - p.x) * 0.0062 * this.sens; this.lookY += (e.clientY - p.y) * 0.0048 * this.sens;
        p.x = e.clientX; p.y = e.clientY;
      }
    }, { passive: false });
    const end = (e) => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      ptrs.delete(e.pointerId);
      if (p.kind === 'btn') { p.el.classList.remove('down'); this.release(p.a); }
      if (p.kind === 'stick') { this.stick.x = 0; this.stick.y = 0; base.classList.remove('on'); setKnob(0, 0); }
    };
    root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
    addEventListener('touchstart', () => { this.touchMode = true; }, { passive: true });
  }

  sample() {
    const h = this.held;
    let x = (h.has('right') ? 1 : 0) - (h.has('left') ? 1 : 0), y = (h.has('up') ? 1 : 0) - (h.has('down') ? 1 : 0);
    if (x || y) { const m = Math.hypot(x, y); x /= m; y /= m; }
    if (this.stick.x || this.stick.y) { x = this.stick.x; y = this.stick.y; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } }
    const e = this.edges;
    const s = {
      x, y, lookX: this.lookX, lookY: this.lookY,
      light: e.has('light'), heavyDown: e.has('heavy'), heavy: h.has('heavy'),
      guard: h.has('guard') || h.has('mguard'), dash: e.has('dash'), jump: e.has('jump'), astral: e.has('astral'),
      lock: e.has('lock'), pause: e.has('pause'),
    };
    e.clear(); this.lookX = 0; this.lookY = 0;
    return s;
  }
}

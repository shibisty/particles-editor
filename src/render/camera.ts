/** Minimal column-major mat4 helpers and an orbit camera. */

export type Mat4 = Float32Array;

export function perspective(fovy: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

export function lookAt(eye: number[], target: number[], up: number[]): Mat4 {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz) || 1;
  zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1;
  xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx; m[1] = yx; m[2] = zx;
  m[4] = xy; m[5] = yy; m[6] = zy;
  m[8] = xz; m[9] = yz; m[10] = zz;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}

export class OrbitCamera {
  yaw = 0.6;
  pitch = 0.35;
  dist = 6;
  target: [number, number, number] = [0, 1, 0];
  fov = (50 * Math.PI) / 180;
  near = 0.03;
  far = 400;
  aspect = 1;
  view: Mat4 = new Float32Array(16);
  proj: Mat4 = new Float32Array(16);
  eye = [0, 0, 0];
  right = [1, 0, 0];
  up = [0, 1, 0];
  forward = [0, 0, -1];

  update(aspect: number): void {
    this.aspect = aspect;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
    this.dist = Math.max(0.2, Math.min(200, this.dist));
    const cp = Math.cos(this.pitch);
    this.eye = [
      this.target[0] + this.dist * cp * Math.sin(this.yaw),
      this.target[1] + this.dist * Math.sin(this.pitch),
      this.target[2] + this.dist * cp * Math.cos(this.yaw),
    ];
    this.view = lookAt(this.eye, this.target, [0, 1, 0]);
    this.proj = perspective(this.fov, aspect, this.near, this.far);
    const v = this.view;
    this.right = [v[0], v[4], v[8]];
    this.up = [v[1], v[5], v[9]];
    this.forward = [-v[2], -v[6], -v[10]];
  }

  /** Mouse/touch controls on an element. Returns a disposer. */
  attach(el: HTMLElement): () => void {
    let mode: 'rotate' | 'pan' | null = null;
    let lx = 0, ly = 0;
    const down = (e: PointerEvent) => {
      mode = e.button === 0 && !e.shiftKey ? 'rotate' : 'pan';
      lx = e.clientX;
      ly = e.clientY;
      el.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (!mode) return;
      const dx = e.clientX - lx, dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      if (mode === 'rotate') {
        this.yaw -= dx * 0.006;
        this.pitch += dy * 0.006;
      } else {
        const k = this.dist * 0.0018;
        for (let i = 0; i < 3; i++) this.target[i] += (-this.right[i] * dx + this.up[i] * dy) * k;
      }
    };
    const up = (e: PointerEvent) => {
      mode = null;
      try { el.releasePointerCapture(e.pointerId); } catch { /* */ }
    };
    const wheel = (e: WheelEvent) => {
      this.dist *= Math.exp(e.deltaY * 0.001);
      e.preventDefault();
    };
    const ctx = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', ctx);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', ctx);
    };
  }
}

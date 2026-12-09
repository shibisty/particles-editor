/**
 * Runtime helpers reachable from compiled graphs as `ctx.P`.
 * Gradients and curves are parsed once (blueprint state) into look-up tables.
 */

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseColor(input: string): RGBA {
  let s = String(input || '').trim();
  if (!s) return { r: 1, g: 1, b: 1, a: 1 };
  if (s[0] === '#') s = s.slice(1);
  if (/^[0-9a-f]{3,4}$/i.test(s)) s = s.split('').map((c) => c + c).join('');
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) {
    const n = (i: number) => parseInt(s.slice(i, i + 2), 16) / 255;
    return { r: srgbToLinear(n(0)), g: srgbToLinear(n(2)), b: srgbToLinear(n(4)), a: s.length === 8 ? n(6) : 1 };
  }
  const m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    return { r: srgbToLinear((p[0] || 0) / 255), g: srgbToLinear((p[1] || 0) / 255), b: srgbToLinear((p[2] || 0) / 255), a: p.length > 3 ? p[3] : 1 };
  }
  return { r: 1, g: 1, b: 1, a: 1 };
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

const LUT = 256;

/**
 * Gradient: "0:#fff8e0, 0.3:#ff9020, 0.7:#40302880, 1:#20202000".
 * Stops "pos:colour"; colour may have alpha (#rrggbbaa). Optional "*k" after a colour multiplies
 * RGB (HDR glow): "0:#ffd080*4".
 * Returns a Float32Array LUT of 256×4 (linear RGBA).
 */
export function gradient(spec: string): Float32Array {
  const stops = String(spec || '')
    .split(/[,;]\s*(?=[\d.]+\s*:)/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const i = x.indexOf(':');
      const pos = parseFloat(x.slice(0, i));
      let col = x.slice(i + 1).trim();
      let mul = 1;
      const star = col.indexOf('*');
      if (star >= 0) {
        mul = parseFloat(col.slice(star + 1)) || 1;
        col = col.slice(0, star).trim();
      }
      const c = parseColor(col);
      return { pos: Math.min(1, Math.max(0, pos || 0)), r: c.r * mul, g: c.g * mul, b: c.b * mul, a: c.a };
    })
    .sort((a, b) => a.pos - b.pos);
  if (!stops.length) stops.push({ pos: 0, r: 1, g: 1, b: 1, a: 1 });
  const out = new Float32Array(LUT * 4);
  for (let i = 0; i < LUT; i++) {
    const t = i / (LUT - 1);
    let k = 0;
    while (k < stops.length - 1 && stops[k + 1].pos < t) k++;
    const A = stops[k];
    const B = stops[Math.min(k + 1, stops.length - 1)];
    const f = B.pos > A.pos ? Math.min(1, Math.max(0, (t - A.pos) / (B.pos - A.pos))) : 0;
    out[i * 4] = A.r + (B.r - A.r) * f;
    out[i * 4 + 1] = A.g + (B.g - A.g) * f;
    out[i * 4 + 2] = A.b + (B.b - A.b) * f;
    out[i * 4 + 3] = A.a + (B.a - A.a) * f;
  }
  return out;
}

/** Index into a gradient LUT for t in 0..1 (clamped). */
export function gi(t: number): number {
  const i = (t <= 0 ? 0 : t >= 1 ? LUT - 1 : (t * (LUT - 1)) | 0) * 4;
  return i;
}

/** Curves (0..1 → 0..1). Custom: "0:0, 0.2:1, 1:0" (piecewise linear, smoothed). */
export function curve(kind: string, custom?: string): Float32Array {
  const out = new Float32Array(LUT);
  let pts: [number, number][] | null = null;
  if (kind === 'custom') {
    pts = String(custom || '0:0,1:1')
      .split(',')
      .map((p) => p.split(':').map((v) => parseFloat(v)) as [number, number])
      .filter((p) => p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .sort((a, b) => a[0] - b[0]);
    if (!pts.length) pts = [[0, 0], [1, 1]];
  }
  for (let i = 0; i < LUT; i++) {
    const t = i / (LUT - 1);
    let y = t;
    switch (kind) {
      case 'linear': y = t; break;
      case 'inverse': y = 1 - t; break;
      case 'easeIn': y = t * t; break;
      case 'easeOut': y = 1 - (1 - t) * (1 - t); break;
      case 'easeInOut': y = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; break;
      case 'smoothstep': y = t * t * (3 - 2 * t); break;
      case 'bell': y = Math.sin(Math.PI * t); break;
      case 'fadeInOut': y = Math.min(1, t / 0.15, (1 - t) / 0.35); break;
      case 'sqrt': y = Math.sqrt(t); break;
      case 'grow': y = 1 - Math.exp(-6 * t); break;
      case 'shrink': y = Math.exp(-4 * t); break;
      case 'custom': {
        const p = pts!;
        if (t <= p[0][0]) y = p[0][1];
        else if (t >= p[p.length - 1][0]) y = p[p.length - 1][1];
        else {
          let k = 0;
          while (k < p.length - 1 && p[k + 1][0] < t) k++;
          const a = p[k], b = p[k + 1];
          let f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
          f = f * f * (3 - 2 * f);
          y = a[1] + (b[1] - a[1]) * f;
        }
        break;
      }
    }
    out[i] = y;
  }
  return out;
}

export function ci(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? LUT - 1 : (t * (LUT - 1)) | 0;
}

/**
 * Black-body colour for a temperature in Kelvin (Tanner Helland's fit), linear RGB 0..1.
 * Below ~800 K a body barely glows: intensity is scaled by a Stefan–Boltzmann-like ramp,
 * so cooling fire fades into dark smoke.
 */
const BB = new Float32Array(512 * 3);
(function buildBlackbody() {
  for (let i = 0; i < 512; i++) {
    const K = 500 + (i / 511) * 11500;
    const t = K / 100;
    let r, g, b;
    if (t <= 66) {
      r = 255;
      g = 99.4708025861 * Math.log(t) - 161.1195681661;
      b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    } else {
      r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
      g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
      b = 255;
    }
    const cl = (v: number) => srgbToLinear(Math.min(255, Math.max(0, v)) / 255);
    BB[i * 3] = cl(r);
    BB[i * 3 + 1] = cl(g);
    BB[i * 3 + 2] = cl(b);
  }
})();

export function blackbody(K: number, out: Float32Array, o: number): void {
  const i = Math.min(511, Math.max(0, ((K - 500) / 11500) * 511)) | 0;
  out[o] = BB[i * 3];
  out[o + 1] = BB[i * 3 + 1];
  out[o + 2] = BB[i * 3 + 2];
}

/** Glow intensity 0..1 for temperature (smooth ramp between t0 and t1). */
export function glow(K: number, t0: number, t1: number): number {
  const x = Math.min(1, Math.max(0, (K - t0) / Math.max(1, t1 - t0)));
  return x * x * x * x;
}

export function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export const lib = { gradient, gi, curve, ci, blackbody, glow, rand, parseColor };
export type Lib = typeof lib;

/**
 * WebGL2 renderer.
 *  - HDR scene target (RGBA16F) → bloom (prefilter + downsample/upsample chain) → ACES tonemap.
 *  - Particles: instanced quads; billboard, stretched (velocity-aligned, Unity "Stretched
 *    Billboard"), horizontal, vertical; sprite-sheet atlas animation; one blend equation
 *    (ONE, ONE_MINUS_SRC_ALPHA) where additive particles write alpha 0.
 *  - Sphere impostors (lit) for fluids and colliders.
 *  - Screen-space fluid surface (after Splash): sphere depth → bilateral depth smoothing →
 *    thickness → normals from depth, Fresnel reflection, refraction of the scene,
 *    Beer–Lambert absorption.
 *  - Trails as camera-facing ribbons built on the CPU.
 */

import { OrbitCamera } from './camera';
import { TextureBank } from './textures';
import { parseColor } from '../sim/lib';
import type { Emitter } from '../sim/Emitter';
import type { World } from '../sim/World';

const FS_TRI = `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const PARTICLE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in float aSize;
layout(location=2) in vec4 aColor;
layout(location=3) in vec3 aVel;
layout(location=4) in float aRot;
layout(location=5) in float aFrame;
uniform mat4 uView, uProj;
uniform vec3 uCamPos;
uniform int uMode;
uniform vec2 uTiles;
uniform float uLength, uSpeedScale;
out vec2 vUV;
out vec4 vColor;
out vec2 vLocal;
void main() {
  int id = gl_VertexID;
  vec2 c = vec2(float(id & 1) * 2.0 - 1.0, float(id >> 1) * 2.0 - 1.0);
  vec3 right = vec3(uView[0][0], uView[1][0], uView[2][0]);
  vec3 up = vec3(uView[0][1], uView[1][1], uView[2][1]);
  float h = aSize * 0.5;
  float cs = cos(aRot), sn = sin(aRot);
  vec2 rc = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs);
  vec3 wp;
  if (uMode == 1) {
    float sp = length(aVel);
    if (sp > 1e-4) {
      vec3 dir = aVel / sp;
      vec3 side = normalize(cross(dir, aPos - uCamPos) + vec3(1e-6));
      float len = aSize * (uLength + uSpeedScale * sp);
      wp = aPos + side * c.x * h + dir * (c.y * 0.5 - 0.5) * len;
      rc = c;
    } else {
      wp = aPos + (right * rc.x + up * rc.y) * h;
    }
  } else if (uMode == 2) {
    wp = aPos + (vec3(1.0, 0.0, 0.0) * rc.x + vec3(0.0, 0.0, -1.0) * rc.y) * h;
  } else if (uMode == 3) {
    vec3 r = normalize(vec3(right.x, 0.0, right.z) + vec3(1e-6));
    wp = aPos + (r * rc.x + vec3(0.0, 1.0, 0.0) * rc.y) * h;
  } else {
    wp = aPos + (right * rc.x + up * rc.y) * h;
  }
  gl_Position = uProj * uView * vec4(wp, 1.0);
  vec2 luv = c * 0.5 + 0.5;
  float cols = max(1.0, uTiles.x);
  float f = floor(aFrame + 0.5);
  float col = mod(f, cols);
  float row = floor(f / cols);
  vUV = vec2((col + luv.x) / cols, (row + 1.0 - luv.y) / max(1.0, uTiles.y));
  vColor = aColor;
  vLocal = c;
}`;

const PARTICLE_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uIntensity, uAdditive;
in vec2 vUV;
in vec4 vColor;
in vec2 vLocal;
out vec4 o;
void main() {
  vec4 t = texture(uTex, vUV);
  vec4 c = t * vColor;
  float a = clamp(c.a, 0.0, 1.0);
  o = vec4(c.rgb * a * uIntensity, a * (1.0 - uAdditive));
}`;

const SPHERE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in float aSize;
layout(location=2) in vec4 aColor;
uniform mat4 uView, uProj;
uniform float uScale;
out vec3 vCenter;
out float vRad;
out vec2 vC;
out vec4 vColor;
void main() {
  int id = gl_VertexID;
  vec2 c = vec2(float(id & 1) * 2.0 - 1.0, float(id >> 1) * 2.0 - 1.0);
  vec4 cv = uView * vec4(aPos, 1.0);
  vRad = aSize * 0.5 * uScale;
  vCenter = cv.xyz;
  vC = c;
  vColor = aColor;
  gl_Position = uProj * (cv + vec4(c * vRad, 0.0, 0.0));
}`;

const SPHERE_FS = `#version 300 es
precision highp float;
uniform mat4 uProj;
uniform vec3 uLight;
uniform int uPass; // 0 lit, 1 linear depth, 2 thickness
uniform vec3 uPL, uPLColor; // point light (view space), colour × intensity
uniform float uPLRange, uAmb, uDir;
in vec3 vCenter;
in float vRad;
in vec2 vC;
in vec4 vColor;
out vec4 o;
void main() {
  float r2 = dot(vC, vC);
  if (r2 > 1.0) discard;
  float z = sqrt(1.0 - r2);
  if (uPass == 2) { o = vec4(2.0 * z * vRad, 0.0, 0.0, 1.0); return; }
  vec3 n = vec3(vC, z);
  vec3 pv = vCenter + n * vRad;
  vec4 clip = uProj * vec4(pv, 1.0);
  gl_FragDepth = (clip.z / clip.w) * 0.5 + 0.5;
  if (uPass == 1) { o = vec4(-pv.z, 0.0, 0.0, 1.0); return; }
  float d = max(dot(n, uLight), 0.0);
  vec3 h = normalize(uLight + vec3(0.0, 0.0, 1.0));
  float s = pow(max(dot(n, h), 0.0), 40.0);
  vec3 col = vColor.rgb * (uAmb + uDir * d) + vec3(s * 0.35 * uDir * step(0.5, uDir));
  if (uPLRange > 0.0) {
    vec3 lp = uPL - pv;
    float dl = length(lp);
    vec3 l = lp / max(dl, 1e-4);
    float att = 1.0 / (1.0 + (dl / uPLRange) * (dl / uPLRange) * 4.0);
    float wrap = max((dot(n, l) + 0.35) / 1.35, 0.0);
    col += uPLColor * att * vColor.rgb * wrap;
  }
  o = vec4(col, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uDepth;
uniform vec2 uDir;
uniform float uFalloff, uWorldPx;
in vec2 vUV;
out vec4 o;
void main() {
  float d0 = texture(uDepth, vUV).r;
  if (d0 >= 1000.0) { o = vec4(d0); return; }
  // tap spacing follows the projected particle radius: near particles are blurred over more pixels
  float step = clamp(uWorldPx / d0, 1.0, 2.5);
  float sum = 0.0, wsum = 0.0;
  for (int i = -10; i <= 10; i++) {
    float s = texture(uDepth, vUV + uDir * float(i) * step).r;
    if (s >= 1000.0) continue;
    float r = float(i) / 6.0;
    float dd = (s - d0) * uFalloff;
    float w = exp(-r * r) * exp(-dd * dd);
    sum += s * w;
    wsum += w;
  }
  o = vec4(sum / max(wsum, 1e-5));
}`;

const FLUID_FS = `#version 300 es
precision highp float;
uniform sampler2D uDepth, uThick, uScene;
uniform vec2 uTexel;
uniform float uTanHalf, uAspect;
uniform vec3 uAbsorb, uLight, uSkyTop, uSkyHorizon, uFluid;
uniform mat3 uInvViewRot;
uniform int uSolid;
uniform vec3 uPL, uPLColor;
uniform float uPLRange;
in vec2 vUV;
out vec4 o;
vec3 viewPos(vec2 uv, float z) {
  vec2 ndc = uv * 2.0 - 1.0;
  return vec3(ndc.x * uTanHalf * uAspect * z, ndc.y * uTanHalf * z, -z);
}
void main() {
  float z = texture(uDepth, vUV).r;
  if (z >= 1000.0) discard;
  vec3 P = viewPos(vUV, z);
  float zr = texture(uDepth, vUV + vec2(uTexel.x, 0.0)).r;
  float zl = texture(uDepth, vUV - vec2(uTexel.x, 0.0)).r;
  float zu = texture(uDepth, vUV + vec2(0.0, uTexel.y)).r;
  float zd = texture(uDepth, vUV - vec2(0.0, uTexel.y)).r;
  vec3 ddx = viewPos(vUV + vec2(uTexel.x, 0.0), zr) - P;
  vec3 ddx2 = P - viewPos(vUV - vec2(uTexel.x, 0.0), zl);
  if (abs(ddx2.z) < abs(ddx.z) || zr >= 1000.0) ddx = ddx2;
  vec3 ddy = viewPos(vUV + vec2(0.0, uTexel.y), zu) - P;
  vec3 ddy2 = P - viewPos(vUV - vec2(0.0, uTexel.y), zd);
  if (abs(ddy2.z) < abs(ddy.z) || zu >= 1000.0) ddy = ddy2;
  vec3 n = normalize(cross(ddx, ddy));
  if (n.z < 0.0) n = -n;
  vec3 V = normalize(-P);
  if (uSolid == 1) {
    // opaque smooth material (wax, clay): albedo = fluid colour, lit by the point light
    vec3 albedo = uFluid;
    vec3 col = albedo * (0.05 + 0.12 * max(dot(n, uLight), 0.0));
    if (uPLRange > 0.0) {
      vec3 lp = uPL - P;
      float dl = length(lp);
      vec3 l = lp / max(dl, 1e-4);
      float att = 1.0 / (1.0 + (dl / uPLRange) * (dl / uPLRange) * 4.0);
      float wrap = max((dot(n, l) + 0.5) / 1.5, 0.0);
      float sp = pow(max(dot(n, normalize(l + V)), 0.0), 24.0) * 0.15;
      // translucency (wax, soap): light near the flame scatters through regardless of the normal
      float sss = att * att * 0.28;
      col += uPLColor * att * (albedo * wrap + sp) + uPLColor * albedo * albedo * sss;
    } else {
      col = albedo * (0.25 + 0.75 * max(dot(n, uLight), 0.0));
    }
    o = vec4(col, 1.0);
    return;
  }
  float thick = texture(uThick, vUV).r;
  vec2 ruv = clamp(vUV + n.xy * 0.04 * min(thick, 1.5), vec2(0.001), vec2(0.999));
  vec3 refr = texture(uScene, ruv).rgb;
  vec3 trans = exp(-uAbsorb * thick * 1.5);
  vec3 Rw = uInvViewRot * reflect(-V, n);
  vec3 sky = Rw.y > 0.0 ? mix(uSkyHorizon, uSkyTop, pow(Rw.y, 0.5)) : uSkyHorizon * 0.35;
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  vec3 H = normalize(uLight + V);
  float spec = pow(max(dot(n, H), 0.0), 220.0) * 2.5;
  float diff = 0.35 + 0.65 * max(dot(n, uLight), 0.0);
  float cover = 1.0 - dot(trans, vec3(0.3333));
  vec3 body = refr * trans + uFluid * diff * cover * 0.55;
  vec3 col = mix(body, sky, F) + spec;
  o = vec4(col, 1.0);
}`;

const WATER_VS = `#version 300 es
uniform mat4 uView, uProj;
uniform float uLevel, uExtent;
uniform vec2 uCenter;
out vec3 vW;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1) * 2.0 - 1.0, float(gl_VertexID >> 1) * 2.0 - 1.0);
  vW = vec3(uCenter.x + c.x * uExtent, uLevel, uCenter.y + c.y * uExtent);
  gl_Position = uProj * uView * vec4(vW, 1.0);
}`;

const WATER_FS = `#version 300 es
precision highp float;
uniform vec3 uCam, uLight, uDeep, uSkyTop, uSkyHorizon, uBg;
uniform vec4 uRip[24];
uniform int uN, uUseMap;
uniform float uSpeed, uLen, uDecay, uChop, uTime, uHalf;
uniform sampler2D uMap;
in vec3 vW;
out vec4 o;
float gFade = 1.0;
float height(vec2 p) {
  float h = 0.0;
  if (uUseMap == 1) {
    vec2 uv = p / uHalf * 0.5 + 0.5;
    vec2 edge = smoothstep(vec2(0.0), vec2(0.04), uv) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - uv);
    h += texture(uMap, clamp(uv, 0.0, 1.0)).r * edge.x * edge.y * gFade;
  } else for (int i = 0; i < 24; i++) {
    if (i >= uN) break;
    vec4 r = uRip[i];
    float tau = r.z;
    float d = length(p - r.xy);
    float front = uSpeed * tau;
    float x = d - front;
    float w = uLen * (1.0 + tau * 1.5);
    float env = exp(-uDecay * tau) * exp(-x * x / (w * w)) / (1.0 + d * 12.0);
    h += r.w * env * cos(6.2831853 * x / uLen);
  }
  // gentle ambient chop
  h += uChop * 0.0006 * (sin(p.x * 23.0 + uTime * 1.7) * sin(p.y * 19.0 - uTime * 1.3) + 0.5 * sin((p.x + p.y) * 41.0 + uTime * 2.3));
  return h;
}
void main() {
  float e = uUseMap == 1 ? max(0.0015, uHalf / 1024.0) : 0.0015;
  vec2 p = vW.xz;
  // far ripples are under-sampled (moiré in the highlight): fade them with distance
  gFade = 1.0 / (1.0 + max(0.0, length(uCam - vW) - 2.0) * 0.6);
  float h0 = height(p);
  vec3 n = normalize(vec3(-(height(p + vec2(e, 0.0)) - h0) / e, 1.0, -(height(p + vec2(0.0, e)) - h0) / e));
  vec3 V = normalize(uCam - vW);
  vec3 R = reflect(-V, n);
  vec3 sky = R.y > 0.0 ? mix(uSkyHorizon, uSkyTop, pow(R.y, 0.6)) : uSkyHorizon * 0.5;
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  float spec = pow(max(dot(R, uLight), 0.0), 600.0) * 2.0;
  vec3 col = mix(uDeep, sky, F) + spec;
  float dist = length(uCam - vW);
  col = mix(col, uBg, 1.0 - exp(-dist * 0.12));
  o = vec4(col, 1.0);
}`;

const RIPPLE_VS = `#version 300 es
layout(location=0) in vec4 aRip; // x, z, age, amp
uniform float uSpeed, uLen, uHalf;
out vec2 vOff;
out vec4 vRip;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1) * 2.0 - 1.0, float(gl_VertexID >> 1) * 2.0 - 1.0);
  float tau = aRip.z;
  float ext = uSpeed * tau + 3.0 * uLen * (1.0 + tau * 1.5);
  vOff = c * ext;
  vRip = aRip;
  gl_Position = vec4((aRip.xy + vOff) / uHalf, 0.0, 1.0);
}`;

const RIPPLE_FS = `#version 300 es
precision highp float;
uniform float uSpeed, uLen, uDecay;
in vec2 vOff;
in vec4 vRip;
out vec4 o;
void main() {
  float tau = vRip.z;
  float d = length(vOff);
  float x = d - uSpeed * tau;
  float w = uLen * (1.0 + tau * 1.5);
  float env = exp(-uDecay * tau) * exp(-x * x / (w * w)) / (1.0 + d * 12.0);
  o = vec4(vRip.w * env * cos(6.2831853 * x / uLen), 0.0, 0.0, 0.0);
}`;

const LINE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aColor;
uniform mat4 uView, uProj;
out vec4 vColor;
void main() { vColor = aColor; gl_Position = uProj * uView * vec4(aPos, 1.0); }`;

const LINE_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 o;
void main() { o = vec4(vColor.rgb * vColor.a, vColor.a); }`;

const TRAIL_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aColor;
layout(location=2) in float aV;
uniform mat4 uView, uProj;
out vec4 vColor;
out float vV;
void main() { vColor = aColor; vV = aV; gl_Position = uProj * uView * vec4(aPos, 1.0); }`;

const TRAIL_FS = `#version 300 es
precision highp float;
uniform float uAdditive, uIntensity;
in vec4 vColor;
in float vV;
out vec4 o;
void main() {
  float a = clamp(vColor.a, 0.0, 1.0) * (1.0 - vV * vV);
  o = vec4(vColor.rgb * a * uIntensity, a * (1.0 - uAdditive));
}`;

const PREFILTER_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold;
in vec2 vUV;
out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUV + uTexel * vec2(-0.5, -0.5)).rgb + texture(uSrc, vUV + uTexel * vec2(0.5, -0.5)).rgb
         + texture(uSrc, vUV + uTexel * vec2(-0.5, 0.5)).rgb + texture(uSrc, vUV + uTexel * vec2(0.5, 0.5)).rgb;
  c *= 0.25;
  float br = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.5;
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-5);
  float contrib = max(soft, br - uThreshold) / max(br, 1e-5);
  o = vec4(min(c * contrib, vec3(60.0)), 1.0);
}`;

const DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
in vec2 vUV;
out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUV).rgb * 4.0;
  c += texture(uSrc, vUV + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, vUV + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture(uSrc, vUV + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture(uSrc, vUV + uTexel * vec2(1.0, 1.0)).rgb;
  o = vec4(c / 8.0, 1.0);
}`;

const UP_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
in vec2 vUV;
out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUV).rgb * 4.0;
  c += (texture(uSrc, vUV + uTexel * vec2(-1.0, 0.0)).rgb + texture(uSrc, vUV + uTexel * vec2(1.0, 0.0)).rgb
      + texture(uSrc, vUV + uTexel * vec2(0.0, -1.0)).rgb + texture(uSrc, vUV + uTexel * vec2(0.0, 1.0)).rgb) * 2.0;
  c += texture(uSrc, vUV + uTexel * vec2(-1.0, -1.0)).rgb + texture(uSrc, vUV + uTexel * vec2(1.0, -1.0)).rgb
     + texture(uSrc, vUV + uTexel * vec2(-1.0, 1.0)).rgb + texture(uSrc, vUV + uTexel * vec2(1.0, 1.0)).rgb;
  o = vec4(c / 16.0, 1.0);
}`;

const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene, uBloom;
uniform float uBloomStrength, uExposure;
in vec2 vUV;
out vec4 o;
vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
void main() {
  vec3 c = texture(uScene, vUV).rgb + texture(uBloom, vUV).rgb * uBloomStrength;
  c = aces(c * uExposure);
  o = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

const FLOATS = 13;

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly camera = new OrbitCamera();
  private tex: TextureBank;
  private progs: Record<string, Prog> = {};
  private vao: WebGLVertexArrayObject;
  private instBuf: WebGLBuffer;
  private inst = new Float32Array(FLOATS * 1024);
  private lineVao: WebGLVertexArrayObject;
  private lineBuf: WebGLBuffer;
  private trailVao: WebGLVertexArrayObject;
  private trailBuf: WebGLBuffer;
  private trail = new Float32Array(8 * 6 * 1024);
  private emptyVao: WebGLVertexArrayObject;
  private floatOK: boolean;
  private w = 0;
  private h = 0;
  private hdr!: Target;
  private depthRb!: WebGLRenderbuffer;
  private copy!: Target;
  private bloom: Target[] = [];
  private fluidDepth!: Target;
  private fluidBlur!: Target;
  private fluidThick!: Target;
  private fluidFb!: WebGLFramebuffer;
  private ripVao!: WebGLVertexArrayObject;
  private ripBuf!: WebGLBuffer;
  private ripData = new Float32Array(4 * 256);
  private ripMap?: Target;
  private order = new Uint32Array(0);
  private keys = new Float32Array(0);
  drawCalls = 0;
  showGizmos = true;
  selected: string | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 недоступен');
    this.gl = gl;
    this.floatOK = !!gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');
    this.tex = new TextureBank(gl);
    const P = (name: string, vs: string, fs: string) => (this.progs[name] = this.program(vs, fs));
    P('particle', PARTICLE_VS, PARTICLE_FS);
    P('sphere', SPHERE_VS, SPHERE_FS);
    P('blur', FS_TRI, BLUR_FS);
    P('fluid', FS_TRI, FLUID_FS);
    P('line', LINE_VS, LINE_FS);
    P('water', WATER_VS, WATER_FS);
    P('ripple', RIPPLE_VS, RIPPLE_FS);
    this.ripVao = gl.createVertexArray()!;
    this.ripBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.ripVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ripBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
    P('trail', TRAIL_VS, TRAIL_FS);
    P('prefilter', FS_TRI, PREFILTER_FS);
    P('down', FS_TRI, DOWN_FS);
    P('up', FS_TRI, UP_FS);
    P('final', FS_TRI, FINAL_FS);

    // instanced particle VAO
    this.vao = gl.createVertexArray()!;
    this.instBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    const stride = FLOATS * 4;
    const attr = (loc: number, size: number, off: number) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off * 4);
      gl.vertexAttribDivisor(loc, 1);
    };
    attr(0, 3, 0);
    attr(1, 1, 3);
    attr(2, 4, 4);
    attr(3, 3, 8);
    attr(4, 1, 11);
    attr(5, 1, 12);

    this.lineVao = gl.createVertexArray()!;
    this.lineBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);

    this.trailVao = gl.createVertexArray()!;
    this.trailBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.trailVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);

    this.emptyVao = gl.createVertexArray()!;
    gl.bindVertexArray(null);
  }

  get supportsFluid(): boolean {
    return this.floatOK;
  }

  private program(vs: string, fs: string): Prog {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s) + '\n' + src.slice(0, 200));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(p));
    const u: Record<string, WebGLUniformLocation | null> = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i)!;
      u[info.name] = gl.getUniformLocation(p, info.name);
    }
    return { p, u };
  }

  private target(w: number, h: number, internal: number, format: number, type: number, filter: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  }

  private free(t?: Target): void {
    if (!t) return;
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fb);
  }

  private resize(): void {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(2, Math.floor(this.canvas.clientHeight * dpr));
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
    const hdrFmt = this.floatOK ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    this.free(this.hdr);
    this.free(this.copy);
    for (const b of this.bloom) this.free(b);
    this.free(this.fluidDepth);
    this.free(this.fluidBlur);
    this.free(this.fluidThick);
    if (this.depthRb) gl.deleteRenderbuffer(this.depthRb);

    this.hdr = this.target(w, h, hdrFmt[0], hdrFmt[1], hdrFmt[2], gl.LINEAR);
    this.depthRb = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);
    this.copy = this.target(w, h, hdrFmt[0], hdrFmt[1], hdrFmt[2], gl.LINEAR);
    this.bloom = [];
    let bw = w >> 1, bh = h >> 1;
    for (let i = 0; i < 6 && bw > 4 && bh > 4; i++) {
      this.bloom.push(this.target(bw, bh, hdrFmt[0], hdrFmt[1], hdrFmt[2], gl.LINEAR));
      bw >>= 1;
      bh >>= 1;
    }
    if (this.floatOK) {
      this.fluidDepth = this.target(w, h, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST);
      this.fluidBlur = this.target(w, h, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST);
      this.fluidThick = this.target(w >> 1, h >> 1, gl.R16F, gl.RED, gl.HALF_FLOAT, gl.LINEAR);
      // depth pass writes linear depth to fluidDepth and real depth to the shared buffer
      if (!this.fluidFb) this.fluidFb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fluidFb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fluidDepth.tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ------------------------------------------------------------------ frame

  private pointLight: World['light'] = null;

  render(world: World): void {
    const gl = this.gl;
    this.pointLight = world.light;
    this.resize();
    this.drawCalls = 0;
    const cam = this.camera;
    cam.update(this.w / this.h);
    const bg = parseColor(world.scene.background);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fb);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(bg.r, bg.g, bg.b, 1);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (world.water) this.drawWater(world);
    this.drawHelpers(world);

    // opaque first: spheres and fluid surfaces
    for (const em of world.emitters) {
      if (em.S.count === 0) continue;
      const m = em.renderer.mode;
      if (m === 'sphere' || ((m === 'fluid' || m === 'surface') && !this.floatOK)) this.drawSpheres(em);
    }
    for (const em of world.emitters) {
      const m = em.renderer.mode;
      if (em.S.count && (m === 'fluid' || m === 'surface') && this.floatOK) this.drawFluid(em, world);
    }
    // transparent
    gl.depthMask(false);
    for (const em of world.emitters) {
      if (em.S.count === 0) continue;
      const m = em.renderer.mode;
      if (m !== 'sphere' && m !== 'fluid' && m !== 'surface' && m !== 'none' && !(em.trails.enabled && em.trails.hideParticles)) this.drawParticles(em);
      if (em.trails.enabled && em.S.trailLen) this.drawTrails(em);
    }
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.post(world);
  }

  private fullscreen(): void {
    const gl = this.gl;
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.drawCalls++;
  }

  private post(world: World): void {
    const gl = this.gl;
    const strength = world.scene.bloom;
    if (strength > 0 && this.bloom.length) {
      let p = this.progs.prefilter;
      gl.useProgram(p.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloom[0].fb);
      gl.viewport(0, 0, this.bloom[0].w, this.bloom[0].h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.hdr.tex);
      gl.uniform1i(p.u.uSrc, 0);
      gl.uniform2f(p.u.uTexel, 1 / this.w, 1 / this.h);
      gl.uniform1f(p.u.uThreshold, 1.0);
      this.fullscreen();
      p = this.progs.down;
      gl.useProgram(p.p);
      for (let i = 1; i < this.bloom.length; i++) {
        const src = this.bloom[i - 1], dst = this.bloom[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
        gl.viewport(0, 0, dst.w, dst.h);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(p.u.uSrc, 0);
        gl.uniform2f(p.u.uTexel, 1 / src.w, 1 / src.h);
        this.fullscreen();
      }
      p = this.progs.up;
      gl.useProgram(p.p);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = this.bloom.length - 1; i > 0; i--) {
        const src = this.bloom[i], dst = this.bloom[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
        gl.viewport(0, 0, dst.w, dst.h);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(p.u.uSrc, 0);
        gl.uniform2f(p.u.uTexel, 1 / src.w, 1 / src.h);
        this.fullscreen();
      }
      gl.disable(gl.BLEND);
    }
    const p = this.progs.final;
    gl.useProgram(p.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.hdr.tex);
    gl.uniform1i(p.u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloom.length ? this.bloom[0].tex : this.hdr.tex);
    gl.uniform1i(p.u.uBloom, 1);
    gl.uniform1f(p.u.uBloomStrength, strength > 0 && this.bloom.length ? strength * 0.25 : 0);
    gl.uniform1f(p.u.uExposure, world.scene.exposure);
    this.fullscreen();
    gl.activeTexture(gl.TEXTURE0);
  }

  // ------------------------------------------------------------------ helpers (grid, gizmos)

  private lines: number[] = [];

  private line(a: number[], b: number[], c: number[]): void {
    this.lines.push(a[0], a[1], a[2], c[0], c[1], c[2], c[3], b[0], b[1], b[2], c[0], c[1], c[2], c[3]);
  }

  private drawHelpers(world: World): void {
    const L = (this.lines = []);
    if (world.scene.ground) {
      for (let i = -10; i <= 10; i++) {
        const major = i % 5 === 0;
        const c = i === 0 ? [0.35, 0.35, 0.42, 0.9] : major ? [0.25, 0.26, 0.32, 0.7] : [0.16, 0.17, 0.22, 0.6];
        this.line([i * 0.5, 0, -5], [i * 0.5, 0, 5], c);
        this.line([-5, 0, i * 0.5], [5, 0, i * 0.5], c);
      }
    }
    if (this.showGizmos) {
      for (const em of world.emitters) {
        const sel = em.id === this.selected;
        const k = sel ? 0.25 : 0.12;
        const p = em.pos;
        const a = sel ? 1 : 0.5;
        this.line([p[0] - k, p[1], p[2]], [p[0] + k, p[1], p[2]], [1, 0.3, 0.3, a]);
        this.line([p[0], p[1] - k, p[2]], [p[0], p[1] + k, p[2]], [0.3, 1, 0.3, a]);
        this.line([p[0], p[1], p[2] - k], [p[0], p[1], p[2] + k], [0.3, 0.5, 1, a]);
        const b = em.bounds;
        if (b.enabled) {
          const c = [0.5, 0.7, 1, sel ? 0.6 : 0.3];
          const x = [b.min[0], b.max[0]], y = [b.min[1], b.max[1]], z = [b.min[2], b.max[2]];
          for (const yy of y) for (const zz of z) this.line([x[0], yy, zz], [x[1], yy, zz], c);
          for (const xx of x) for (const zz of z) this.line([xx, y[0], zz], [xx, y[1], zz], c);
          for (const xx of x) for (const yy of y) this.line([xx, yy, z[0]], [xx, yy, z[1]], c);
        }
        for (const s of em.collision.spheres) {
          const c = [0.8, 0.8, 0.9, 0.35];
          for (let i = 0; i < 32; i++) {
            const a0 = (i / 32) * Math.PI * 2, a1 = ((i + 1) / 32) * Math.PI * 2;
            this.line([s.x + Math.cos(a0) * s.r, s.y + Math.sin(a0) * s.r, s.z], [s.x + Math.cos(a1) * s.r, s.y + Math.sin(a1) * s.r, s.z], c);
            this.line([s.x + Math.cos(a0) * s.r, s.y, s.z + Math.sin(a0) * s.r], [s.x + Math.cos(a1) * s.r, s.y, s.z + Math.sin(a1) * s.r], c);
            this.line([s.x, s.y + Math.cos(a0) * s.r, s.z + Math.sin(a0) * s.r], [s.x, s.y + Math.cos(a1) * s.r, s.z + Math.sin(a1) * s.r], c);
          }
        }
      }
    }
    if (!L.length) return;
    const gl = this.gl;
    const p = this.progs.line;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u.uView, false, this.camera.view);
    gl.uniformMatrix4fv(p.u.uProj, false, this.camera.proj);
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(L), gl.DYNAMIC_DRAW);
    gl.depthMask(false);
    gl.drawArrays(gl.LINES, 0, L.length / 7);
    gl.depthMask(true);
    this.drawCalls++;
  }

  // ------------------------------------------------------------------ particles

  /** Packs the emitter's particles into the instance buffer. Returns count. */
  private pack(em: Emitter, sort: boolean): number {
    const S = em.S;
    const n = S.count;
    if (this.inst.length < n * FLOATS) this.inst = new Float32Array(Math.ceil(n * 1.5) * FLOATS);
    const r = em.renderer;
    const tiles = Math.max(1, (r.cols | 0) * (r.rows | 0));
    const cycles = r.cycles || 1;
    const scale = r.sizeScale;
    let idx: Uint32Array | null = null;
    if (sort && n > 1) {
      if (this.order.length < n) {
        this.order = new Uint32Array(n * 2);
        this.keys = new Float32Array(n * 2);
      }
      const f = this.camera.forward, e = this.camera.eye;
      for (let i = 0; i < n; i++) {
        this.order[i] = i;
        this.keys[i] = (S.px[i] - e[0]) * f[0] + (S.py[i] - e[1]) * f[1] + (S.pz[i] - e[2]) * f[2];
      }
      const keys = this.keys;
      idx = this.order.subarray(0, n).sort((a, b) => keys[b] - keys[a]);
    }
    const d = this.inst;
    for (let k = 0; k < n; k++) {
      const i = idx ? idx[k] : k;
      const o = k * FLOATS;
      d[o] = S.px[i];
      d[o + 1] = S.py[i];
      d[o + 2] = S.pz[i];
      d[o + 3] = S.size[i] * scale;
      d[o + 4] = S.r[i];
      d[o + 5] = S.g[i];
      d[o + 6] = S.b[i];
      d[o + 7] = S.a[i];
      d[o + 8] = S.vx[i];
      d[o + 9] = S.vy[i];
      d[o + 10] = S.vz[i];
      d[o + 11] = S.rot[i];
      let f = 0;
      if (tiles > 1) {
        switch (r.sheet) {
          case 'life': f = Math.floor((S.age[i] / S.life[i]) * cycles * tiles) % tiles; break;
          case 'random': f = Math.floor(S.seed[i] * tiles); break;
          case 'fixed': f = r.frame % tiles; break;
          case 'attr': f = S.frame[i] >= 0 ? Math.floor(S.frame[i]) % tiles : 0; break;
        }
      }
      d[o + 12] = f;
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, n * FLOATS), gl.STREAM_DRAW);
    return n;
  }

  private drawParticles(em: Emitter): void {
    const gl = this.gl;
    const r = em.renderer;
    const n = this.pack(em, r.sort && r.blend !== 'additive');
    const p = this.progs.particle;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u.uView, false, this.camera.view);
    gl.uniformMatrix4fv(p.u.uProj, false, this.camera.proj);
    gl.uniform3fv(p.u.uCamPos, this.camera.eye);
    const mode = { billboard: 0, stretched: 1, horizontal: 2, vertical: 3 }[r.mode as 'billboard'] ?? 0;
    gl.uniform1i(p.u.uMode, mode);
    gl.uniform2f(p.u.uTiles, Math.max(1, r.cols | 0), Math.max(1, r.rows | 0));
    gl.uniform1f(p.u.uLength, r.lengthScale);
    gl.uniform1f(p.u.uSpeedScale, r.speedScale);
    gl.uniform1f(p.u.uIntensity, r.intensity);
    gl.uniform1f(p.u.uAdditive, r.blend === 'additive' ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.get(r.texture));
    gl.uniform1i(p.u.uTex, 0);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    this.drawCalls++;
  }

  private sphereProgram(pass: number, scale: number): Prog {
    const gl = this.gl;
    const p = this.progs.sphere;
    gl.useProgram(p.p);
    const PL = this.pointLight;
    if (PL && pass === 0) {
      const v = this.camera.view;
      const vx = v[0] * PL.x + v[4] * PL.y + v[8] * PL.z + v[12];
      const vy = v[1] * PL.x + v[5] * PL.y + v[9] * PL.z + v[13];
      const vz = v[2] * PL.x + v[6] * PL.y + v[10] * PL.z + v[14];
      const c = parseColor(PL.color);
      gl.uniform3f(p.u.uPL, vx, vy, vz);
      gl.uniform3f(p.u.uPLColor, c.r * PL.current, c.g * PL.current, c.b * PL.current);
      gl.uniform1f(p.u.uPLRange, PL.range);
      gl.uniform1f(p.u.uAmb, 0.07);
      gl.uniform1f(p.u.uDir, 0.1);
    } else {
      gl.uniform1f(p.u.uPLRange, 0);
      gl.uniform1f(p.u.uAmb, 0.22);
      gl.uniform1f(p.u.uDir, 0.78);
    }
    gl.uniformMatrix4fv(p.u.uView, false, this.camera.view);
    gl.uniformMatrix4fv(p.u.uProj, false, this.camera.proj);
    gl.uniform1f(p.u.uScale, scale);
    gl.uniform1i(p.u.uPass, pass);
    // light direction in view space (from upper-right-front)
    const L = [0.4, 0.8, 0.45];
    const v = this.camera.view;
    const lv = [v[0] * L[0] + v[4] * L[1] + v[8] * L[2], v[1] * L[0] + v[5] * L[1] + v[9] * L[2], v[2] * L[0] + v[6] * L[1] + v[10] * L[2]];
    const l = Math.hypot(lv[0], lv[1], lv[2]);
    gl.uniform3f(p.u.uLight, lv[0] / l, lv[1] / l, lv[2] / l);
    return p;
  }

  private drawSpheres(em: Emitter): void {
    const gl = this.gl;
    const n = this.pack(em, false);
    this.sphereProgram(0, em.renderer.sizeScale > 0 ? 1 : 1);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.enable(gl.BLEND);
    this.drawCalls++;
  }

  private drawFluid(em: Emitter, world: World): void {
    const gl = this.gl;
    const n = this.pack(em, false);
    gl.bindVertexArray(this.vao);
    // 1) linear depth + hardware depth
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fluidFb);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearBufferfv(gl.COLOR, 0, [1e4, 0, 0, 0]);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    this.sphereProgram(1, 1);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    // 2) thickness (additive, no depth test)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fluidThick.fb);
    gl.viewport(0, 0, this.fluidThick.w, this.fluidThick.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.sphereProgram(2, 1.6);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.disable(gl.BLEND);
    // 3) bilateral blur of depth: fluidDepth → fluidBlur → fluidDepth (two iterations)
    const b = this.progs.blur;
    gl.useProgram(b.p);
    gl.uniform1f(b.u.uFalloff, 18);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(b.u.uDepth, 0);
    gl.viewport(0, 0, this.w, this.h);
    const px = 1;
    // pixels per tap for a particle at 1 m: ~0.17 × radius × (h / 2tan(fov/2))
    const meanSize = em.S.count ? em.S.size[0] * em.renderer.sizeScale : 0.1;
    gl.uniform1f(b.u.uWorldPx, (0.17 * meanSize * 0.5 * this.h) / (2 * Math.tan(this.camera.fov / 2)));
    for (let it = 0; it < 2; it++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fluidBlur.fb);
      gl.bindTexture(gl.TEXTURE_2D, this.fluidDepth.tex);
      gl.uniform2f(b.u.uDir, px / this.w, 0);
      this.fullscreen();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fluidDepth.fb);
      gl.bindTexture(gl.TEXTURE_2D, this.fluidBlur.tex);
      gl.uniform2f(b.u.uDir, 0, px / this.h);
      this.fullscreen();
    }
    // 4) copy the scene behind the fluid for refraction
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.hdr.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.copy.fb);
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    // 5) composite into HDR
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fb);
    gl.viewport(0, 0, this.w, this.h);
    const f = this.progs.fluid;
    gl.useProgram(f.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fluidDepth.tex);
    gl.uniform1i(f.u.uDepth, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fluidThick.tex);
    gl.uniform1i(f.u.uThick, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.copy.tex);
    gl.uniform1i(f.u.uScene, 2);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(f.u.uTexel, 1 / this.w, 1 / this.h);
    gl.uniform1f(f.u.uTanHalf, Math.tan(this.camera.fov / 2));
    gl.uniform1f(f.u.uAspect, this.w / this.h);
    const col = parseColor(em.renderer.fluidColor);
    gl.uniform3f(f.u.uAbsorb, Math.max(0.02, 1 - col.r), Math.max(0.02, 1 - col.g), Math.max(0.02, 1 - col.b));
    gl.uniform3f(f.u.uFluid, col.r, col.g, col.b);
    gl.uniform1i(f.u.uSolid, em.renderer.mode === 'surface' ? 1 : 0);
    const PL = this.pointLight;
    if (PL) {
      const vv = this.camera.view;
      const c = parseColor(PL.color);
      gl.uniform3f(f.u.uPL, vv[0] * PL.x + vv[4] * PL.y + vv[8] * PL.z + vv[12], vv[1] * PL.x + vv[5] * PL.y + vv[9] * PL.z + vv[13], vv[2] * PL.x + vv[6] * PL.y + vv[10] * PL.z + vv[14]);
      gl.uniform3f(f.u.uPLColor, c.r * PL.current, c.g * PL.current, c.b * PL.current);
      gl.uniform1f(f.u.uPLRange, PL.range);
    } else gl.uniform1f(f.u.uPLRange, 0);
    const v = this.camera.view;
    gl.uniformMatrix3fv(f.u.uInvViewRot, false, new Float32Array([v[0], v[4], v[8], v[1], v[5], v[9], v[2], v[6], v[10]]));
    const L = [0.4, 0.8, 0.45];
    const lv = [v[0] * L[0] + v[4] * L[1] + v[8] * L[2], v[1] * L[0] + v[5] * L[1] + v[9] * L[2], v[2] * L[0] + v[6] * L[1] + v[10] * L[2]];
    const ll = Math.hypot(lv[0], lv[1], lv[2]);
    gl.uniform3f(f.u.uLight, lv[0] / ll, lv[1] / ll, lv[2] / ll);
    const bg = parseColor(world.scene.background);
    // environment for reflections follows the scene background
    gl.uniform3f(f.u.uSkyHorizon, bg.r * 3 + 0.04, bg.g * 3 + 0.05, bg.b * 3 + 0.06);
    gl.uniform3f(f.u.uSkyTop, bg.r * 6 + 0.28, bg.g * 6 + 0.32, bg.b * 6 + 0.38);
    this.fullscreen();
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 1);
  }

  /** Splats every ripple into a top-down height map (additive R16F), so thousands are cheap. */
  private drawRippleMap(world: World): boolean {
    const gl = this.gl;
    if (!this.floatOK) return false;
    const w = world.water!;
    if (!this.ripMap) this.ripMap = this.target(1024, 1024, gl.R16F, gl.RED, gl.HALF_FLOAT, gl.LINEAR);
    const rips = world.ripples;
    if (this.ripData.length < rips.length * 4) this.ripData = new Float32Array(Math.ceil(rips.length * 1.5) * 4);
    for (let i = 0; i < rips.length; i++) {
      const r = rips[i];
      this.ripData[i * 4] = r.x;
      this.ripData[i * 4 + 1] = r.z;
      this.ripData[i * 4 + 2] = world.time - r.t0;
      this.ripData[i * 4 + 3] = r.amp;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ripMap.fb);
    gl.viewport(0, 0, 1024, 1024);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (rips.length) {
      const p = this.progs.ripple;
      gl.useProgram(p.p);
      gl.uniform1f(p.u.uSpeed, w.speed);
      gl.uniform1f(p.u.uLen, Math.max(0.005, w.wavelength));
      gl.uniform1f(p.u.uDecay, w.decay);
      gl.uniform1f(p.u.uHalf, Math.max(0.5, w.area / 2));
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(this.ripVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ripBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.ripData.subarray(0, rips.length * 4), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, rips.length);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
      this.drawCalls++;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fb);
    gl.viewport(0, 0, this.w, this.h);
    return true;
  }

  private drawWater(world: World): void {
    const gl = this.gl;
    const w = world.water!;
    const useMap = this.drawRippleMap(world);
    const p = this.progs.water;
    const cam = this.camera;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u.uView, false, cam.view);
    gl.uniformMatrix4fv(p.u.uProj, false, cam.proj);
    gl.uniform1f(p.u.uLevel, w.level);
    gl.uniform1f(p.u.uExtent, 60);
    gl.uniform2f(p.u.uCenter, cam.eye[0], cam.eye[2]);
    gl.uniform3fv(p.u.uCam, cam.eye);
    const L = [0.12, 0.2, -1];
    const ll = Math.hypot(L[0], L[1], L[2]);
    gl.uniform3f(p.u.uLight, L[0] / ll, L[1] / ll, L[2] / ll);
    const deep = parseColor(w.color);
    gl.uniform3f(p.u.uDeep, deep.r, deep.g, deep.b);
    const bg = parseColor(world.scene.background);
    gl.uniform3f(p.u.uBg, bg.r, bg.g, bg.b);
    gl.uniform3f(p.u.uSkyHorizon, bg.r * 3 + 0.04, bg.g * 3 + 0.05, bg.b * 3 + 0.06);
    gl.uniform3f(p.u.uSkyTop, bg.r * 6 + 0.28, bg.g * 6 + 0.32, bg.b * 6 + 0.38);
    const rips = world.ripples.slice(-24);
    const data = new Float32Array(24 * 4);
    rips.forEach((r, i) => data.set([r.x, r.z, world.time - r.t0, r.amp], i * 4));
    gl.uniform4fv(p.u['uRip[0]'], data);
    gl.uniform1i(p.u.uN, rips.length);
    gl.uniform1i(p.u.uUseMap, useMap ? 1 : 0);
    gl.uniform1f(p.u.uHalf, Math.max(0.5, w.area / 2));
    if (useMap) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.ripMap!.tex);
      gl.uniform1i(p.u.uMap, 0);
    }
    gl.uniform1f(p.u.uSpeed, w.speed);
    gl.uniform1f(p.u.uLen, Math.max(0.005, w.wavelength));
    gl.uniform1f(p.u.uDecay, w.decay);
    gl.uniform1f(p.u.uChop, w.chop);
    gl.uniform1f(p.u.uTime, world.time);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    this.drawCalls++;
  }

  private drawTrails(em: Emitter): void {
    const S = em.S;
    const L = S.trailLen;
    const t = em.trails;
    const cam = this.camera.eye;
    // worst case vertices: count × (L) segments × 6
    const need = S.count * L * 6 * 8;
    if (this.trail.length < need) this.trail = new Float32Array(Math.ceil(need * 1.3));
    const d = this.trail;
    let o = 0;
    const pts = new Float32Array((L + 1) * 3);
    for (let i = 0; i < S.count; i++) {
      const cnt = S.trailCount[i];
      if (cnt < 1) continue;
      // oldest → newest, then the particle itself
      const head = S.trailHead[i];
      let m = 0;
      for (let k = 0; k < cnt; k++) {
        const slot = (head - cnt + k + L) % L;
        const b = (i * L + slot) * 3;
        pts[m * 3] = S.trail[b];
        pts[m * 3 + 1] = S.trail[b + 1];
        pts[m * 3 + 2] = S.trail[b + 2];
        m++;
      }
      pts[m * 3] = S.px[i];
      pts[m * 3 + 1] = S.py[i];
      pts[m * 3 + 2] = S.pz[i];
      m++;
      if (m < 2) continue;
      const r = S.r[i], g = S.g[i], bl = S.b[i], a = S.a[i];
      let prevL: number[] | null = null, prevR: number[] | null = null, prevA = 0;
      for (let k = 0; k < m; k++) {
        const kk = Math.min(m - 1, k + 1), kp = Math.max(0, k - 1);
        let tx = pts[kk * 3] - pts[kp * 3], ty = pts[kk * 3 + 1] - pts[kp * 3 + 1], tz = pts[kk * 3 + 2] - pts[kp * 3 + 2];
        const px = pts[k * 3], py = pts[k * 3 + 1], pz = pts[k * 3 + 2];
        const vx = cam[0] - px, vy = cam[1] - py, vz = cam[2] - pz;
        let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx;
        const sl = Math.hypot(sx, sy, sz) || 1;
        const f = k / (m - 1); // 0 tail … 1 head
        const w = (t.width * (t.tailWidth + (1 - t.tailWidth) * f)) / 2 / sl;
        sx *= w; sy *= w; sz *= w;
        const Lp = [px - sx, py - sy, pz - sz], Rp = [px + sx, py + sy, pz + sz];
        const A = a * (t.tailAlpha + (1 - t.tailAlpha) * f);
        if (prevL && prevR) {
          const push = (p: number[], aa: number, v: number) => {
            d[o++] = p[0]; d[o++] = p[1]; d[o++] = p[2]; d[o++] = r; d[o++] = g; d[o++] = bl; d[o++] = aa; d[o++] = v;
          };
          push(prevL, prevA, -1); push(prevR, prevA, 1); push(Lp, A, -1);
          push(prevR, prevA, 1); push(Rp, A, 1); push(Lp, A, -1);
        }
        prevL = Lp; prevR = Rp; prevA = A;
        void tx; void ty; void tz;
      }
    }
    if (!o) return;
    const gl = this.gl;
    const p = this.progs.trail;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u.uView, false, this.camera.view);
    gl.uniformMatrix4fv(p.u.uProj, false, this.camera.proj);
    gl.uniform1f(p.u.uAdditive, em.renderer.blend === 'additive' ? 1 : 0);
    gl.uniform1f(p.u.uIntensity, t.intensity);
    gl.bindVertexArray(this.trailVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuf);
    gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, o), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, o / 8);
    this.drawCalls++;
  }
}

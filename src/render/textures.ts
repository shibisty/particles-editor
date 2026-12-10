import { TEXTURES } from '@blueprintsjs/particles';

/** Procedural particle sprites, drawn on a canvas. White RGB, shape in alpha. */
function procedural(id: string): HTMLCanvasElement {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const c = S / 2;
  const radial = (stops: [number, number][]) => {
    const gr = g.createRadialGradient(c, c, 0, c, c, c);
    for (const [p, a] of stops) gr.addColorStop(p, `rgba(255,255,255,${a})`);
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
  };
  switch (id) {
    case 'glow':
      radial([[0, 1], [0.15, 0.8], [0.4, 0.25], [1, 0]]);
      break;
    case 'hard':
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(c, c, c - 3, 0, Math.PI * 2);
      g.fill();
      break;
    case 'ring': {
      const gr = g.createRadialGradient(c, c, 0, c, c, c);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(0.62, 'rgba(255,255,255,0.05)');
      gr.addColorStop(0.82, 'rgba(255,255,255,1)');
      gr.addColorStop(0.9, 'rgba(255,255,255,0.4)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
      break;
    }
    case 'star': {
      radial([[0, 1], [0.08, 0.7], [0.3, 0.08], [1, 0]]);
      g.globalCompositeOperation = 'lighter';
      for (const a of [0, Math.PI / 2]) {
        g.save();
        g.translate(c, c);
        g.rotate(a);
        const gr = g.createLinearGradient(-c, 0, c, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0)');
        gr.addColorStop(0.5, 'rgba(255,255,255,0.9)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(-c, -2, S, 4);
        g.restore();
      }
      break;
    }
    case 'smoke': {
      radial([[0, 0.55], [0.5, 0.3], [1, 0]]);
      // lumpy noise blobs
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      g.globalCompositeOperation = 'source-atop';
      for (let i = 0; i < 40; i++) {
        const x = c + (rnd() - 0.5) * S * 0.6, y = c + (rnd() - 0.5) * S * 0.6, r = 8 + rnd() * 26;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        const v = rnd() > 0.5 ? 255 : 120;
        gr.addColorStop(0, `rgba(${v},${v},${v},0.5)`);
        gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr;
        g.fillRect(0, 0, S, S);
      }
      break;
    }
    case 'square':
      g.fillStyle = '#fff';
      g.fillRect(4, 4, S - 8, S - 8);
      break;
    default:
      radial([[0, 1], [0.35, 0.6], [0.7, 0.15], [1, 0]]);
  }
  return cv;
}

export class TextureBank {
  private map = new Map<string, WebGLTexture>();
  constructor(private gl: WebGL2RenderingContext, private base = './textures/') {
    for (const t of TEXTURES) {
      const tex = gl.createTexture()!;
      this.map.set(t.id, tex);
      if (!t.file) this.upload(tex, procedural(t.id));
      else {
        // 1×1 white until loaded
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 0]));
        const img = new Image();
        img.onload = () => this.upload(tex, img);
        img.src = this.base + t.file;
      }
    }
  }

  private upload(tex: WebGLTexture, src: TexImageSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  get(id: string): WebGLTexture {
    return this.map.get(id) || this.map.get('soft')!;
  }
}

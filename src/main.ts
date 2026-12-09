import './ui/styles.css';
import { BUILTIN_NODES, NodeRegistry, buildStandalone, normalizeBlueprint, type Blueprint } from 'blueprintsjs';
import { CATEGORY_COLORS, GraphEditor, createText } from 'blueprintsjs/editor';
import { ru } from 'blueprintsjs/locales';
import { KEEP_BUILTINS, LABELS_RU, PARTICLE_NODES, RU } from './nodes/particleNodes';
import { PRESETS, newEmitter, uid } from './presets';
import { Renderer } from './render/Renderer';
import { World, defaultScene, type EmitterDoc, type Project } from './sim/World';

// ----------------------------------------------------------------------------- registry & text

// particle blocks first (palette order), then the useful built-ins (flow, math, logic, code)
const registry = new NodeRegistry([...PARTICLE_NODES, ...BUILTIN_NODES.filter((d) => KEEP_BUILTINS.has(d.type))]);

Object.assign(CATEGORY_COLORS, {
  'ps.events': '#b33',
  'ps.emitter': '#7a4fc9',
  'ps.spawn': '#2f7d4a',
  'ps.update': '#2a6aa8',
  'ps.render': '#b0662a',
  'ps.sph': '#1f8a8a',
  'ps.data': '#555d6b',
  'ps.math': '#555d6b',
});

const labels: Record<string, string> = {};
for (const [k, v] of Object.entries(LABELS_RU)) labels[`label.${k}`] = v;
const t = createText({ ...RU, ...labels }, ru);

// ----------------------------------------------------------------------------- state

const STORE = 'particles-system:project';

type Doc = EmitterDoc & { layout?: boolean };

let project: Project;
let selectedId: string | null = null;
let editor: GraphEditor | null = null;
let playing = true;
let speed = 1;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('gl');
let renderer: Renderer;
try {
  renderer = new Renderer(canvas);
} catch (e) {
  document.body.innerHTML = `<p style="padding:20px">Не удалось запустить WebGL2: ${(e as Error).message}</p>`;
  throw e;
}
renderer.camera.attach(canvas);
const world = new World(registry);

// ----------------------------------------------------------------------------- sound
// A module exported by the sound editor (*.sound.js): createSound(audioContext) → { node, impacts(channel, data, span) }.
// Collisions with the "Impact sound" block go to it relative to the camera (World.soundImpact).
let audio: AudioContext | null = null;
const soundBtn = $('btnSound');
const soundFile = $<HTMLInputElement>('soundFile');
let soundNode: AudioNode | null = null;
soundBtn.onclick = () => {
  // the AudioContext is made on the click (a user gesture), before the file dialog
  if (!audio) audio = new AudioContext({ latencyHint: 'playback' });
  void audio.resume();
  soundFile.click();
};
soundFile.onchange = async () => {
  const f = soundFile.files?.[0];
  soundFile.value = '';
  if (!f || !audio) return;
  const url = URL.createObjectURL(new Blob([await f.text()], { type: 'text/javascript' }));
  try {
    const mod = await import(/* @vite-ignore */ url);
    const sound = await mod.createSound(audio);
    soundNode?.disconnect();
    sound.node.connect(audio.destination);
    soundNode = sound.node;
    world.sound = sound;
    soundBtn.textContent = '🔊 ' + f.name.replace(/\.sound\.js$|\.js$/i, '');
    soundBtn.classList.add('is-on');
  } catch (e) {
    alert('Не удалось загрузить звук: ' + (e as Error).message);
  } finally {
    URL.revokeObjectURL(url);
  }
};

function loadProject(p: Project, keepCamera = false): void {
  project = {
    format: 'particles-system',
    version: 1,
    name: p.name || 'Без названия',
    scene: { ...defaultScene(), ...(p.scene || {}) },
    emitters: (p.emitters || []).map((e) => ({
      ...e,
      id: e.id || uid(),
      name: e.name || 'Эмиттер',
      enabled: e.enabled !== false,
      blueprint: { ...(normalizeBlueprint(e.blueprint) as Blueprint), kind: 'global' },
    })),
  };
  const c = project.scene.camera;
  if (c && !keepCamera) {
    const cam = renderer.camera;
    cam.yaw = c.yaw;
    cam.pitch = c.pitch;
    cam.dist = c.dist;
    cam.target = [...c.target];
  } else if (!keepCamera) {
    const cam = renderer.camera;
    cam.yaw = 0.6;
    cam.pitch = 0.3;
    cam.dist = 6;
    cam.target = [0, 1.2, 0];
  }
  selectedId = project.emitters[0]?.id ?? null;
  if (!keepCamera) {
    speed = project.scene.timeScale || 1;
    const sp = $<HTMLSelectElement>('speed');
    if (![...sp.options].some((o) => parseFloat(o.value) === speed)) sp.add(new Option(`${speed}×`, String(speed)));
    sp.value = String(speed);
  }
  if (!keepCamera) {
    renderer.showGizmos = project.scene.gizmos !== false;
    $<HTMLInputElement>('scGizmo').checked = renderer.showGizmos;
  }
  syncSceneControls();
  restart();
  renderList();
  mountEditor();
}

function current(): Doc | undefined {
  return project.emitters.find((e) => e.id === selectedId);
}

function restart(): void {
  world.load(project);
  renderer.selected = selectedId;
  renderProblems();
  save();
}

let rebuildTimer = 0;
function scheduleRebuild(): void {
  clearTimeout(rebuildTimer);
  rebuildTimer = window.setTimeout(() => {
    restart();
    renderList();
  }, 250);
}

let saveTimer = 0;
function save(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      project.scene.camera = cameraState();
      localStorage.setItem(STORE, JSON.stringify(project));
    } catch {
      /* storage full or unavailable */
    }
  }, 400);
}

function cameraState() {
  const c = renderer.camera;
  return { yaw: c.yaw, pitch: c.pitch, dist: c.dist, target: [...c.target] as [number, number, number] };
}

// ----------------------------------------------------------------------------- graph editor

function mountEditor(): void {
  editor?.destroy();
  editor = null;
  const host = $('graph');
  host.innerHTML = '';
  const doc = current();
  if (!doc) {
    host.innerHTML = '<p style="padding:20px;color:#8a91a2">Добавьте эмиттер слева.</p>';
    return;
  }
  editor = new GraphEditor({
    blueprint: doc.blueprint,
    registry,
    t,
    embedded: true,
    theme: 'dark',
    clipboardKey: 'particles-system:clipboard',
    code: (bp) => {
      try {
        return buildStandalone({ ...bp, kind: 'component' }, registry).code;
      } catch (e) {
        return `// ${(e as Error).message}`;
      }
    },
    onChange: (bp) => {
      doc.blueprint = bp;
      if (bp.name && bp.name !== doc.name) {
        doc.name = bp.name;
        renderList();
      }
      scheduleRebuild();
    },
    onClose: () => mountEditor(),
  }).mount(host);
  if (doc.layout) {
    editor.layout();
    editor.fit();
    doc.blueprint = editor.state.toJSON();
    delete doc.layout;
    save();
  }
}

// ----------------------------------------------------------------------------- emitter list

function renderList(): void {
  const ul = $('emitters');
  ul.innerHTML = '';
  for (const doc of project.emitters) {
    const li = document.createElement('li');
    li.className = (doc.id === selectedId ? 'is-selected ' : '') + (doc.enabled ? '' : 'is-off');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = doc.enabled;
    cb.title = 'Включён';
    cb.onclick = (e) => e.stopPropagation();
    cb.onchange = () => {
      doc.enabled = cb.checked;
      restart();
      renderList();
    };
    const dot = document.createElement('span');
    const info = world.compiled.get(doc.id);
    const em = world.emitters.find((e) => e.id === doc.id);
    const errs = info?.diagnostics.filter((d) => d.severity === 'error').length || 0;
    dot.className = 'dot' + (info?.error || em?.error || errs ? ' err' : info?.diagnostics.length ? ' warn' : '');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = doc.name;
    name.title = 'Двойной клик — переименовать';
    const count = document.createElement('span');
    count.className = 'count';
    count.dataset.id = doc.id;
    li.append(cb, dot, name, count);
    li.onclick = () => {
      if (selectedId === doc.id) return;
      selectedId = doc.id;
      renderer.selected = selectedId;
      renderList();
      renderProblems();
      mountEditor();
    };
    name.ondblclick = (e) => {
      e.stopPropagation();
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = doc.name;
      name.replaceWith(inp);
      inp.focus();
      inp.select();
      const done = (ok: boolean) => {
        const v = inp.value.trim();
        if (ok && v && v !== doc.name) {
          doc.name = v;
          doc.blueprint = { ...doc.blueprint, name: v };
          if (doc.id === selectedId) mountEditor();
          restart();
        }
        renderList();
      };
      inp.onkeydown = (k) => {
        if (k.key === 'Enter') done(true);
        if (k.key === 'Escape') done(false);
        k.stopPropagation();
      };
      inp.onblur = () => done(true);
    };
    ul.appendChild(li);
  }
}

function renderProblems(): void {
  const box = $('problems');
  box.innerHTML = '';
  const doc = current();
  if (!doc) return;
  const info = world.compiled.get(doc.id);
  const em = world.emitters.find((e) => e.id === doc.id);
  const lines: string[] = [];
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  if (info?.error) lines.push(`<p class="err">Ошибка компиляции: ${esc(info.error)}</p>`);
  if (em?.error) lines.push(`<p class="err">Ошибка выполнения: ${esc(em.error)}</p>`);
  const errs = info?.diagnostics.filter((d) => d.severity === 'error') || [];
  const warns = info?.diagnostics.filter((d) => d.severity === 'warning') || [];
  if (errs.length) lines.push(`<p class="err">Ошибок в графе: ${errs.length} (список — в редакторе графа)</p>`);
  if (warns.length) lines.push(`<p class="warn">Предупреждений: ${warns.length}</p>`);
  if (em?.renderer.mode === 'fluid' && !renderer.supportsFluid) lines.push('<p class="warn">Поверхность жидкости требует EXT_color_buffer_float — показаны сферы.</p>');
  if (lines.length) box.innerHTML = '<h3>Проблемы</h3>' + lines.join('');
  const toast = $('toast');
  const runtime = world.emitters.filter((e) => e.error);
  toast.hidden = !runtime.length;
  toast.textContent = runtime.map((e) => `«${e.name}»: ${e.error}`).join('\n');
}

$('addEm').onclick = () => {
  const n = project.emitters.length + 1;
  const doc = newEmitter(`Эмиттер ${n}`);
  project.emitters.push(doc);
  selectedId = doc.id;
  restart();
  renderList();
  mountEditor();
};

$('dupEm').onclick = () => {
  const doc = current();
  if (!doc) return;
  const copy: Doc = JSON.parse(JSON.stringify(doc));
  copy.id = uid();
  copy.name = doc.name + ' (копия)';
  copy.blueprint.name = copy.name;
  copy.blueprint.id = uid('bp');
  project.emitters.splice(project.emitters.indexOf(doc) + 1, 0, copy);
  selectedId = copy.id;
  restart();
  renderList();
  mountEditor();
};

$('delEm').onclick = () => {
  const doc = current();
  if (!doc) return;
  if (!confirm(`Удалить эмиттер «${doc.name}»?`)) return;
  const i = project.emitters.indexOf(doc);
  project.emitters.splice(i, 1);
  selectedId = project.emitters[Math.min(i, project.emitters.length - 1)]?.id ?? null;
  restart();
  renderList();
  mountEditor();
};

// ----------------------------------------------------------------------------- top bar

const presetSel = $<HTMLSelectElement>('preset');
presetSel.innerHTML = '<option value="">— выбрать —</option>' + PRESETS.map((p) => `<option value="${p.id}">${p.name}</option>`).join('');
presetSel.onchange = () => {
  const p = PRESETS.find((x) => x.id === presetSel.value);
  if (p) loadProject(p.make());
  presetSel.blur();
};

$('btnNew').onclick = () => {
  loadProject({ format: 'particles-system', version: 1, name: 'Новая сцена', emitters: [newEmitter('Эмиттер 1')], scene: defaultScene() });
  presetSel.value = '';
};

$('btnSave').onclick = () => {
  project.scene.camera = cameraState();
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (project.name || 'particles').replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

const fileInput = $<HTMLInputElement>('file');
$('btnOpen').onclick = () => fileInput.click();
fileInput.onchange = async () => {
  const f = fileInput.files?.[0];
  fileInput.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.format !== 'particles-system' || !Array.isArray(data.emitters)) throw new Error('Это не проект редактора частиц');
    loadProject(data);
    presetSel.value = '';
  } catch (e) {
    alert('Не удалось открыть: ' + (e as Error).message);
  }
};

const playBtn = $('btnPlay');
function setPlaying(v: boolean): void {
  playing = v;
  playBtn.textContent = v ? '❚❚' : '▶';
  playBtn.classList.toggle('is-on', !v);
}
playBtn.onclick = () => setPlaying(!playing);
$('btnRestart').onclick = () => restart();
$('btnStep').onclick = () => {
  setPlaying(false);
  world.step(1 / 60);
};
$<HTMLSelectElement>('speed').onchange = (e) => {
  speed = parseFloat((e.target as HTMLSelectElement).value) || 1;
};

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if ((e.target as HTMLElement).closest('.bpe')) return;
  if (e.code === 'Space') {
    setPlaying(!playing);
    e.preventDefault();
  } else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') restart();
});

// ----------------------------------------------------------------------------- scene controls

const scBg = $<HTMLInputElement>('scBg');
const scGround = $<HTMLInputElement>('scGround');
const scGizmo = $<HTMLInputElement>('scGizmo');
const scBloom = $<HTMLInputElement>('scBloom');
const scExposure = $<HTMLInputElement>('scExposure');
const scAmbient = $<HTMLInputElement>('scAmbient');

function syncSceneControls(): void {
  const s = project.scene;
  scBg.value = /^#[0-9a-f]{6}$/i.test(s.background) ? s.background : '#0d0f14';
  scGround.checked = s.ground;
  scBloom.value = String(s.bloom);
  scExposure.value = String(s.exposure);
  scAmbient.value = String(s.ambientTemp);
}

const sceneChanged = () => {
  const s = project.scene;
  s.background = scBg.value;
  s.ground = scGround.checked;
  s.bloom = parseFloat(scBloom.value);
  s.exposure = parseFloat(scExposure.value);
  world.scene = { ...world.scene, background: s.background, ground: s.ground, bloom: s.bloom, exposure: s.exposure };
  save();
};
for (const el of [scBg, scGround, scBloom, scExposure]) el.addEventListener('input', sceneChanged);
scAmbient.addEventListener('change', () => {
  project.scene.ambientTemp = Math.max(1, parseFloat(scAmbient.value) || 300);
  restart();
});
scGizmo.onchange = () => {
  renderer.showGizmos = scGizmo.checked;
  project.scene.gizmos = scGizmo.checked;
  save();
};

// ----------------------------------------------------------------------------- splitter

{
  const sp = $('splitter');
  const main = sp.parentElement!;
  let drag = false;
  sp.addEventListener('pointerdown', (e) => {
    drag = true;
    sp.setPointerCapture(e.pointerId);
  });
  sp.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = main.getBoundingClientRect();
    const p = Math.min(90, Math.max(15, ((e.clientY - r.top) / r.height) * 100));
    main.style.setProperty('--vp-h', p + '%');
  });
  sp.addEventListener('pointerup', () => (drag = false));
}

// ----------------------------------------------------------------------------- loop

const stats = $('stats');
let last = performance.now();
let acc = 0;
let fpsT = 0, fpsN = 0, fps = 0;
let statT = 0;

function frame(now: number): void {
  const el = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (playing) {
    const h = (1 / 60) * Math.min(1, speed);
    acc += el * speed;
    let n = 0;
    while (acc >= h && n < 4) {
      world.step(h);
      acc -= h;
      n++;
    }
    if (n === 4) acc = 0;
  }
  renderer.render(world);
  const cam = renderer.camera;
  world.listener.x = cam.eye[0];
  world.listener.y = cam.eye[1];
  world.listener.z = cam.eye[2];
  world.listener.yaw = cam.yaw;
  fpsN++;
  fpsT += el;
  if (fpsT >= 0.5) {
    fps = fpsN / fpsT;
    fpsN = 0;
    fpsT = 0;
  }
  statT += el;
  if (statT > 0.25) {
    statT = 0;
    const sel = world.emitters.find((e) => e.id === selectedId);
    const sph = sel?.sph ? ` · SPH соседей <b>${sel.sph.avgNeighbors.toFixed(1)}</b>` : '';
    stats.innerHTML = `частиц <b>${world.particleCount}</b> · сим <b>${world.stepMs.toFixed(1)}</b> мс · <b>${fps.toFixed(0)}</b> fps · t <b>${world.time.toFixed(1)}</b> с${sph}`;
    for (const c of document.querySelectorAll<HTMLElement>('.emitters .count')) {
      const em = world.emitters.find((e) => e.id === c.dataset.id);
      c.textContent = em ? String(em.S.count) : '—';
    }
    if (world.emitters.some((e) => e.error) !== !$('toast').hidden) renderProblems();
  }
  requestAnimationFrame(frame);
}

// ----------------------------------------------------------------------------- start

function initial(): Project {
  const hash = new URLSearchParams(location.hash.slice(1));
  const pid = hash.get('preset');
  const preset = PRESETS.find((p) => p.id === pid);
  if (preset) {
    presetSel.value = preset.id;
    return preset.make();
  }
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && p.format === 'particles-system' && Array.isArray(p.emitters)) return p;
    }
  } catch {
    /* ignore */
  }
  presetSel.value = 'campfire';
  return PRESETS[0].make();
}

loadProject(initial());
requestAnimationFrame(frame);

// for debugging in the console
Object.assign(window as unknown as Record<string, unknown>, { __ps: { world, renderer, get project() { return project; }, get editor() { return editor; } } });

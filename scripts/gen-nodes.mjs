// Generates docs/nodes.md from the block definitions (src/nodes/particleNodes.ts).
// Run: npm run docs:nodes   (uses esbuild, which comes with Vite)
import { build } from 'esbuild';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(tmpdir(), `ps-nodes-${Date.now()}.mjs`);
await build({ entryPoints: [join(root, 'src/nodes/particleNodes.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
const { PARTICLE_NODES, RU, LABELS_RU } = await import(pathToFileURL(out).href);

const CATS = ['ps.events', 'ps.emitter', 'ps.sph', 'ps.spawn', 'ps.update', 'ps.render', 'ps.data', 'ps.math'];
const label = (l) => (l ? LABELS_RU[l] || l : '');
const fmt = (v) => (v === undefined ? '' : typeof v === 'string' ? (v === '' ? '«»' : `\`${v}\``) : `\`${JSON.stringify(v)}\``);
const TYPE = { number: 'число', boolean: 'флаг', string: 'строка', exec: 'exec', any: 'любое' };

let md = `# Справочник блоков\n\n> Файл сгенерирован скриптом \`npm run docs:nodes\` из \`src/nodes/particleNodes.ts\` — не редактируйте вручную.\n\n`;
md += `Блоков частиц: **${PARTICLE_NODES.length}**. Кроме них в палитре есть встроенные блоки blueprintsjs: ветвление, последовательность, «один раз», switch, переменные, математика (\`+ − × ÷ % min max pow\`), сравнение, И / ИЛИ / НЕ, строки, «JavaScript» (несколько строк кода) и «Выражение».\n\n`;
md += `Обозначения: **вход** — пин, у которого можно задать значение прямо на блоке или подключить провод; **настройка** — поле в правой панели (не пин). Значения по умолчанию указаны в скобках.\n\n## Содержание\n\n`;
for (const c of CATS) md += `- [${RU['cat.' + c]}](#${RU['cat.' + c].toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replace(/ /g, '-')})\n`;
for (const c of CATS) {
  md += `\n## ${RU['cat.' + c]}\n`;
  for (const d of PARTICLE_NODES.filter((x) => x.category === c)) {
    const ports = typeof d.ports === 'function' ? d.ports({}) : d.ports;
    md += `\n### ${RU['node.' + d.type] || d.title}\n\n\`${d.type}\` · ${d.title}${d.event ? ' · **событие**' : ''}\n\n`;
    md += `${RU['desc.' + d.type] || d.description || ''}\n`;
    const ins = ports.inputs.filter((p) => p.type !== 'exec');
    const outs = ports.outputs.filter((p) => p.type !== 'exec');
    if (ins.length) md += `\n**Входы:** ` + ins.map((p) => `${label(p.label)} (${TYPE[p.type] || p.type}${p.default !== undefined ? ', ' + fmt(p.default) : ''})`).join(' · ') + '\n';
    if (d.props?.length)
      md += `\n**Настройки:** ` + d.props.map((p) => `${label(p.label)}${p.options ? ': ' + p.options.map((o) => '`' + o.value + '`').join(' / ') : ''}${p.default !== undefined && p.default !== '' ? ' (' + fmt(p.default) + ')' : ''}`).join(' · ') + '\n';
    if (outs.length) md += `\n**Выходы:** ` + outs.map((p) => `${label(p.label)} (${TYPE[p.type] || p.type})`).join(' · ') + '\n';
  }
}
mkdirSync(join(root, 'docs'), { recursive: true });
writeFileSync(join(root, 'docs/nodes.md'), md);
console.log(`docs/nodes.md: ${PARTICLE_NODES.length} blocks`);

#!/usr/bin/env node
/**
 * optimize-asset.mjs — the mandatory glTF promotion gate for the DSH Creative Studio.
 *
 * Raw Blender exports are never loaded by the browser. Every .glb goes through
 * this script, which compresses it with gltf-transform and then refuses to
 * promote it unless it fits the runtime budget.
 *
 * Pipeline: assets/raw/<name>.glb  ->  studio/public/models/<name>.glb
 *
 * Usage
 *   node tools/optimize-asset.mjs --in assets/raw/car.glb --out studio/public/models/car.glb
 *   node tools/optimize-asset.mjs --in raw.glb --out dist.glb --mode ktx2 --max-mb 8
 *   node tools/optimize-asset.mjs --in dist.glb --inspect-only
 *
 * Modes
 *   webp  (default) Draco geometry + WebP textures. Best compatibility, no extra
 *         system dependency, works everywhere Three.js runs.
 *   ktx2  Draco geometry + KTX2 GPU textures (UASTC normals, ETC1S diffuse).
 *         Best VRAM, but requires KTX-Software (`toktx`) on PATH.
 *   none  Draco geometry only; textures untouched.
 *
 * Exit codes: 0 promoted, 1 budget failure, 2 harness error.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3d';
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const KNOWN_CLI = [
  process.env.GLTF_TRANSFORM_CLI,
  'C:\\Users\\knava\\AppData\\Local\\hermes\\node\\gltf-transform.cmd',
].filter(Boolean);

function parseArgs(argv) {
  const out = {
    in: null,
    out: null,
    mode: 'webp',
    maxMb: 8,
    maxTexture: 2048,
    maxTriangles: 500000,
    maxDrawCalls: 150,
    inspectOnly: false,
    report: null,
    json: false,
    palette: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--in') out.in = next();
    else if (a === '--out') out.out = next();
    else if (a === '--mode') out.mode = next();
    else if (a === '--max-mb') out.maxMb = Number(next());
    else if (a === '--max-texture') out.maxTexture = Number(next());
    else if (a === '--max-triangles') out.maxTriangles = Number(next());
    else if (a === '--max-draw-calls') out.maxDrawCalls = Number(next());
    else if (a === '--inspect-only') out.inspectOnly = true;
    else if (a === '--report') out.report = next();
    else if (a === '--json') out.json = true;
    // --no-palette: keep authored materials distinct. The `palette` step folds every
    // material into one 32x4 palette texture indexed by vertex colour; on assets whose
    // meshes carry NO vertex colours (e.g. the modular building kit) that silently
    // collapses e.g. limestone + glass + brass into a single brass material, which
    // renders as a dark metal box. Use this for any multi-material architectural asset.
    else if (a === '--no-palette') out.palette = false;
    // --keep-nodes: preserve named nodes through the join pass. Without it, gltf-transform
    // merges meshes that share a material, which silently collapsed the four wheel nodes of
    // every vehicle into a single `wheel_fl` mesh — the wheels could not spin or steer, and
    // the merged mesh's origin sat at the front-left wheel.
    else if (a === '--keep-nodes') out.keepNodes = true;
    else if (a === '--help' || a === '-h') {
      console.log('node tools/optimize-asset.mjs --in <raw.glb> --out <dist.glb> [--mode webp|ktx2|none] [--max-mb 8] [--max-texture 2048] [--no-palette] [--keep-nodes] [--inspect-only]');
      process.exit(0);
    }
  }
  return out;
}

function findCli() {
  for (const c of KNOWN_CLI) if (existsSync(c)) return c;
  try {
    const where = execFileSync('cmd.exe', ['/c', 'where', 'gltf-transform'], { encoding: 'utf8' });
    const first = where.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (first && existsSync(first)) return first;
  } catch {
    /* not on PATH */
  }
  return null;
}

function runCli(cli, args) {
  return execFileSync('cmd.exe', ['/c', cli, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  });
}

async function inspect(file) {
  // Draco-compressed output needs the decoder registered before it can be read.
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
  const doc = await io.read(file);
  const root = doc.getRoot();

  let triangles = 0;
  let primitives = 0;
  let vertices = 0;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      primitives++;
      const indices = prim.getIndices();
      const position = prim.getAttribute('POSITION');
      const count = indices ? indices.getCount() : position ? position.getCount() : 0;
      triangles += Math.floor(count / 3);
      vertices += position ? position.getCount() : 0;
    }
  }

  const textures = root.listTextures().map((t) => {
    const size = t.getSize() ?? [0, 0];
    return {
      name: t.getName() || '(unnamed)',
      width: size[0],
      height: size[1],
      mime: t.getMimeType() || 'unknown',
      bytes: t.getImage() ? t.getImage().byteLength : 0,
    };
  });

  const materials = root.listMaterials().map((m) => ({
    name: m.getName() || '(unnamed)',
    alphaMode: m.getAlphaMode(),
    doubleSided: m.getDoubleSided(),
  }));

  const animations = root.listAnimations().map((a) => a.getName() || '(unnamed)');
  const skins = root.listSkins().length;
  const nodes = root.listNodes().length;
  const scenes = root.listScenes().length;

  return {
    file,
    bytes: statSync(file).size,
    mb: Math.round((statSync(file).size / 1048576) * 100) / 100,
    triangles,
    vertices,
    drawCalls: primitives,
    meshes: root.listMeshes().length,
    nodes,
    scenes,
    materials,
    textures,
    animations,
    skins,
    extensionsUsed: root.listExtensionsUsed().map((e) => e.extensionName),
  };
}

function gate(info, opts) {
  const issues = [];
  if (info.mb > opts.maxMb) issues.push(`file ${info.mb} MB > ${opts.maxMb} MB budget`);
  for (const t of info.textures) {
    const maxDim = Math.max(t.width, t.height);
    if (maxDim > opts.maxTexture) issues.push(`texture "${t.name}" ${t.width}x${t.height} > ${opts.maxTexture}px budget`);
  }
  if (info.triangles > opts.maxTriangles) issues.push(`${info.triangles} triangles > ${opts.maxTriangles} budget`);
  if (info.drawCalls > opts.maxDrawCalls) issues.push(`${info.drawCalls} draw calls > ${opts.maxDrawCalls} budget`);
  return { pass: issues.length === 0, issues };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.in) {
    console.error('[asset] --in is required');
    process.exit(2);
  }
  const input = resolve(opts.in);
  if (!existsSync(input)) {
    console.error(`[asset] input not found: ${input}`);
    process.exit(2);
  }

  const report = {
    tool: 'optimize-asset',
    input,
    output: opts.out ? resolve(opts.out) : null,
    mode: opts.mode,
    startedAt: new Date().toISOString(),
    before: null,
    after: null,
    cliOutput: null,
    gates: {},
    pass: false,
  };

  report.before = await inspect(input);
  console.log(`[asset] input  ${report.before.mb} MB · ${report.before.triangles} tris · ${report.before.drawCalls} prims · ${report.before.textures.length} textures`);

  if (!opts.inspectOnly) {
    if (!opts.out) {
      console.error('[asset] --out is required unless --inspect-only');
      process.exit(2);
    }
    const cli = findCli();
    if (!cli) {
      console.error('[asset] gltf-transform CLI not found. Install: npm install -g @gltf-transform/cli');
      process.exit(2);
    }
    const output = resolve(opts.out);
    await mkdir(dirname(output), { recursive: true });

    const args = ['optimize', input, output, '--compress', 'draco'];
    if (opts.mode === 'webp') args.push('--texture-compress', 'webp');
    else if (opts.mode === 'ktx2') args.push('--texture-compress', 'ktx2');
    else if (opts.mode === 'none') args.push('--texture-compress', 'false');
    else {
      console.error(`[asset] unknown --mode ${opts.mode}`);
      process.exit(2);
    }
    if (opts.palette === false) args.push('--palette', 'false');
    /* --keep-nodes: preserve named nodes through the join pass. gltf-transform's join
       merges meshes that share a material, which silently collapsed the four wheel
       nodes of every vehicle into a single `wheel_fl` mesh — the wheels then could not
       spin or steer, and the merged mesh's origin sat at the front-left wheel. */
    if (opts.keepNodes) args.push('--join-named', 'false');

    console.log(`[asset] gltf-transform ${args.join(' ')}`);
    try {
      report.cliOutput = runCli(cli, args).trim();
      if (report.cliOutput) console.log(report.cliOutput);
    } catch (err) {
      report.cliOutput = String(err?.stdout || '') + String(err?.stderr || '') + String(err?.message || '');
      console.error('[asset] gltf-transform failed:\n' + report.cliOutput);
      await writeFile(resolve(opts.report || join(dirname(output), 'asset-report.json')), JSON.stringify(report, null, 2));
      process.exit(2);
    }

    report.after = await inspect(output);
    console.log(`[asset] output ${report.after.mb} MB · ${report.after.triangles} tris · ${report.after.drawCalls} prims · ${report.after.textures.length} textures`);
    const saved = report.before.bytes > 0 ? (1 - report.after.bytes / report.before.bytes) * 100 : 0;
    report.savedPct = Math.round(saved * 10) / 10;
    console.log(`[asset] saved ${report.savedPct}% (${report.before.mb} MB -> ${report.after.mb} MB)`);
  }

  const target = report.after ?? report.before;
  const g = gate(target, opts);
  report.gates = {
    fileSize: target.mb <= opts.maxMb,
    textures: target.textures.every((t) => Math.max(t.width, t.height) <= opts.maxTexture),
    triangles: target.triangles <= opts.maxTriangles,
    drawCalls: target.drawCalls <= opts.maxDrawCalls,
  };
  report.gateIssues = g.issues;
  report.pass = g.pass;

  const reportPath = resolve(opts.report || (opts.out ? join(dirname(resolve(opts.out)), 'asset-report.json') : 'reports/asset-report.json'));
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, JSON.stringify(report, null, 2));

  const md = [];
  md.push(`# Asset report — ${target.file}`);
  md.push('');
  md.push(`- **Verdict:** ${report.pass ? 'PASS' : 'FAIL'}`);
  md.push(`- **Mode:** ${opts.mode}`);
  md.push(`- **Size:** ${report.before?.mb ?? '-'} MB -> ${target.mb} MB${report.savedPct != null ? ` (${report.savedPct}% saved)` : ''}`);
  md.push(`- **Triangles:** ${target.triangles}`);
  md.push(`- **Draw calls (primitives):** ${target.drawCalls}`);
  md.push(`- **Materials:** ${target.materials.length}`);
  md.push(`- **Textures:** ${target.textures.map((t) => `${t.name} ${t.width}x${t.height} ${t.mime}`).join(', ') || 'none'}`);
  md.push(`- **Animations:** ${target.animations.join(', ') || 'none'}`);
  md.push(`- **Extensions:** ${target.extensionsUsed.join(', ') || 'none'}`);
  md.push('');
  md.push('## Budgets');
  for (const [k, v] of Object.entries(report.gates)) md.push(`- ${v ? 'PASS' : 'FAIL'} — ${k}`);
  if (report.gateIssues?.length) {
    md.push('');
    md.push('## Issues');
    for (const i of report.gateIssues) md.push(`- ${i}`);
  }
  await writeFile(reportPath.replace(/\.json$/, '.md'), md.join('\n'));

  if (opts.json) console.log(JSON.stringify(report, null, 2));
  console.log(`[asset] ${report.pass ? 'PASS' : 'FAIL'} — ${reportPath}`);
  process.exit(report.pass ? 0 : 1);
}

main().catch((err) => {
  console.error('[asset] fatal:', err);
  process.exit(2);
});

/*
  `npm run assets`: builds every third-party asset the game ships.

  1. Reads tools/assets/manifest.json (the list of assets and how to prepare them).
  2. Downloads what is missing from Poly Haven into .cache/polyhaven/ (git-ignored),
     checking each file against the md5 the Poly Haven API reports.
  3. Writes the optimized files into public/assets/:
     - sky/<id>-env.hdr    small HDR for image-based lighting,
     - sky/<id>-sky.jpg    large sky for the background, HDR packed into 8 bits
                           (see src/world/sky.ts for the decoding),
     - textures/<id>/{color,normal,arm}.webp,
     - models/<id>.glb     welded, simplified where asked, WebP textures, meshopt-compressed.
  4. Records author, licence and source of each asset in tools/assets/sources.lock.json
     and regenerates the asset table in docs/assets-and-licenses.md.

  Flags: --only=<id>[,<id>] rebuilds only those assets; --force re-optimizes even when
  the output already exists.
*/
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { FloatType } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cacheDir = join(root, '.cache', 'polyhaven');
const outDir = join(root, 'public', 'assets');
const lockPath = join(root, 'tools', 'assets', 'sources.lock.json');
const registerPath = join(root, 'docs', 'assets-and-licenses.md');

const args = new Map(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? 'true'];
}));
const only = args.has('only') ? new Set(args.get('only').split(',')) : null;
const force = args.has('force');

const manifest = JSON.parse(readFileSync(join(root, 'tools', 'assets', 'manifest.json'), 'utf8'));
const lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : {};

const API = 'https://api.polyhaven.com';

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return await res.json();
    } catch (err) {
      if (attempt >= 3) throw new Error(`GET ${url}: ${err.message}`);
      await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
}

const md5 = buf => createHash('md5').update(buf).digest('hex');

/** Downloads `file` ({url, md5}) to `dest` unless a file with the same md5 is already there. */
async function download(file, dest) {
  if (existsSync(dest) && md5(readFileSync(dest)) === file.md5) return readFileSync(dest);
  mkdirSync(dirname(dest), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(file.url);
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (file.md5 && md5(buf) !== file.md5) throw new Error('md5 mismatch');
      writeFileSync(dest, buf);
      return buf;
    } catch (err) {
      if (attempt >= 3) throw new Error(`download ${file.url}: ${err.message}`);
      await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
}

function record(kind, id, info, use) {
  lock[`${kind}/${id}`] = {
    name: info.name,
    authors: Object.keys(info.authors ?? {}),
    source: `https://polyhaven.com/a/${id}`,
    license: 'CC0-1.0',
    use,
    filesHash: info.files_hash,
  };
}

const wanted = id => !only || only.has(id);
const log = msg => console.log(msg);

// ---------------------------------------------------------------- HDRIs

/*
  The background sky is an HDR image packed into an 8-bit JPEG: each channel is
  stored as x / (1 + x) in sRGB. The sky shader undoes both steps, so the sky keeps
  its real brightness (the sun is far brighter than 1) and goes through the same
  tone mapping as the rest of the scene.
*/
function packSky(data, width, height, exposure) {
  const out = Buffer.alloc(width * height * 3);
  const toSrgb = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  for (let i = 0, j = 0; i < width * height * 4; i += 4, j += 3) {
    for (let c = 0; c < 3; c++) {
      const x = Math.max(0, data[i + c] * exposure);
      out[j + c] = Math.round(Math.min(1, toSrgb(x / (1 + x))) * 255);
    }
  }
  return out;
}

/*
  What the game needs to know about a sky without reading it first: where its sun
  (or moon) is, how much light comes from it, the horizon colour, and the
  exposure its background was packed with. Written to public/assets/sky/skies.json.
*/
const skyInfo = existsSync(join(outDir, 'sky', 'skies.json')) ? JSON.parse(readFileSync(join(outDir, 'sky', 'skies.json'), 'utf8')) : {};

function analyseSky(data, width, height) {
  const lum = k => 0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2];
  let max = 0;
  const upper = [];
  for (let y = 0; y < height / 2; y++) {
    for (let x = 0; x < width; x++) {
      const l = lum((y * width + x) * 4);
      upper.push(l);
      if (l > max) max = l;
    }
  }
  upper.sort((a, b) => a - b);
  const median = upper[Math.floor(upper.length / 2)];
  // The sun (or moon): everything within 50% of the brightest pixel, as a light direction and energy.
  let sx = 0, sy = 0, sz = 0, count = 0;
  const energy = [0, 0, 0];
  for (let y = 0; y < height / 2; y++) {
    const theta = ((y + 0.5) / height) * Math.PI; // 0 at the top
    const solid = ((2 * Math.PI) / width) * (Math.PI / height) * Math.sin(theta);
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      if (lum(k) < max * 0.5) continue;
      const phi = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      const elevation = Math.PI / 2 - theta;
      sx += Math.cos(phi) * Math.cos(elevation);
      sz += Math.sin(phi) * Math.cos(elevation);
      sy += Math.sin(elevation);
      count++;
      for (let c = 0; c < 3; c++) energy[c] += data[k + c] * solid * Math.max(0, Math.sin(elevation));
    }
  }
  const horizon = [0, 0, 0];
  const row = Math.floor(height * 0.53); // just above the horizon (row 0 = top)
  for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) horizon[c] += data[(row * width + x) * 4 + c] / width;
  const len = Math.hypot(sx, sy, sz) || 1;
  const r = v => Math.round(v * 1e5) / 1e5;
  return {
    sunAzimuth: r(Math.atan2(sz, sx)),
    sunElevation: r(Math.asin(sy / len)),
    sunPeak: r(max),
    sunLight: energy.map(r),
    horizon: horizon.map(r),
    skyMedian: r(median),
  };
}

async function buildHdri(entry) {
  const { id } = entry;
  const info = await getJson(`${API}/info/${id}`);
  const files = await getJson(`${API}/files/${id}`);
  const envOut = join(outDir, 'sky', `${id}-env.hdr`);
  const skyOut = join(outDir, 'sky', `${id}-sky.jpg`);

  const envFile = files.hdri[entry.env].hdr;
  const envBuf = await download(envFile, join(cacheDir, 'hdris', id, `${entry.env}.hdr`));
  mkdirSync(dirname(envOut), { recursive: true });
  writeFileSync(envOut, envBuf);
  const envLoader = new HDRLoader();
  envLoader.setDataType(FloatType);
  const env = envLoader.parse(envBuf.buffer.slice(envBuf.byteOffset, envBuf.byteOffset + envBuf.byteLength));
  const analysis = analyseSky(env.data, env.width, env.height);
  // Pack so the typical sky sits in the middle of the 8-bit range, night or day.
  const exposure = entry.exposure ?? Math.round((0.8 / Math.max(analysis.skyMedian, 1e-5)) * 1e4) / 1e4;
  const packedBefore = skyInfo[id]?.exposure;
  skyInfo[id] = { ...analysis, exposure };

  if (force || !existsSync(skyOut) || packedBefore !== exposure) {
    const skyFile = files.hdri[entry.sky].hdr;
    const skyBuf = await download(skyFile, join(cacheDir, 'hdris', id, `${entry.sky}.hdr`));
    const loader = new HDRLoader();
    loader.setDataType(FloatType);
    const hdr = loader.parse(skyBuf.buffer.slice(skyBuf.byteOffset, skyBuf.byteOffset + skyBuf.byteLength));
    const packed = packSky(hdr.data, hdr.width, hdr.height, exposure);
    await sharp(packed, { raw: { width: hdr.width, height: hdr.height, channels: 3 } })
      .resize(entry.skyWidth, entry.skyWidth / 2, { kernel: 'lanczos3' })
      .jpeg({ quality: 90, chromaSubsampling: '4:4:4', mozjpeg: true })
      .toFile(skyOut);
  }
  record('hdri', id, info, entry.use);
  log(`✓ hdri ${id}`);
}

// ---------------------------------------------------------------- Textures

const TEXTURE_MAPS = { color: 'Diffuse', normal: 'nor_gl', arm: 'arm' };

async function buildTexture(entry) {
  const { id } = entry;
  const info = await getJson(`${API}/info/${id}`);
  const files = await getJson(`${API}/files/${id}`);
  for (const [name, key] of Object.entries(TEXTURE_MAPS)) {
    const out = join(outDir, 'textures', id, `${name}.webp`);
    if (!force && existsSync(out)) continue;
    const file = files[key]?.[entry.res]?.jpg;
    if (!file) throw new Error(`${id}: no ${key} at ${entry.res}`);
    const buf = await download(file, join(cacheDir, 'textures', id, `${key}_${entry.res}.jpg`));
    mkdirSync(dirname(out), { recursive: true });
    await sharp(buf).resize(entry.size, entry.size, { kernel: 'lanczos3' }).webp({ quality: name === 'color' ? 88 : 92 }).toFile(out);
  }
  record('texture', id, info, entry.use);
  log(`✓ texture ${id}`);
}

// ---------------------------------------------------------------- Models

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
});

/*
  Every model is written twice: <id>.glb for up close, and <id>.far.glb, a much
  lighter copy (fewer triangles, 256 px textures) for when it is more than a few
  tens of metres away. The game swaps between them per placement.
  Manifest fields: simplify (near ratio), error (near error limit, default
  0.002), far (far ratio relative to the near one, default 0.25), farError
  (default 0.05).
*/
/*
  Poly Haven's scanned models have their textures unwrapped into many small
  islands, so almost every vertex sits on a UV seam, and a simplifier that never
  crosses seams cannot remove anything. "Permissive" lets it collapse across
  seams while staying inside the error limit.
*/
const simplifierWith = extra => ({
  ...MeshoptSimplifier,
  ready: MeshoptSimplifier.ready,
  simplify: (indices, positions, stride, target, error, flags) =>
    MeshoptSimplifier.simplify(indices, positions, stride, target, error, [...flags, ...extra]),
});
// The far copy may also drop tiny loose pieces (single leaf cards, pebbles) that vanish at a distance anyway.
const simplifiers = { near: simplifierWith(['Permissive']), far: simplifierWith(['Permissive', 'Prune']) };

async function buildModel(entry) {
  const { id } = entry;
  const info = await getJson(`${API}/info/${id}`);
  const outs = {
    near: join(outDir, 'models', `${id}.glb`),
    far: join(outDir, 'models', `${id}.far.glb`),
  };
  if (force || !existsSync(outs.near) || !existsSync(outs.far)) {
    const files = await getJson(`${API}/files/${id}`);
    const gltf = files.gltf[entry.res].gltf;
    const dir = join(cacheDir, 'models', id, entry.res);
    const gltfPath = join(dir, `${id}.gltf`);
    await download(gltf, gltfPath);
    for (const [rel, file] of Object.entries(gltf.include)) await download(file, join(dir, rel));

    await MeshoptSimplifier.ready;
    await MeshoptEncoder.ready;
    const levels = {
      near: { ratio: entry.simplify ?? 1, error: entry.error ?? 0.002, texture: entry.maxTexture, lockBorder: true },
      far: { ratio: (entry.simplify ?? 1) * (entry.far ?? 0.25), error: entry.farError ?? 0.05, texture: Math.min(256, entry.maxTexture), lockBorder: false },
    };
    for (const [level, opt] of Object.entries(levels)) {
      const doc = await io.read(gltfPath);
      const transforms = [dedup(), weld(), prune()];
      if (opt.ratio < 1) {
        transforms.push(simplify({ simplifier: simplifiers[level], ratio: opt.ratio, error: opt.error, lockBorder: opt.lockBorder }));
      }
      transforms.push(
        resample(),
        textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [opt.texture, opt.texture], quality: 88 }),
        prune(),
        meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
      );
      await doc.transform(...transforms);
      mkdirSync(dirname(outs[level]), { recursive: true });
      await io.write(outs[level], doc);
    }
  }
  record('model', id, info, entry.use);
  const kb = Math.round((readFileSync(outs.near).length + readFileSync(outs.far).length) / 1024);
  log(`✓ model ${id} (${kb} KB, near + far)`);
}

// ---------------------------------------------------------------- Register

function writeRegister() {
  const rows = Object.entries(lock)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => {
      const [kind, id] = key.split('/');
      return `| \`${id}\` | ${kind} | ${v.use} | ${v.name}: ${v.authors.join(', ')} | [Poly Haven](${v.source}) | CC0 1.0 |`;
    });
  const table = [
    '| Asset | Kind | Used for | Name and authors | Source | Licence |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
  const doc = readFileSync(registerPath, 'utf8');
  const start = '<!-- assets:start -->';
  const end = '<!-- assets:end -->';
  const a = doc.indexOf(start);
  const b = doc.indexOf(end);
  if (a < 0 || b < 0) throw new Error(`${registerPath}: markers ${start} / ${end} not found`);
  writeFileSync(registerPath, `${doc.slice(0, a + start.length)}\n${table}\n${doc.slice(b)}`);
}

// ---------------------------------------------------------------- Main

for (const entry of manifest.hdris) if (wanted(entry.id)) await buildHdri(entry);
writeFileSync(join(outDir, 'sky', 'skies.json'), `${JSON.stringify(Object.fromEntries(Object.entries(skyInfo).sort()), null, 2)}\n`);
for (const entry of manifest.textures) if (wanted(entry.id)) await buildTexture(entry);
for (const entry of manifest.models) if (wanted(entry.id)) await buildModel(entry);

writeFileSync(lockPath, `${JSON.stringify(Object.fromEntries(Object.entries(lock).sort()), null, 2)}\n`);
writeRegister();
log('✓ register updated: docs/assets-and-licenses.md');

/*
  `npm run avatars`: builds the player characters and their movements.

  Source: the Microsoft Rocketbox Avatar Library (MIT), pinned to one commit in
  tools/avatars/manifest.json. Everything is downloaded into .cache/rocketbox/
  (git-ignored) and written to public/assets/avatars/:

    <id>.glb             one character: skinned mesh, 81 bones (face bones included),
                         WebP textures (colour, normal, roughness), meshopt-compressed
    <id>.webp            a picture of the character for the character picker
    animations-f.glb     all movements for the women's skeleton,
    animations-m.glb     and for the men's (same bone names, different proportions)
    catalog.json         what the game reads: characters, labels, movements and their speeds
    LICENSE-Rocketbox.md the MIT licence text, which has to travel with the files

  The FBX files are converted with FBX2glTF (npm package fbx2gltf, BSD-3-Clause).
  Rocketbox textures are TGA, read by tools/avatars/tga.mjs.

  Walking and running are captured moving forward. The forward drift of the root
  bone is taken out (the game moves the character itself) and its speed is kept in
  catalog.json, so the game can play the steps exactly as fast as the character
  moves and the feet do not slide.

  Flags: --only=<id>[,<id>] rebuilds only those characters; --force rebuilds even when
  the output already exists; --skip-animations.
*/
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

import { decodeTga } from './tga.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cacheDir = join(root, '.cache', 'rocketbox');
const outDir = join(root, 'public', 'assets', 'avatars');
const registerPath = join(root, 'docs', 'assets-and-licenses.md');

const args = new Map(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? 'true'];
}));
const only = args.has('only') ? new Set(args.get('only').split(',')) : null;
const force = args.has('force');

const manifest = JSON.parse(readFileSync(join(root, 'tools', 'avatars', 'manifest.json'), 'utf8'));
const RAW = `https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/${manifest.source.commit}`;
const SIZE = manifest.textureSize;
/** Average brightness of each character's top and bottom clothes, for the recolouring shader. */
const clothing = {};

const log = msg => console.log(msg);
const sha1 = buf => createHash('sha1').update(buf).digest('hex');

/** Downloads a file of the pinned Rocketbox commit into the cache; null if it does not exist. */
async function fetchSource(path) {
  const dest = join(cacheDir, 'files', path);
  if (existsSync(dest)) return readFileSync(dest);
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${RAW}/${path.split('/').map(encodeURIComponent).join('/')}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const buf = Buffer.from(await res.arrayBuffer());
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, buf);
      return buf;
    } catch (err) {
      if (attempt >= 3) throw new Error(`download ${path}: ${err.message}`);
      await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
}

const converter = join(
  root,
  'node_modules',
  'fbx2gltf',
  'bin',
  process.platform === 'win32' ? 'Windows_NT' : process.platform === 'darwin' ? 'Darwin' : 'Linux',
  process.platform === 'win32' ? 'FBX2glTF.exe' : 'FBX2glTF',
);

/** FBX → binary glTF in the cache (geometry, skeleton, animation; textures are done separately). */
async function convert(path) {
  const fbx = await fetchSource(path);
  if (!fbx) throw new Error(`${path} not found in Rocketbox`);
  const src = join(cacheDir, 'files', path);
  const out = join(cacheDir, 'glb', path.replace(/\.fbx$/i, ''));
  if (!existsSync(`${out}.glb`)) {
    mkdirSync(dirname(out), { recursive: true });
    execFileSync(converter, ['--binary', '--input', src, '--output', out], { stdio: 'pipe' });
  }
  return `${out}.glb`;
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

// ---------------------------------------------------------------- Characters

async function texture(doc, path, kind) {
  const tga = await fetchSource(path);
  if (!tga) return null;
  const img = decodeTga(tga);
  let pipeline = sharp(img.data, { raw: { width: img.width, height: img.height, channels: 4 } });
  if (kind === 'roughness') {
    // Rocketbox has a grey specular map; glTF wants roughness in green (and metalness, 0, in blue).
    const { data, info } = await pipeline.resize(SIZE, SIZE, { kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
    const rgba = Buffer.alloc(info.width * info.height * 4);
    for (let i = 0; i < info.width * info.height; i++) {
      const spec = data[i * info.channels] / 255;
      rgba[i * 4] = 255;
      rgba[i * 4 + 1] = Math.round(255 * Math.min(0.95, Math.max(0.38, 0.9 - spec * 1.1)));
      rgba[i * 4 + 2] = 0;
      rgba[i * 4 + 3] = 255;
    }
    pipeline = sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } });
  } else {
    pipeline = pipeline.resize(SIZE, SIZE, { kernel: 'lanczos3' });
    if (kind !== 'alpha') pipeline = pipeline.removeAlpha();
  }
  const webp = await pipeline.webp({ quality: kind === 'color' || kind === 'alpha' ? 90 : 95, alphaQuality: 100 }).toBuffer();
  return doc.createTexture(`${path.split('/').pop().replace(/\.tga$/i, '')}`).setImage(webp).setMimeType('image/webp');
}

async function buildAvatar(entry) {
  const { id } = entry;
  const out = join(outDir, `${id}.glb`);
  const thumb = join(outDir, `${id}.webp`);
  const base = `Assets/Avatars/Adults/${id}`;
  if (force || !existsSync(out) || !clothing[id]) {
    mkdirSync(outDir, { recursive: true });
    const doc = await io.read(await convert(`${base}/Export/${id}.fbx`));
    doc.createExtension(EXTTextureWebP).setRequired(true);
    for (const material of doc.getRoot().listMaterials()) {
      for (const ext of material.listExtensions()) material.setExtension(ext.extensionName, null);
      const name = material.getName();
      material.setMetallicFactor(0).setRoughnessFactor(1).setBaseColorFactor([1, 1, 1, 1]).setEmissiveFactor([0, 0, 0]);
      if (/opacity/i.test(name)) {
        // Hair strands and eyelashes: cut out by the alpha channel.
        material.setBaseColorTexture(await texture(doc, `${base}/Textures/${name}_color.tga`, 'alpha'));
        material.setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true);
      } else {
        material.setBaseColorTexture(await texture(doc, `${base}/Textures/${name}_color.tga`, 'color'));
        const normal = await texture(doc, `${base}/Textures/${name}_normal.tga`, 'normal');
        if (normal) material.setNormalTexture(normal);
        const rough = await texture(doc, `${base}/Textures/${name}_specular.tga`, 'roughness');
        if (rough) material.setMetallicRoughnessTexture(rough);
        material.setAlphaMode('OPAQUE');
      }
    }
    // Where the clothes are, for recolouring (before compression: the analysis reads the mesh).
    const names = doc.getRoot().listMaterials().map(m => m.getName());
    const bodyName = names.find(n => /_body$/.test(n));
    const headName = names.find(n => /_head$/.test(n));
    const hip = doc.getRoot().listNodes().find(n => n.getName() === 'Bip01')?.getWorldTranslation()[1] ?? 0.92;
    const hands = doc.getRoot().listNodes().filter(n => /^Bip01 [LR] (Hand|Finger)/.test(n.getName())).map(n => n.getWorldTranslation());
    if (bodyName && headName) {
      const clothes = await clothingMask(doc, base, bodyName, headName, hip, hands);
      writeFileSync(join(outDir, `${id}.clothes.webp`), clothes.webp);
      clothing[id] = { top: clothes.top, bottom: clothes.bottom };
      log(`  clothes ${id}: ${clothes.groups.map(g => `${g.kind}(${g.median.toFixed(2)} m, skin ΔE ${g.skinDistance.toFixed(0)}, ${g.count})`).join(' ')}`);
    }

    // Converter leftovers: an empty animation and helper nodes without meshes.
    for (const anim of doc.getRoot().listAnimations()) anim.dispose();
    await doc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    mkdirSync(outDir, { recursive: true });
    await io.write(out, doc);
  }
  if (force || !existsSync(thumb)) {
    const png = await fetchSource(`${base}/${id}.png`);
    // The preview is the character small in the middle of a dark 1280×720 picture: crop to them.
    const trimmed = await sharp(png).trim({ threshold: 14 }).toBuffer();
    await sharp(trimmed).resize({ height: 320, fit: 'inside' }).webp({ quality: 88 }).toFile(thumb);
  }
  const kb = Math.round(readFileSync(out).length / 1024);
  log(`✓ character ${id} (${kb} KB)`);
}

// ---------------------------------------------------------------- Clothing colours

/*
  Finds the clothes on a character's body texture, so players can recolour them.
  Rocketbox bakes clothes and skin into one texture, laid out differently for
  every character, so this works from the model itself:

  1. Every texel the body mesh uses is rasterized from the triangles in UV space,
     which gives each texel its height on the body in the rest pose.
  2. Those texels are grouped by colour (k-means in Lab).
  3. A group that matches the skin of the face is skin; the others are clothes,
     "top" if most of their texels sit above the hips, "bottom" below them down to
     the ankles (shoes stay as they are).

  Output: a small mask (red = top, green = bottom) and the average brightness of
  each, which the game's shader needs to keep folds, seams and patterns when it
  recolours.
*/
const toLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function lab(r, g, b) {
  const R = toLinear(r / 255);
  const G = toLinear(g / 255);
  const B = toLinear(b / 255);
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

async function rgbaAt(buf, size) {
  const img = decodeTga(buf);
  return (await sharp(img.data, { raw: { width: img.width, height: img.height, channels: 4 } }).resize(size, size).raw().toBuffer());
}

async function clothingMask(doc, base, bodyName, headName, hipY, hands) {
  const N = 256; // analysis resolution
  const M = 512; // mask resolution
  const body = await rgbaAt(await fetchSource(`${base}/Textures/${bodyName}_color.tga`), M);
  const headBuf = await fetchSource(`${base}/Textures/${headName}_color.tga`);
  const head = await rgbaAt(headBuf, 256);

  // 1. Height of each used texel, from the body triangles.
  const height = new Float32Array(N * N).fill(NaN);
  const side = new Float32Array(N * N);
  const nearHand = new Uint8Array(N * N);
  for (const mesh of doc.getRoot().listMeshes()) {
    // Vertex positions are in the mesh node's space: through its world matrix to get metres above the feet.
    const node = doc.getRoot().listNodes().find(n => n.getMesh() === mesh);
    const w = node ? node.getWorldMatrix() : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const world = p => [w[0] * p[0] + w[4] * p[1] + w[8] * p[2] + w[12], w[1] * p[0] + w[5] * p[1] + w[9] * p[2] + w[13], w[2] * p[0] + w[6] * p[1] + w[10] * p[2] + w[14]];
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== bodyName) continue;
      const pos = prim.getAttribute('POSITION');
      const uv = prim.getAttribute('TEXCOORD_0');
      const idx = prim.getIndices();
      const P = [], U = [];
      for (let t = 0; t < idx.getCount(); t += 3) {
        const tri = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)];
        const ws = tri.map(i => world(pos.getElement(i, P)));
        const ys = ws.map(v => v[1]);
        const uvs = tri.map(i => uv.getElement(i, U).slice());
        const xs = uvs.map(u => u[0] * N);
        const vs = uvs.map(u => u[1] * N);
        const minX = Math.max(0, Math.floor(Math.min(...xs)));
        const maxX = Math.min(N - 1, Math.ceil(Math.max(...xs)));
        const minY = Math.max(0, Math.floor(Math.min(...vs)));
        const maxY = Math.min(N - 1, Math.ceil(Math.max(...vs)));
        const d = (vs[1] - vs[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (vs[0] - vs[2]);
        if (Math.abs(d) < 1e-9) continue;
        for (let py = minY; py <= maxY; py++) {
          for (let px = minX; px <= maxX; px++) {
            const x = px + 0.5, y = py + 0.5;
            const a = ((vs[1] - vs[2]) * (x - xs[2]) + (xs[2] - xs[1]) * (y - vs[2])) / d;
            const b = ((vs[2] - vs[0]) * (x - xs[2]) + (xs[0] - xs[2]) * (y - vs[2])) / d;
            const c = 1 - a - b;
            if (a < -0.02 || b < -0.02 || c < -0.02) continue;
            const k = py * N + px;
            const wx = a * ws[0][0] + b * ws[1][0] + c * ws[2][0];
            const wz = a * ws[0][2] + b * ws[1][2] + c * ws[2][2];
            height[k] = a * ys[0] + b * ys[1] + c * ys[2];
            side[k] = wx;
            nearHand[k] = hands.some(h => Math.hypot(wx - h[0], height[k] - h[1], wz - h[2]) < 0.11) ? 1 : 0;
          }
        }
      }
    }
  }

  // 2. Colour groups of the used texels.
  const samples = [];
  for (let i = 0; i < N * N; i++) {
    if (Number.isNaN(height[i])) continue;
    const mx = Math.floor(((i % N) + 0.5) * (M / N));
    const my = Math.floor((Math.floor(i / N) + 0.5) * (M / N));
    const o = (my * M + mx) * 4;
    samples.push({ i, lab: lab(body[o], body[o + 1], body[o + 2]), y: height[i], x: side[i], hand: nearHand[i] });
  }
  const K = 7;
  let centres = Array.from({ length: K }, (_, k) => samples[Math.floor(((k + 0.5) / K) * samples.length)].lab.slice());
  const label = new Int8Array(samples.length);
  const nearest = l => {
    let best = 0, bd = Infinity;
    for (let k = 0; k < K; k++) {
      const c = centres[k];
      const dd = (l[0] - c[0]) ** 2 + (l[1] - c[1]) ** 2 + (l[2] - c[2]) ** 2;
      if (dd < bd) { bd = dd; best = k; }
    }
    return best;
  };
  for (let iter = 0; iter < 12; iter++) {
    const sum = Array.from({ length: K }, () => [0, 0, 0, 0]);
    samples.forEach((s, j) => {
      const k = nearest(s.lab);
      label[j] = k;
      sum[k][0] += s.lab[0]; sum[k][1] += s.lab[1]; sum[k][2] += s.lab[2]; sum[k][3]++;
    });
    centres = sum.map((s, k) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : centres[k]));
  }

  // 3. Skin: the colour of the hands (always bare), and never a group that covers the
  //    middle of the chest (always clothed). Then top or bottom by height.
  let sk = [0, 0, 0], n = 0;
  for (const smp of samples) {
    if (!smp.hand) continue;
    sk[0] += smp.lab[0]; sk[1] += smp.lab[1]; sk[2] += smp.lab[2]; n++;
  }
  if (n < 20) {
    // No hand texels found: fall back to the forehead and cheeks of the face texture.
    sk = [0, 0, 0]; n = 0;
    for (const [cx, cy] of [[128, 66], [108, 96], [148, 96]]) {
      for (let y = cy - 6; y <= cy + 6; y++) for (let x = cx - 6; x <= cx + 6; x++) {
        const o = (y * 256 + x) * 4;
        const l = lab(head[o], head[o + 1], head[o + 2]);
        sk[0] += l[0]; sk[1] += l[1]; sk[2] += l[2]; n++;
      }
    }
  }
  sk = sk.map(v => v / n);
  const groups = centres.map((c, k) => {
    const mine = samples.filter((_, j) => label[j] === k);
    const ys = mine.map(s => s.y).sort((a, b) => a - b);
    const median = ys[Math.floor(ys.length / 2)] ?? 0;
    const chest = mine.filter(s => Math.abs(s.x) < 0.12 && s.y > hipY + 0.1 && s.y < hipY + 0.4).length / Math.max(1, mine.length);
    const above = mine.filter(s => s.y > hipY).length / Math.max(1, mine.length);
    // Skin is told apart by its redness more than by brightness (shading varies a lot over a body).
    const skinDistance = Math.hypot((c[0] - sk[0]) * 0.5, (c[1] - sk[1]) * 2, c[2] - sk[2]);
    const skin = skinDistance < 16 && chest < 0.03;
    const kind = skin || !ys.length ? 'none' : above > 0.85 ? 'top' : above < 0.15 ? (median > 0.14 ? 'bottom' : 'none') : 'mixed';
    return { kind, median, skinDistance, count: ys.length };
  });

  // Mask at full resolution: each texel takes its colour group's kind, unless its own
  // height clearly says otherwise (white sneakers grouped with a white shirt, say).
  const mask = Buffer.alloc(M * M * 4);
  const lum = { top: [0, 0], bottom: [0, 0] };
  for (let my = 0; my < M; my++) {
    for (let mx = 0; mx < M; mx++) {
      const cell = Math.floor((my / M) * N) * N + Math.floor((mx / M) * N);
      const h = height[cell];
      // Hands are always bare, whatever colour group they fell into.
      if (Number.isNaN(h) || nearHand[cell]) continue;
      const o = (my * M + mx) * 4;
      let kind = groups[nearest(lab(body[o], body[o + 1], body[o + 2]))].kind;
      // The same colour above and below the hips (a denim jacket with jeans): split by height.
      if (kind === 'mixed') kind = h > hipY ? 'top' : 'bottom';
      if (kind === 'top' && h < hipY - 0.25) kind = 'none';
      if (kind === 'bottom' && (h < 0.11 || h > hipY + 0.3)) kind = 'none';
      if (kind === 'none') continue;
      mask[o + (kind === 'top' ? 0 : 1)] = 255;
      const Y = 0.2126 * toLinear(body[o] / 255) + 0.7152 * toLinear(body[o + 1] / 255) + 0.0722 * toLinear(body[o + 2] / 255);
      lum[kind][0] += Y;
      lum[kind][1]++;
    }
  }
  for (let i = 3; i < mask.length; i += 4) mask[i] = 255;
  const webp = await sharp(mask, { raw: { width: M, height: M, channels: 4 } }).blur(0.8).removeAlpha().webp({ lossless: true }).toBuffer();
  const avg = k => (lum[k][1] > 200 ? Math.round((lum[k][0] / lum[k][1]) * 1000) / 1000 : 0);
  return { webp, top: avg('top'), bottom: avg('bottom'), groups };
}

// ---------------------------------------------------------------- Movements

/** Finds the root bone's translation channel: the one that carries the character through space. */
function rootChannel(anim) {
  return anim.listChannels().find(c => c.getTargetNode()?.getName() === 'Bip01' && c.getTargetPath() === 'translation');
}

/**
  Takes the forward drift out of a looping clip: subtracts the straight line from
  the first to the last frame in x and z (the sway around it stays). Returns the
  speed in metres per second.
*/
function removeDrift(anim) {
  const channel = rootChannel(anim);
  if (!channel) return 0;
  const times = channel.getSampler().getInput().getArray();
  const values = channel.getSampler().getOutput().getArray().slice();
  const n = times.length;
  const duration = times[n - 1] - times[0];
  const dx = values[(n - 1) * 3] - values[0];
  const dz = values[(n - 1) * 3 + 2] - values[2];
  for (let i = 0; i < n; i++) {
    const t = (times[i] - times[0]) / duration;
    values[i * 3] -= dx * t;
    values[i * 3 + 2] -= dz * t;
  }
  // Keep the character centred on its own spot.
  const x0 = values[0];
  const z0 = values[2];
  for (let i = 0; i < n; i++) {
    values[i * 3] -= x0;
    values[i * 3 + 2] -= z0;
  }
  channel.getSampler().getOutput().setArray(values);
  return Math.hypot(dx, dz) / duration;
}

/** Copies one clip's channels onto the matching bones of the target document. */
function copyClip(target, source, name) {
  const byName = new Map(target.getRoot().listNodes().map(n => [n.getName(), n]));
  const anim = target.createAnimation(name);
  const buffer = target.getRoot().listBuffers()[0];
  for (const channel of source.listChannels()) {
    const node = byName.get(channel.getTargetNode()?.getName() ?? '');
    if (!node) continue;
    const s = channel.getSampler();
    const input = target.createAccessor().setType('SCALAR').setArray(s.getInput().getArray().slice()).setBuffer(buffer);
    const output = target
      .createAccessor()
      .setType(s.getOutput().getType())
      .setArray(s.getOutput().getArray().slice())
      .setBuffer(buffer);
    const sampler = target.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(s.getInterpolation());
    anim.addSampler(sampler);
    anim.addChannel(target.createAnimationChannel().setTargetNode(node).setTargetPath(channel.getTargetPath()).setSampler(sampler));
  }
  return anim;
}

async function buildAnimations(sex) {
  const out = join(outDir, `animations-${sex}.glb`);
  const info = {};
  let target = null;
  for (const clip of manifest.animations) {
    const path = `Assets/Animations/all_animations_max_motextr_${clip.folder}/${sex}_${clip.file}.max.fbx`;
    const doc = await io.read(await convert(path));
    const anim = doc.getRoot().listAnimations()[0];
    if (!anim) throw new Error(`${path}: no animation`);
    // Only the skeleton moves: no footstep markers or helper nodes.
    for (const channel of anim.listChannels()) {
      const node = channel.getTargetNode()?.getName() ?? '';
      if (!node.startsWith('Bip01') || node === 'Bip01 Footsteps') {
        channel.getSampler()?.dispose();
        channel.dispose();
      }
    }
    const speed = clip.loop ? removeDrift(anim) : 0;
    const input = rootChannel(anim)?.getSampler().getInput().getArray() ?? anim.listSamplers()[0].getInput().getArray();
    info[clip.name] = { loop: clip.loop, speed: Math.round(speed * 1000) / 1000, duration: Math.round(input[input.length - 1] * 1000) / 1000 };
    if (!target) {
      target = doc;
      anim.setName(clip.name);
    } else {
      copyClip(target, anim, clip.name);
    }
  }
  await target.transform(resample({ tolerance: 0.0002 }), prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(out, target);
  log(`✓ movements ${sex} (${Math.round(readFileSync(out).length / 1024)} KB, ${manifest.animations.length} clips)`);
  return info;
}

// ---------------------------------------------------------------- Catalog and licence

function writeCatalog(clips) {
  const catalog = {
    source: manifest.source,
    avatars: manifest.avatars.map(a => ({
      id: a.id,
      sex: a.sex,
      label: a.label,
      model: `${a.id}.glb`,
      picture: `${a.id}.webp`,
      clothes: `${a.id}.clothes.webp`,
      clothesBrightness: clothing[a.id] ?? { top: 0, bottom: 0 },
    })),
    animations: { f: 'animations-f.glb', m: 'animations-m.glb' },
    clips,
  };
  writeFileSync(join(outDir, 'catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`);
}

async function writeLicence() {
  const text = (await fetchSource('LICENSE.md')).toString('utf8');
  writeFileSync(
    join(outDir, 'LICENSE-Rocketbox.md'),
    `---\ndescription: Licence of the Microsoft Rocketbox characters and movements in this folder.\n---\n\n` +
      `The characters (\`*.glb\`, \`*.webp\`) and movements (\`animations-*.glb\`) in this folder are converted from the\n` +
      `[Microsoft Rocketbox Avatar Library](${manifest.source.repository}), commit \`${manifest.source.commit}\`,\n` +
      `under the MIT licence below.\n\n${text.trim()}\n`,
  );
}

function writeRegister() {
  const rows = manifest.avatars.map(a => `| \`${a.id}\` | character | ${a.label} | Microsoft Rocketbox | [GitHub](${manifest.source.repository}/tree/${manifest.source.commit}/Assets/Avatars/Adults/${a.id}) | MIT |`);
  rows.push(
    `| \`animations-f\`, \`animations-m\` | movements | ${manifest.animations.map(c => c.name).join(', ')} | Microsoft Rocketbox | [GitHub](${manifest.source.repository}/tree/${manifest.source.commit}/Assets/Animations) | MIT |`,
  );
  const table = ['| Asset | Kind | Used for | Author | Source | Licence |', '| --- | --- | --- | --- | --- | --- |', ...rows].join('\n');
  const doc = readFileSync(registerPath, 'utf8');
  const start = '<!-- avatars:start -->';
  const end = '<!-- avatars:end -->';
  const a = doc.indexOf(start);
  const b = doc.indexOf(end);
  if (a < 0 || b < 0) throw new Error(`${registerPath}: markers ${start} / ${end} not found`);
  writeFileSync(registerPath, `${doc.slice(0, a + start.length)}\n${table}\n${doc.slice(b)}`);
}

// ---------------------------------------------------------------- Main

if (!existsSync(converter)) throw new Error(`FBX2glTF not found at ${converter}: run npm install`);
mkdirSync(outDir, { recursive: true });
const catalogPath = join(outDir, 'catalog.json');
const previous = existsSync(catalogPath) ? JSON.parse(readFileSync(catalogPath, 'utf8')) : {};
for (const a of previous.avatars ?? []) if (a.clothesBrightness?.top || a.clothesBrightness?.bottom) clothing[a.id] ??= a.clothesBrightness;
let clips = previous.clips ?? {};
for (const entry of manifest.avatars) if (!only || only.has(entry.id)) await buildAvatar(entry);
if (!args.has('skip-animations')) {
  clips = {};
  for (const sex of ['f', 'm']) clips[sex] = await buildAnimations(sex);
}
writeCatalog(clips);
await writeLicence();
writeRegister();
const hash = sha1(Buffer.from(JSON.stringify(manifest)));
log(`✓ catalog, licence and register updated (manifest ${hash.slice(0, 8)})`);

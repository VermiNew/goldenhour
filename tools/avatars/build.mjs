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
  if (force || !existsSync(out)) {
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
    avatars: manifest.avatars.map(a => ({ id: a.id, sex: a.sex, label: a.label, model: `${a.id}.glb`, picture: `${a.id}.webp` })),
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
for (const entry of manifest.avatars) if (!only || only.has(entry.id)) await buildAvatar(entry);

const catalogPath = join(outDir, 'catalog.json');
let clips = existsSync(catalogPath) ? JSON.parse(readFileSync(catalogPath, 'utf8')).clips : {};
if (!args.has('skip-animations')) {
  clips = {};
  for (const sex of ['f', 'm']) clips[sex] = await buildAnimations(sex);
}
writeCatalog(clips);
await writeLicence();
writeRegister();
const hash = sha1(Buffer.from(JSON.stringify(manifest)));
log(`✓ catalog, licence and register updated (manifest ${hash.slice(0, 8)})`);

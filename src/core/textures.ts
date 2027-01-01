/*
  Texture helpers. The ground uses texture arrays (one sampler holding several
  layers) so it can blend soil, gravel, stone and leaves without running out of
  texture slots on older graphics cards.
*/
import * as THREE from 'three';

async function decode(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

/** Loads same-sized images into one array texture, resized to `size` × `size`. */
export async function loadArrayTexture(urls: string[], size: number, colorSpace: THREE.ColorSpace): Promise<THREE.DataArrayTexture> {
  const images = await Promise.all(urls.map(decode));
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  const layerBytes = size * size * 4;
  const data = new Uint8Array(layerBytes * images.length);
  images.forEach((image, layer) => {
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(image, 0, 0, size, size);
    data.set(ctx.getImageData(0, 0, size, size).data, layer * layerBytes);
    image.close();
  });
  const texture = new THREE.DataArrayTexture(data, size, size, images.length);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

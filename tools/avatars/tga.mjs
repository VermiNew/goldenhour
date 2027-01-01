/*
  A small TGA reader: Rocketbox ships its textures as TGA, which sharp cannot
  read. Handles what those files use: true-colour images, 24 or 32 bits,
  uncompressed or RLE, either vertical order. Returns RGBA pixels, top row first.
*/
export function decodeTga(buf) {
  const idLength = buf[0];
  const colorMapType = buf[1];
  const imageType = buf[2];
  const width = buf.readUInt16LE(12);
  const height = buf.readUInt16LE(14);
  const bits = buf[16];
  const descriptor = buf[17];
  if (colorMapType !== 0 || (imageType !== 2 && imageType !== 10)) {
    throw new Error(`TGA type ${imageType} (colour map ${colorMapType}) is not supported`);
  }
  if (bits !== 24 && bits !== 32) throw new Error(`TGA with ${bits} bits per pixel is not supported`);
  const bpp = bits / 8;
  const pixels = width * height;
  const src = Buffer.alloc(pixels * bpp);
  let p = 18 + idLength;
  if (imageType === 2) {
    buf.copy(src, 0, p, p + src.length);
  } else {
    let o = 0;
    while (o < src.length) {
      const header = buf[p++];
      const count = (header & 0x7f) + 1;
      if (header & 0x80) {
        for (let i = 0; i < count; i++) buf.copy(src, o + i * bpp, p, p + bpp);
        p += bpp;
      } else {
        buf.copy(src, o, p, p + count * bpp);
        p += count * bpp;
      }
      o += count * bpp;
    }
  }
  const topFirst = (descriptor & 0x20) !== 0;
  const out = Buffer.alloc(pixels * 4);
  for (let y = 0; y < height; y++) {
    const row = topFirst ? y : height - 1 - y;
    for (let x = 0; x < width; x++) {
      const s = (row * width + x) * bpp;
      const d = (y * width + x) * 4;
      out[d] = src[s + 2];
      out[d + 1] = src[s + 1];
      out[d + 2] = src[s];
      out[d + 3] = bpp === 4 ? src[s + 3] : 255;
    }
  }
  return { width, height, data: out, hasAlpha: bpp === 4 };
}

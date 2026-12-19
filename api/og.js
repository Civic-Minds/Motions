import sharp from 'sharp';
import opentype from 'opentype.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { ogSvg } from './_lib/ogSvg.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

function toArrayBuffer(buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

// Literal paths (not passed through a helper) so Vercel's function bundler can
// statically trace and include these files in the deployed function.
const regularFont = opentype.parse(toArrayBuffer(readFileSync(path.join(dirname, 'fonts/Inter-Regular.ttf'))));
const boldFont = opentype.parse(toArrayBuffer(readFileSync(path.join(dirname, 'fonts/Inter-Bold.ttf'))));

export default async function handler(request, response) {
  const url = new URL(request.url, 'https://motions.watch');
  const svg = ogSvg(url, regularFont, boldFont);

  response.setHeader('Content-Type', 'image/png');
  response.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  response.status(200).send(buffer);
}

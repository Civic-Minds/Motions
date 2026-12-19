import opentype from 'opentype.js';
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm';
import regularBytes from '../api/fonts/Inter-Regular.ttf';
import boldBytes from '../api/fonts/Inter-Bold.ttf';
import { ogSvg } from '../api/_lib/ogSvg.js';

// sharp (Vercel's picture maker) can't load on Workers, so the same SVG is drawn by resvg's WebAssembly build. The text is
// already shapes (opentype.js), so resvg needs no fonts. The fonts are parsed and the renderer started on first use, not
// at startup, which Workers limit to 1 second.
let ready;
function start() {
  ready ??= (async () => {
    await initWasm(resvgWasm);
    return { regular: opentype.parse(regularBytes), bold: opentype.parse(boldBytes) };
  })();
  return ready;
}

/** The share picture as a PNG; if drawing fails, the site's fixed picture instead (header X-Og-Fallback says so). */
export async function ogResponse(pathWithQuery, env) {
  try {
    const { regular, bold } = await start();
    const svg = ogSvg(new URL(pathWithQuery, 'https://motions.watch'), regular, bold);
    const png = new Resvg(svg).render().asPng();
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
  } catch (error) {
    console.error('og render failed, serving public/og-image.jpg', error);
    ready = undefined;
    const fixed = await env.ASSETS.fetch(new Request('https://assets.local/og-image.jpg'));
    return new Response(fixed.body, { status: fixed.status, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Og-Fallback': 'og-image.jpg' } });
  }
}

/**
 * CIV-6016: the site's four functions (api/*.js) answered by the Cloudflare Worker. preview and sitemap are the files Vercel
 * runs, called through an adapter that gives them Vercel's Express-style response; data and og have Worker versions
 * (streaming, resvg) that share their logic with the Vercel ones through api/_lib.
 */
import preview from '../api/preview.js';
import sitemap from '../api/sitemap.js';
import { dataResponse, pageFileResponse } from './data.js';
import { ogResponse } from './og.js';
import { storeReader } from './store.js';

/** Runs a Vercel-style handler (request.url, then response.status/json/send/setHeader) and collects what it wrote. */
async function runVercelHandler(handler, pathWithQuery, request, env) {
  let status = 200;
  const headers = new Headers();
  let body;
  const res = {
    status(code) { status = code; return res; },
    setHeader(name, value) { headers.set(name, value); return res; },
    json(value) { if (!headers.has('content-type')) headers.set('content-type', 'application/json; charset=utf-8'); body = JSON.stringify(value); return res; },
    send(value) { if (typeof value === 'string' && !headers.has('content-type')) headers.set('content-type', 'text/html; charset=utf-8'); body = value; return res; },
  };
  await handler({ url: pathWithQuery, headers: request.headers, readDataFile: storeReader(env) }, res);
  return new Response(request.method === 'HEAD' || body === undefined ? null : body, { status, headers });
}

const HANDLERS = {
  '/api/data': (target, _request, env) => dataResponse(target, env),
  '/api/og': (target, _request, env) => ogResponse(target, env),
  '/api/preview': (target, request, env) => runVercelHandler(preview, target, request, env),
  '/api/sitemap': (target, request, env) => runVercelHandler(sitemap, target, request, env),
};

/** The function's answer for `pathWithQuery`, or null when no function answers that path. */
export async function runApi(pathWithQuery, request, env) {
  const path = pathWithQuery.split('?')[0];
  if (path.startsWith('/data/')) return pageFileResponse(path, env);
  const handler = HANDLERS[path];
  return handler ? handler(pathWithQuery, request, env) : null;
}

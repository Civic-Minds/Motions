import vercelJson from '../vercel.json';
import { runApi } from './api.js';
import { headersFor, redirectFor, rewriteFor } from './vercelRules.ts';

/**
 * CIV-6016: the test copy of motions.watch. Every request is answered as Vercel answers it, from vercel.json itself
 * (vercelRules.ts): its headers, then the first matching redirect, then a real file, then a function in api/, then the
 * first matching rewrite (a page or a function), else the 404 page.
 */
const config = vercelJson;
const NOINDEX = { 'X-Robots-Tag': 'noindex, nofollow' };

export default {
  async fetch(request, env) {
    const response = await site(request, env);
    const out = new Response(response.body, response);
    for (const [k, v] of headersFor(config, request, new URL(request.url))) out.headers.set(k, v);
    for (const [k, v] of Object.entries(NOINDEX)) out.headers.set(k, v);
    // Vercel keeps s-maxage and stale-while-revalidate to itself; sent on, a browser could show day-old data on a return visit.
    const cache = out.headers.get('Cache-Control');
    if (cache) out.headers.set('Cache-Control', cache.split(/,\s*/).filter(part => !/^(s-maxage|stale-while-revalidate)=/.test(part)).join(', '));
    return out;
  },
};

/** A static file at exactly this path (no directory index, no trailing-slash redirect), or null. */
async function file(env, request, path) {
  const url = new URL(request.url);
  const [pathname, search = ''] = path.split('?');
  url.pathname = pathname;
  url.search = search;
  const response = await env.ASSETS.fetch(new Request(url, request));
  return response.status === 404 ? null : response;
}

async function site(request, env) {
  const url = new URL(request.url);
  const redirect = redirectFor(config, request, url);
  if (redirect) return new Response(null, { status: redirect.status, headers: { Location: redirect.location } });
  if (url.pathname !== '/' && !url.pathname.endsWith('/')) {
    const real = await file(env, request, url.pathname + url.search);
    if (real) return real;
  }
  // Vercel's functions answer at their own paths (api/<name>) before any rewrite; /data/<file> is the store's own file.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/data/')) {
    const answered = await apiCached(url.pathname + url.search, request, env);
    if (answered) return answered;
  }
  const target = rewriteFor(config, request, url);
  if (target) {
    if (target.startsWith('/api/')) {
      const answered = await apiCached(target, request, env);
      if (answered) return answered;
    }
    const page = await file(env, request, target);
    if (page) return page;
  }
  const notFound = await file(env, request, '/404.html');
  return new Response(notFound?.body ?? 'Not found', { status: 404, headers: notFound?.headers ?? { 'Content-Type': 'text/plain' } });
}

/** A function's answer; the share picture is kept in Cloudflare's cache as long as its Cache-Control allows. */
async function apiCached(target, request, env) {
  const cacheable = request.method === 'GET' && target.startsWith('/api/og');
  const key = new Request(new URL(target, request.url), { method: 'GET' });
  if (cacheable) {
    const hit = await caches.default.match(key);
    if (hit) return hit;
  }
  const answered = await runApi(target, request, env);
  if (answered && cacheable && answered.status === 200 && !answered.headers.has('X-Og-Fallback')) await caches.default.put(key, answered.clone());
  return answered;
}

/**
 * Same-origin streaming proxy core (internal support only — never a third-party proxy service).
 *
 * Routes:
 *   /api/stream?url=<absolute http(s) URL>   → fetches upstream, rewrites HLS/DASH manifests,
 *                                               re-points every child playlist/segment/key/map at the proxy,
 *                                               passes binary bytes through (with Range support).
 *   /api/stream/p/<b64url-dir>/<rest>?<q>    → internal "path mode" used by DASH <BaseURL> rewriting so
 *                                               relative segment templates resolve against the proxy.
 *
 * Works in Netlify Edge Functions, Cloudflare Pages Functions and the Vite dev server (they all
 * expose the Web Fetch API). No imports — safe to bundle into any edge runtime.
 *
 * SSRF guard: http(s) only, loopback/private/CGN/link-local/reserved hosts blocked, IPv6 literals
 * and decimal/octal IPv4 blocked, 20s upstream timeout, GET/HEAD/OPTIONS only.
 */

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** Refuse to rewrite manifests bigger than this — pass them through untouched instead. */
const MAX_MANIFEST_BYTES = 8 * 1024 * 1024;

const PROXY_QUERY_PATH = '/api/stream';
const PROXY_PATH_MODE = '/api/stream/p/';

/* ------------------------------------------------------------------ */
/* Security                                                           */
/* ------------------------------------------------------------------ */

const BLOCKED_IPV4_RE = /^(0\.|10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|198\.(1[89])\.|255\.)/;
const BLOCKED_HOSTNAME_RE = /^(localhost|.*\.local|.*\.internal|.*\.lan|.*\.home|metadata\.google\.internal|metadata)$/i;

export function isSafeStreamTarget(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (!host) return false;
  if (host.includes(':')) return false; // every IPv6 literal is refused
  if (BLOCKED_HOSTNAME_RE.test(host)) return false;
  // Decimal or octal IPv4 (e.g. 2130706433) — always blocked; plain dotted-quad checked below.
  if (/^\d+$/.test(host) || /^0[0-9]+$/.test(host)) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && BLOCKED_IPV4_RE.test(host)) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                      */
/* ------------------------------------------------------------------ */

function base64UrlEncode(value: string): string {
  const b64 = btoa(unescape(encodeURIComponent(value)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(value: string): string | null {
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
    return decodeURIComponent(escape(atob(padded)));
  } catch {
    return null;
  }
}

function dirOf(url: URL): string {
  // Everything up to and including the last '/'. new URL('.', u) drops the query string.
  return new URL('.', url).toString();
}

function queryProxyUrl(absoluteUrl: string): string {
  return `${PROXY_QUERY_PATH}?url=${encodeURIComponent(absoluteUrl)}`;
}

function pathProxyBaseUrl(origin: string, absoluteDirUrl: string): string {
  return `${origin}${PROXY_PATH_MODE}${base64UrlEncode(absoluteDirUrl)}/`;
}

function corsHeaders(): Headers {
  const headers = new Headers();
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Range');
  headers.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return headers;
}

function textResponse(status: number, message: string): Response {
  const headers = corsHeaders();
  headers.set('Content-Type', 'text/plain; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(message, { status, headers });
}

const PASSTHROUGH_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'etag',
  'last-modified',
  'expires',
];

function passthroughHeaders(upstream: Response, overrides?: Record<string, string>): Headers {
  const headers = corsHeaders();
  for (const name of PASSTHROUGH_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Segments are frequently signed/expiring URLs — don't let the browser cache them.
  headers.set('Cache-Control', overrides?.['Cache-Control'] ?? 'public, max-age=3600');
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) headers.set(key, value);
  }
  return headers;
}

function acceptHeaderFor(url: URL): string {
  const path = url.pathname.toLowerCase();
  if (path.endsWith('.m3u8') || path.endsWith('.mpd')) {
    return 'application/vnd.apple.mpegurl,application/x-mpegURL,application/dash+xml,*/*;q=0.8';
  }
  return '*/*';
}

/* ------------------------------------------------------------------ */
/* HLS playlist rewriting                                             */
/* ------------------------------------------------------------------ */

/** Rewrite every URI reference in an HLS playlist to the same-origin proxy. */
export function rewriteHlsPlaylist(body: string, upstream: URL): string {
  const lines = body.split(/\r?\n/);
  const rewritten = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    if (trimmed.startsWith('#')) {
      // #EXT-X-KEY / #EXT-X-MAP / #EXT-X-MEDIA / #EXT-X-I-FRAME-STREAM-INF … URI="…" attributes
      return line.replace(/URI="([^"]*)"/g, (_match, uri: string) => {
        if (!uri || uri.startsWith('data:')) return `URI="${uri}"`;
        const absolute = new URL(uri, upstream).toString();
        return `URI="${queryProxyUrl(absolute)}"`;
      });
    }

    // A bare URI line — segment or child playlist.
    const absolute = new URL(trimmed, upstream).toString();
    return queryProxyUrl(absolute);
  });
  const joined = rewritten.join('\n');
  return body.endsWith('\n') && !joined.endsWith('\n') ? `${joined}\n` : joined;
}

/* ------------------------------------------------------------------ */
/* DASH MPD rewriting                                                 */
/* ------------------------------------------------------------------ */

const ABSOLUTE_URL_ATTR = /\b(media|initialization|sourceURL|href|BaseURL)\s*=\s*"(https?:\/\/[^"]+)"/gi;
const BASE_URL_TAG = /<BaseURL>([^<]*)<\/BaseURL>/gi;

/**
 * Best-effort DASH rewrite so every request stays same-origin:
 *  - relative/absolute <BaseURL> entries are replaced by a proxy path-mode base
 *    (http://app/api/stream/p/<b64url-dir>/) — dash.js resolves templates against it,
 *  - attributes that already hold absolute URLs are re-pointed at the query-mode proxy.
 */
export function rewriteDashManifest(body: string, upstream: URL, origin: string): string {
  const dir = dirOf(upstream);
  const proxyBase = pathProxyBaseUrl(origin, dir);

  let result = body;
  let sawBaseURL = false;

  result = result.replace(BASE_URL_TAG, (_match, inner: string) => {
    sawBaseURL = true;
    const absolute = new URL(inner.trim() || './', upstream).toString();
    const base = absolute.endsWith('/') ? absolute : dirOf(new URL(absolute));
    return `<BaseURL>${pathProxyBaseUrl(origin, base)}</BaseURL>`;
  });

  if (!sawBaseURL) {
    // No <BaseURL> declared — inject one right after the <MPD ...> opening tag.
    const mpdOpen = result.search(/<MPD\b[^>]*>/i);
    const openMatch = result.match(/<MPD\b[^>]*>/i);
    if (mpdOpen !== -1 && openMatch) {
      const insertAt = mpdOpen + openMatch[0].length;
      result = `${result.slice(0, insertAt)}\n<BaseURL>${proxyBase}</BaseURL>${result.slice(insertAt)}`;
    }
  }

  // Absolute-URL attributes go through the query-mode proxy (segments hosted on other CDNs).
  result = result.replace(ABSOLUTE_URL_ATTR, (_whole, attr: string, url: string) => {
    return `${attr}="${queryProxyUrl(url)}"`;
  });

  return result;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                        */
/* ------------------------------------------------------------------ */

export async function handleStreamProxyRequest(request: Request): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    const headers = corsHeaders();
    headers.set('Cache-Control', 'no-store');
    return new Response(null, { status: 204, headers });
  }
  if (method !== 'GET' && method !== 'HEAD') {
    return textResponse(405, 'Method not allowed — GET/HEAD/OPTIONS only.');
  }

  const requestUrl = new URL(request.url);
  const origin = requestUrl.origin;

  /* ---- path mode (/api/stream/p/<b64url-dir>/<rest>?<query>) ---- */
  if (requestUrl.pathname.startsWith(PROXY_PATH_MODE)) {
    const afterPrefix = requestUrl.pathname.slice(PROXY_PATH_MODE.length);
    const slashIndex = afterPrefix.indexOf('/');
    if (slashIndex === -1) return textResponse(400, 'Malformed proxy path.');
    const dirEncoded = afterPrefix.slice(0, slashIndex);
    const rest = afterPrefix.slice(slashIndex + 1);

    const dir = base64UrlDecode(dirEncoded);
    if (!dir || !isSafeStreamTarget(dir)) return textResponse(403, 'Blocked upstream host.');
    const dirUrl = new URL(dir);
    if (!dirUrl.pathname.endsWith('/')) return textResponse(400, 'Proxy directory must end with /.');

    // Resolve the remaining path against the directory and refuse to escape it.
    const resolved = new URL(rest, dirUrl);
    if (!resolved.toString().startsWith(dirUrl.toString())) {
      return textResponse(403, 'Path escapes the proxied directory.');
    }
    if (!isSafeStreamTarget(resolved.toString())) return textResponse(403, 'Blocked upstream host.');
    const upstreamWithQuery = `${resolved.toString()}${requestUrl.search}`;
    return proxyBytes(request, upstreamWithQuery, method);
  }

  /* ---- query mode (/api/stream?url=...) ---- */
  const target = requestUrl.searchParams.get('url');
  if (!target) return textResponse(400, 'Missing "url" query parameter.');
  if (!isSafeStreamTarget(target)) return textResponse(403, 'Blocked or invalid upstream host.');

  let upstream: URL;
  try {
    upstream = new URL(target);
  } catch {
    return textResponse(400, 'Invalid "url" parameter.');
  }

  const headers = new Headers();
  headers.set('User-Agent', BROWSER_UA);
  headers.set('Accept', acceptHeaderFor(upstream));
  const range = request.headers.get('range');
  if (range) headers.set('Range', range);
  const referer = requestUrl.searchParams.get('referer');
  if (referer) {
    try {
      const r = new URL(referer);
      if (r.protocol === 'http:' || r.protocol === 'https:') headers.set('Referer', r.toString());
    } catch {
      /* ignore malformed referer */
    }
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(upstream.toString(), {
      method,
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return textResponse(502, 'Upstream fetch failed (timeout or network error).');
  }

  const contentType = (upstreamResponse.headers.get('content-type') || '').toLowerCase();
  const path = upstream.pathname.toLowerCase();
  const contentLength = Number(upstreamResponse.headers.get('content-length') || '0');

  const looksLikeHls =
    contentType.includes('mpegurl') ||
    contentType.includes('m3u8') ||
    contentType.includes('vnd.apple') ||
    path.endsWith('.m3u8');
  const looksLikeDash =
    contentType.includes('dash+xml') || contentType.includes('application/dash') || path.endsWith('.mpd');

  /* ---- manifest rewriting ---- */
  if ((looksLikeHls || looksLikeDash) && upstreamResponse.ok && contentLength <= MAX_MANIFEST_BYTES) {
    const body = await upstreamResponse.text();
    const isHlsBody = body.includes('#EXTM3U');
    const isDashBody = /<MPD[\s>]/i.test(body);

    if (looksLikeHls && isHlsBody) {
      const out = rewriteHlsPlaylist(body, upstream);
      const outHeaders = corsHeaders();
      outHeaders.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      outHeaders.set('Cache-Control', 'no-store');
      outHeaders.set('Content-Length', String(new TextEncoder().encode(out).length));
      return new Response(method === 'HEAD' ? null : out, { status: 200, headers: outHeaders });
    }
    if (looksLikeDash && isDashBody) {
      const out = rewriteDashManifest(body, upstream, origin);
      const outHeaders = corsHeaders();
      outHeaders.set('Content-Type', 'application/dash+xml; charset=utf-8');
      outHeaders.set('Cache-Control', 'no-store');
      outHeaders.set('Content-Length', String(new TextEncoder().encode(out).length));
      return new Response(method === 'HEAD' ? null : out, { status: 200, headers: outHeaders });
    }
    // 200 but not actually a playlist (e.g. an HTML error page) — hand back the body as-is.
    return new Response(method === 'HEAD' ? null : body, {
      status: upstreamResponse.status,
      headers: passthroughHeaders(upstreamResponse, { 'Cache-Control': 'no-store' }),
    });
  }

  /* ---- binary / byte pass-through ---- */
  const passHeaders = passthroughHeaders(
    upstreamResponse,
    looksLikeHls || looksLikeDash ? { 'Cache-Control': 'no-store' } : undefined,
  );
  return new Response(method === 'HEAD' ? null : upstreamResponse.body, {
    status: upstreamResponse.status,
    headers: passHeaders,
  });
}

/** Shared byte pass-through for path-mode requests (segments, init chunks, keys). */
async function proxyBytes(request: Request, upstreamUrl: string, method: string): Promise<Response> {
  const headers = new Headers();
  headers.set('User-Agent', BROWSER_UA);
  headers.set('Accept', '*/*');
  const range = request.headers.get('range');
  if (range) headers.set('Range', range);

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(upstreamUrl, {
      method,
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return textResponse(502, 'Upstream fetch failed (timeout or network error).');
  }

  return new Response(method === 'HEAD' ? null : upstreamResponse.body, {
    status: upstreamResponse.status,
    headers: passthroughHeaders(upstreamResponse),
  });
}

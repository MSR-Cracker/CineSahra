/**
 * Pure link classification + playback-attempt planning for the media player.
 * No browser APIs here — everything is unit-testable in isolation.
 */

export type StreamKind =
  | 'hls' // .m3u8 playlists (VOD & live)
  | 'dash' // .mpd manifests
  | 'native' // direct video/audio files the <video> element can usually decode
  | 'audio' // audio-only files/streams
  | 'embed' // YouTube/Vimeo/etc. — not directly playable in <video>
  | 'invalid' // not an absolute http(s) URL
  | 'unknown'; // http(s) URL with no recognisable hints — probe with a cascade of attempts

export type MediaAttemptKind = 'hls' | 'dash' | 'native';

export interface MediaAttempt {
  kind: MediaAttemptKind;
  /** The URL to feed hls.js / dash.js / the <video> element for this attempt. */
  url: string;
  /** True when the attempt goes through the internal same-origin proxy (/api/stream). */
  viaProxy: boolean;
}

export interface PlayerCaps {
  /** hls.js loaded and MSE supported in this browser. */
  hlsJs: boolean;
  /** dash.js available. */
  dashJs: boolean;
  /** Native HLS in the element itself (Safari / iOS / iPadOS). */
  nativeHls: boolean;
}

/** True when the link points at a different origin than the app (guards for non-browser tests). */
export function isCrossOriginLink(link: string): boolean {
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    return new URL(link).origin !== base;
  } catch {
    return true;
  }
}

const PROXY_QUERY_PATH = '/api/stream';

export function buildStreamProxyUrl(target: string, opts?: { referer?: string }): string {
  const base = `${PROXY_QUERY_PATH}?url=${encodeURIComponent(target)}`;
  if (opts?.referer) return `${base}&referer=${encodeURIComponent(opts.referer)}`;
  return base;
}

/** Extension of the URL path only (query/fragment excluded), lowercased, without dot. */
export function getLinkExtension(link: string): string {
  try {
    const path = new URL(link).pathname;
    const last = path.split('/').pop() ?? '';
    const dot = last.lastIndexOf('.');
    return dot === -1 ? '' : last.slice(dot + 1).toLowerCase();
  } catch {
    return '';
  }
}

const DIRECT_VIDEO_EXTENSIONS = new Set([
  'mp4', 'm4v', 'mov', 'webm', 'ogv', 'ogg',
  'mkv', 'avi', 'flv', 'wmv', 'mpg', 'mpeg', '3gp',
  'ts', 'm2ts', 'mts', 'vob', 'asf',
]);

const AUDIO_EXTENSIONS = new Set([
  'mp3', 'm4a', 'aac', 'flac', 'wav', 'opus', 'ogg', 'wma', 'aiff',
]);

const EMBED_HOST_RE =
  /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com|player\.vimeo\.com|dailymotion\.com|dai\.ly|twitch\.tv|streamable\.com|rumble\.com|odysee\.com|bitchute\.com|tiktok\.com|instagram\.com|twitter\.com|x\.com|facebook\.com|fb\.watch)(\/|$)/i;

/** Classify a user-pasted media link. Never throws. */
export function classifyStreamLink(link: string | null | undefined): StreamKind {
  const raw = (link ?? '').trim();
  if (!raw) return 'invalid';

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'invalid';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'invalid';

  const href = url.href.toLowerCase();
  const hostAndPath = `${url.hostname}${url.pathname}`.toLowerCase();

  if (EMBED_HOST_RE.test(hostAndPath)) return 'embed';
  if (href.includes('.m3u8') || url.pathname.toLowerCase().includes('m3u8')) return 'hls';
  if (href.includes('.mpd') || url.pathname.toLowerCase().includes('.mpd')) return 'dash';
  // Fragment/query-smuggled playlists, e.g. ".../master?type=m3u8"
  if (/(^|[?&#=])(mpegurl|m3u8|x-mpegurl)([&#=]|$)/.test(href)) return 'hls';

  const ext = getLinkExtension(raw);
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio';
  if (DIRECT_VIDEO_EXTENSIONS.has(ext)) return 'native';
  // Explicit video content hints in query strings used by common hosters
  if (/[?&](type|format|mime|ext)=(mp4|webm|video|audio|mkv|mov)/i.test(href)) return 'native';

  return 'unknown';
}

/**
 * Build the ordered cascade of playback attempts for a link.
 * Cross-origin links go through the internal same-origin proxy FIRST (zero CORS
 * negotiation, works with every CORS-locked hoster out of the box) and direct only as
 * a last-ditch fallback. Same-origin links keep direct first.
 */
export function buildMediaAttempts(link: string, caps: PlayerCaps): MediaAttempt[] {
  const raw = (link ?? '').trim();
  const kind = classifyStreamLink(raw);
  const proxy = buildStreamProxyUrl(raw);
  const crossOrigin = isCrossOriginLink(raw);
  const attempts: MediaAttempt[] = [];

  const push = (kind_: MediaAttemptKind, viaProxy: boolean) => {
    attempts.push({ kind: kind_, url: viaProxy ? proxy : raw, viaProxy });
  };
  const hlsDirect = () => { if (caps.hlsJs) push('hls', false); if (caps.nativeHls) push('native', false); };
  const hlsProxy = () => { if (caps.hlsJs) push('hls', true); if (caps.nativeHls) push('native', true); };

  switch (kind) {
    case 'dash':
      if (caps.dashJs) {
        if (crossOrigin) { push('dash', true); push('dash', false); }
        else { push('dash', false); push('dash', true); }
      } else {
        push('native', true);
      }
      break;

    case 'hls':
      if (crossOrigin) { hlsProxy(); hlsDirect(); }
      else { hlsDirect(); hlsProxy(); }
      if (attempts.length === 0) push('native', true);
      break;

    case 'native':
    case 'audio':
      if (crossOrigin) { push('native', true); push('native', false); }
      else { push('native', false); push('native', true); }
      break;

    case 'unknown':
      // Might be an HLS stream without the .m3u8 extension, or a plain file — try everything.
      if (crossOrigin) {
        push('native', true);
        if (caps.hlsJs) push('hls', true);
        push('native', false);
        if (caps.hlsJs) push('hls', false);
      } else {
        push('native', false);
        if (caps.hlsJs) push('hls', false);
        if (caps.hlsJs) push('hls', true);
        push('native', true);
      }
      break;

    case 'embed':
    case 'invalid':
      break;
  }

  return attempts;
}

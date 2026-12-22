/**
 * Media engine for the room player — the "library" half of the player split.
 *
 * Strategy (in order, per link):
 *   1. direct URL, the natural player for the format (hls.js / dash.js / <video>)
 *   2. the same format through the internal same-origin proxy (/api/stream) for
 *      CORS-locked hosters — no third-party services are ever used
 *   3. last-resort cross-format attempts (e.g. unknown extension tried as HLS too)
 *
 * Each attempt gets a watchdog (10s without manifest/metadata → next attempt) so a
 * dead direct link degrades to the proxy quickly instead of hanging on a black screen.
 */

import Hls, { type HlsConfig } from 'hls.js';
import type { MediaPlayerClass } from 'dashjs';
import {
  buildMediaAttempts,
  classifyStreamLink,
  type MediaAttempt,
  type PlayerCaps,
} from './links';

export type MediaErrorCode =
  | 'invalid-link'
  | 'embed-unsupported'
  | 'network'
  | 'media'
  | 'blocked'
  | 'unknown';

export interface MediaEngineCallbacks {
  /** Fired whenever the engine learns the stream is live (no finite duration) or not. */
  onLive?: (live: boolean) => void;
  /** All attempts exhausted — the link is not playable by this player. */
  onFatalError?: (code: MediaErrorCode) => void;
  /** Telemetry/debug hook — fired when an attempt starts. */
  onAttemptChange?: (attempt: MediaAttempt, index: number, total: number) => void;
}

export interface MediaEngineHandle {
  /** Tear everything down (engine instance, hls.js, dash.js, element listeners). */
  destroy(): void;
  /** hls.js live sync position (seconds), or null when hls.js is not active/unknown. */
  liveSyncPosition(): number | null;
  /** True while an hls.js instance owns the <video> element. */
  usesHlsJs(): boolean;
  /** The proxy URL backing the active attempt, when it goes through /api/stream. */
  currentProxyUrl(): string | null;
  /** The attempt currently playing/loading, or null after teardown. */
  activeAttempt(): MediaAttempt | null;
}

/** Same weak-network friendly HLS tuning the app has always used. */
const HLS_CONFIG: Partial<HlsConfig> = {
  startLevel: 0,
  abrEwmaDefaultEstimate: 500000,
  lowLatencyMode: true,
  enableWorker: true,
  backBufferLength: 30,
  maxBufferLength: 24,
  maxMaxBufferLength: 45,
  manifestLoadingTimeOut: 15000,
  // No internal manifest retry: any fatal here advances straight to the internal
  // proxy attempt (which re-fetches with a browser UA) instead of logging twice.
  manifestLoadingMaxRetry: 0,
  manifestLoadingRetryDelay: 800,
  levelLoadingTimeOut: 15000,
  levelLoadingMaxRetry: 4,
  levelLoadingRetryDelay: 800,
  fragLoadingTimeOut: 25000,
  fragLoadingMaxRetry: 6,
  fragLoadingRetryDelay: 600,
};

/** Give up on one attempt this many ms after it produced no manifest/metadata. */
const ATTEMPT_WATCHDOG_MS = 10000;

/**
 * After the manifest is parsed but nothing has played (currentTime stays 0), the
 * stream is effectively undecodable — e.g. an "ad playlist" of PNG/image segments.
 * Advance to the next attempt instead of leaving a black screen forever.
 */
const PROGRESS_WATCHDOG_MS = 12000;

/** Retries inside a single HLS attempt before advancing to the next attempt. */
const HLS_NETWORK_RETRIES = 2;
const HLS_MEDIA_RETRIES = 3;

export function getPlayerCaps(): PlayerCaps {
  const nativeHlsSupported = (() => {
    try {
      const ua = navigator.userAgent;
      // Every iOS browser is WebKit → native HLS. iPadOS pretends to be a Mac (+touch).
      const iOS = /iPad|iPhone|iPod/.test(ua) ||
        (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
      // Desktop Safari: contains "Safari/" but not any Chromium/Gecko token.
      const desktopSafari =
        /Safari\//.test(ua) &&
        !/Chrome\/|Chromium\/|Edg\/|OPR\/|CriOS\/|FxiOS\//.test(ua) &&
        !/Android/i.test(ua);
      if (!iOS && !desktopSafari) return false;
      const probe = document.createElement('video');
      return (
        probe.canPlayType('application/vnd.apple.mpegurl') !== '' ||
        probe.canPlayType('application/x-mpegurl') !== ''
      );
    } catch {
      return false;
    }
  })();

  return {
    hlsJs: (() => {
      try {
        return Hls.isSupported();
      } catch {
        return false;
      }
    })(),
    // dash.js needs MSE, same as hls.js.
    dashJs: typeof MediaSource !== 'undefined',
    nativeHls: nativeHlsSupported,
  };
}

export function attachMediaEngine(
  video: HTMLVideoElement,
  link: string,
  callbacks: MediaEngineCallbacks = {},
): MediaEngineHandle {
  const raw = (link ?? '').trim();
  const kind = classifyStreamLink(raw);
  const caps = getPlayerCaps();
  const attempts = buildMediaAttempts(raw, caps);

  let disposed = false;
  let attemptIndex = -1;
  let hls: Hls | null = null;
  let dash: MediaPlayerClass | null = null;
  let removeNativeListeners: (() => void) | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  let progressWatchdog: ReturnType<typeof setTimeout> | null = null;
  let attemptSettled = false;
  let networkRetries = 0;
  let mediaRetries = 0;
  let lastErrorCode: MediaErrorCode = 'unknown';

  const currentAttempt = (): MediaAttempt | null =>
    attemptIndex >= 0 && attemptIndex < attempts.length ? attempts[attemptIndex] : null;

  const clearWatchdog = () => {
    if (watchdog !== null) {
      clearTimeout(watchdog);
      watchdog = null;
    }
  };

  const clearProgressWatchdog = () => {
    if (progressWatchdog !== null) {
      clearTimeout(progressWatchdog);
      progressWatchdog = null;
    }
  };

  const markSettled = () => {
    attemptSettled = true;
    clearWatchdog();
    clearProgressWatchdog();
    progressWatchdog = setTimeout(() => {
      if (disposed) return;
      // Manifest parsed, but not a single frame rendered — treat as undecodable.
      advance('media');
    }, PROGRESS_WATCHDOG_MS);
  };

  /** Report live/VOD state. The engine never repositions the element — seeking
   *  is owned by the room sync (resume from room.pausedAt) so a late manifest
   *  load can never wipe the room's position. */
  const handleLoadedTimeline = (live: boolean) => {
    callbacks.onLive?.(live);
  };

  const teardownAttempt = () => {
    clearWatchdog();
    clearProgressWatchdog();
    removeNativeListeners?.();
    removeNativeListeners = null;
    if (hls) {
      try {
        hls.stopLoad();
        hls.detachMedia();
        hls.destroy();
      } catch {
        /* already torn down */
      }
      hls = null;
    }
    if (dash) {
      try {
        dash.destroy();
      } catch {
        /* already torn down */
      }
      dash = null;
    }
  };

  const advance = (errorCode: MediaErrorCode) => {
    if (disposed) return;
    lastErrorCode = errorCode;
    teardownAttempt();
    attemptIndex += 1;
    if (attemptIndex >= attempts.length) {
      // Nothing left to try — reset the element so the retry button starts clean.
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        /* element may already be detached */
      }
      callbacks.onFatalError?.(lastErrorCode);
      return;
    }
    startAttempt(attemptIndex);
  };

  const armWatchdog = () => {
    clearWatchdog();
    watchdog = setTimeout(() => {
      if (disposed || attemptSettled) return;
      // Silent stall — most commonly a CORS-locked manifest. Fall back to the next attempt.
      advance('network');
    }, ATTEMPT_WATCHDOG_MS);
  };

  /* ---------------- HLS (hls.js) ---------------- */

  const startHlsAttempt = (attempt: MediaAttempt) => {
    const instance = new Hls(HLS_CONFIG);
    hls = instance;
    networkRetries = 0;
    mediaRetries = 0;

    instance.on(Hls.Events.MEDIA_ATTACHED, () => {
      if (disposed || hls !== instance) return;
      instance.loadSource(attempt.url);
    });

    instance.on(Hls.Events.LEVEL_LOADED, (_event, data) => {
      if (disposed || hls !== instance) return;
      markSettled();
      handleLoadedTimeline(Boolean(data.details?.live));
    });

    instance.on(Hls.Events.ERROR, (_event, data) => {
      if (disposed || hls !== instance || !data?.fatal) return;
      const type = data.type as string;
      const details = String((data as { details?: unknown }).details ?? '');
      // A manifest that never loads (CORS-locked hoster, dead link, HTML error page)
      // will never succeed on retry — advance to the next attempt immediately.
      const manifestFailed =
        details === 'manifestLoadError' ||
        details === 'manifestLoadTimeOut' ||
        details === 'manifestParsingError';
      if (type === 'networkError' && !manifestFailed && networkRetries < HLS_NETWORK_RETRIES) {
        networkRetries += 1;
        try {
          instance.startLoad();
        } catch {
          /* instance torn down meanwhile */
        }
        return;
      }
      if (type === 'mediaError' && mediaRetries < HLS_MEDIA_RETRIES) {
        mediaRetries += 1;
        try {
          instance.recoverMediaError();
        } catch {
          /* instance torn down meanwhile */
        }
        return;
      }
      // Distinguish "host refuses this network" (403/401/451) from a generic failure —
      // streamwish-style hosts block datacenter/proxy IPs while allowing residential ones.
      const respCode = Number((data as { response?: { code?: unknown } })?.response?.code ?? 0);
      const blocked = respCode === 401 || respCode === 403 || respCode === 451;
      advance(blocked ? 'blocked' : type === 'networkError' ? 'network' : 'media');
    });

    try {
      instance.attachMedia(video);
    } catch {
      advance('unknown');
    }
  };

  /* ---------------- DASH (dash.js) ---------------- */

  const startDashAttempt = (attempt: MediaAttempt) => {
    networkRetries = 0;
    mediaRetries = 0;
    // dash.js is only pulled into the bundle when someone actually pastes an .mpd link.
    void (async () => {
      let MediaPlayer: typeof import('dashjs').MediaPlayer;
      try {
        ({ MediaPlayer } = await import('dashjs'));
      } catch {
        advance('unknown');
        return;
      }
      if (disposed) return;
      try {
        const player: MediaPlayerClass = MediaPlayer().create();
        if (disposed) {
          try {
            player.destroy();
          } catch {
            /* ignore */
          }
          return;
        }
        dash = player;

        player.on(MediaPlayer.events.MANIFEST_LOADED, () => {
          if (disposed || dash !== player) return;
          markSettled();
          let live = false;
          try {
            live = player.isDynamic();
          } catch {
            live = false;
          }
          handleLoadedTimeline(live);
        });

        player.on(MediaPlayer.events.ERROR, () => {
          if (disposed || dash !== player) return;
          advance('network');
        });

        player.initialize(video, attempt.url, /* AutoPlay */ false);
      } catch {
        advance('unknown');
      }
    })();
  };

  /* ---------------- Native <video> ---------------- */

  const startNativeAttempt = (attempt: MediaAttempt) => {
    networkRetries = 0;
    mediaRetries = 0;
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      /* element may not have had a source */
    }
    video.src = attempt.url;

    const onLoadedMetadata = () => {
      if (disposed) return;
      markSettled();
      const duration = video.duration;
      handleLoadedTimeline(!Number.isFinite(duration));
    };
    const onError = () => {
      if (disposed) return;
      cleanupListeners();
      advance('media');
    };
    const cleanupListeners = () => {
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('error', onError);
    };

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('error', onError);
    removeNativeListeners = cleanupListeners;
  };

  /* ---------------- attempt orchestration ---------------- */

  const clearProgressWatchdogOnProgress = () => {
    if (video.currentTime > 0 || video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      clearProgressWatchdog();
    }
  };
  video.addEventListener('timeupdate', clearProgressWatchdogOnProgress);
  video.addEventListener('playing', clearProgressWatchdogOnProgress);

  const startAttempt = (index: number) => {
    const attempt = attempts[index];
    if (!attempt || disposed) return;
    attemptIndex = index;
    attemptSettled = false;
    armWatchdog();
    callbacks.onAttemptChange?.(attempt, index, attempts.length);
    switch (attempt.kind) {
      case 'hls':
        startHlsAttempt(attempt);
        break;
      case 'dash':
        startDashAttempt(attempt);
        break;
      case 'native':
        startNativeAttempt(attempt);
        break;
    }
  };

  // Links that can never play in <video> — fail fast with a specific code.
  if (kind === 'invalid') {
    queueMicrotask(() => callbacks.onFatalError?.('invalid-link'));
  } else if (kind === 'embed') {
    queueMicrotask(() => callbacks.onFatalError?.('embed-unsupported'));
  } else if (attempts.length === 0) {
    queueMicrotask(() => callbacks.onFatalError?.('unknown'));
  } else {
    startAttempt(0);
  }

  return {
    destroy() {
      disposed = true;
      video.removeEventListener('timeupdate', clearProgressWatchdogOnProgress);
      video.removeEventListener('playing', clearProgressWatchdogOnProgress);
      teardownAttempt();
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        /* ignore */
      }
    },
    liveSyncPosition() {
      try {
        const pos = hls?.liveSyncPosition;
        return typeof pos === 'number' && Number.isFinite(pos) ? pos : null;
      } catch {
        return null;
      }
    },
    usesHlsJs() {
      return hls !== null;
    },
    currentProxyUrl() {
      const attempt = currentAttempt();
      return attempt?.viaProxy ? attempt.url : null;
    },
    activeAttempt() {
      return currentAttempt();
    },
  };
}

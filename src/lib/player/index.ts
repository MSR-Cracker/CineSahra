/**
 * Player library — link classification, same-origin proxy core and the media engine.
 * Consumers: src/App.tsx (room player), edge functions (stream proxy).
 */

export {
  attachMediaEngine,
  getPlayerCaps,
  type MediaEngineCallbacks,
  type MediaEngineHandle,
  type MediaErrorCode,
} from './engine';

export {
  buildMediaAttempts,
  buildStreamProxyUrl,
  classifyStreamLink,
  getLinkExtension,
  isCrossOriginLink,
  type MediaAttempt,
  type MediaAttemptKind,
  type PlayerCaps,
  type StreamKind,
} from './links';

export {
  handleStreamProxyRequest,
  isSafeStreamTarget,
  rewriteDashManifest,
  rewriteHlsPlaylist,
} from './proxyCore';

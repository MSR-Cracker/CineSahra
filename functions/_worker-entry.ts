/**
 * Cloudflare Pages advanced-mode worker entry. Bundled to dist/_worker.js
 * by scripts/build-worker.mjs for direct-upload deployments; git-based
 * deployments use the functions/ directory instead. Both route the same
 * handlers.
 */
import { handleJoinRoomRequest, type JoinEnv } from '../src/lib/joinCore';
import { handleStreamProxyRequest } from '../src/lib/player/proxyCore';
import { handleTranslateRequest } from '../src/lib/translateCore';

interface Env extends JoinEnv {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/translate') return handleTranslateRequest(request);
    if (pathname === '/api/join-room') return handleJoinRoomRequest(request, env);
    if (pathname === '/api/stream' || pathname.startsWith('/api/stream/p/')) {
      return handleStreamProxyRequest(request);
    }
    return env.ASSETS.fetch(request);
  },
};

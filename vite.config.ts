import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { Readable } from 'node:stream';
import { defineConfig, type Plugin } from 'vite';
import { handleStreamProxyRequest } from './src/lib/player/proxyCore';
import { handleTranslateRequest } from './src/lib/translateCore';

/**
 * Dev server mounting of the same handlers Cloudflare Pages Functions run in
 * production, so /api/stream and /api/translate behave identically locally.
 */
function apiPlugin(): Plugin {
  return {
    name: 'cinesahra-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? '';
        const isStream = url.startsWith('/api/stream');
        const isTranslate = url.startsWith('/api/translate');
        if (!isStream && !isTranslate) return next();
        try {
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (value === undefined) continue;
            headers.set(key, Array.isArray(value) ? value.join(', ') : value);
          }
          const method = (req.method ?? 'GET').toUpperCase();
          let body: string | undefined;
          if (method !== 'GET' && method !== 'HEAD') {
            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(chunk as Buffer);
            body = Buffer.concat(chunks).toString('utf8');
          }
          const webRequest = new Request(`http://localhost:5000${url}`, { method, headers, body });
          const webResponse = isStream
            ? await handleStreamProxyRequest(webRequest)
            : await handleTranslateRequest(webRequest);
          res.statusCode = webResponse.status;
          webResponse.headers.forEach((value, key) => {
            if (key.toLowerCase() === 'content-length' && webResponse.body) return;
            res.setHeader(key, value);
          });
          if (!webResponse.body) {
            res.end();
            return;
          }
          const nodeStream = Readable.fromWeb(webResponse.body as import('stream/web').ReadableStream);
          nodeStream.on('error', () => {
            try {
              if (!res.headersSent) res.statusCode = 502;
              res.end();
            } catch {
              /* socket already gone */
            }
          });
          nodeStream.pipe(res);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), apiPlugin()],
  server: { host: '0.0.0.0', port: 5000 },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          supabase: ['@supabase/supabase-js'],
          hls: ['hls.js'],
        },
      },
    },
  },
});

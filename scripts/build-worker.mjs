import { build } from 'esbuild';

await build({
  entryPoints: ['functions/_worker-entry.ts'],
  outfile: 'dist/_worker.js',
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  minify: true,
});
console.log('dist/_worker.js built');

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build`        -> normal build in dist/ (host anywhere, e.g. GitHub Pages)
// `npm run build:single` -> one self-contained HTML in dist-single/ that loads React 18 from cdnjs
//                           (used for the claude.ai artifact; see scripts/to-artifact.mjs)
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    plugins: [react(single ? { jsxRuntime: 'classic' } : {}), ...(single ? [viteSingleFile()] : [])],
    worker: { format: single ? 'iife' : 'es' },
    build: {
      outDir: single ? 'dist-single' : 'dist',
      chunkSizeWarningLimit: 2000,
      rollupOptions: single
        ? {
            external: ['react', 'react-dom', 'react-dom/client'],
            output: { format: 'iife', globals: { react: 'React', 'react-dom': 'ReactDOM', 'react-dom/client': 'ReactDOM' } },
          }
        : {},
    },
    test: { environment: 'node', testTimeout: 120000 },
  };
});

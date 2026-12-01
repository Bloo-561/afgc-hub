// vite.config.ts
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import csp from './src/shared/csp.json';

/** Adds the Content Security Policy to the built page (dev mode needs inline scripts for hot reload). */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'afgc-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace(/(<meta charset=[^>]*>)/i, `$1\n    <meta http-equiv="Content-Security-Policy" content="${csp.policy}" />`),
  };
}

export default defineConfig({
  plugins: [react(), contentSecurityPolicy()],
  base: './',
  server: {
    // Fixed address so "npm run dev" knows exactly where to find it.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist/renderer',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
    },
  },
});

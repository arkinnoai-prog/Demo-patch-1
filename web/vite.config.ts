import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The production build lands in web/dist and is served by the Express API as
// static files (see src/app.ts), so in prod the UI and the API share an origin
// and the client uses relative URLs. In dev, Vite (5173) proxies API paths to the
// Express server (3000) so the same relative URLs work without CORS juggling.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/healthz': 'http://localhost:3000',
      '/readyz': 'http://localhost:3000',
    },
  },
});

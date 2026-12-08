import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const relayTarget = 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/include-local': { target: 'http://127.0.0.1:8791', changeOrigin: true },
      '/api': {
        target: relayTarget,
        changeOrigin: true,
      },
    },
  },
  preview: {
    proxy: {
      '/include-local': { target: 'http://127.0.0.1:8791', changeOrigin: true },
      '/api': {
        target: relayTarget,
        changeOrigin: true,
      },
    },
  },
});

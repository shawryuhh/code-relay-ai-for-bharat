import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const relayPort = env.RELAY_PORT || '8787';
  const includePort = env.INCLUDE_PORT || '8791';
  const relayTarget = `http://127.0.0.1:${relayPort}`;
  const includeTarget = `http://127.0.0.1:${includePort}`;

  return {
    plugins: [react()],
    server: {
      proxy: {
        '/include-local': { target: includeTarget, changeOrigin: true },
        '/api': {
          target: relayTarget,
          changeOrigin: true,
        },
      },
    },
    preview: {
      proxy: {
        '/include-local': { target: includeTarget, changeOrigin: true },
        '/api': {
          target: relayTarget,
          changeOrigin: true,
        },
      },
    },
  };
});

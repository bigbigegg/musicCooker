import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.MUSICCOOKER_API_PORT ?? '8788';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
  },
});

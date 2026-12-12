import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // In development, proxy only /api/platform to the backend so the rh_ops cookie stays same-origin.
  const target = env.VITE_DEV_PROXY_TARGET || 'http://localhost:5000';
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
    server: {
      port: 5174,
      strictPort: true,
      proxy: { '/api/platform': { target, changeOrigin: true } },
    },
    preview: { port: 5174 },
  };
});

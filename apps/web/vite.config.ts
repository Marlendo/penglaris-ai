import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const DEFAULT_API_PROXY_TARGET = 'http://localhost:3000';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const apiProxyTarget =
    env.VITE_API_PROXY_TARGET ||
    process.env.VITE_API_PROXY_TARGET ||
    DEFAULT_API_PROXY_TARGET;

  const proxy = {
    '/api': {
      target: apiProxyTarget,
      changeOrigin: true,
      // BE 4e memasang route di root (/auth/*, /campaigns/*); kontrak FE tetap /api/*.
      rewrite: (requestPath: string) => requestPath.replace(/^\/api/, ''),
    },
  };

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5174,
      strictPort: true,
      proxy,
    },
    preview: {
      port: 4173,
      strictPort: true,
      proxy,
    },
  };
});

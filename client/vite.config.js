import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Cấu hình Vite: dev server 5173, proxy mọi request /api sang backend Express 4000
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});

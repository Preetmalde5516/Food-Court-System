import { defineConfig } from 'vite'
import tailwind from '@tailwindcss/vite'
export default defineConfig({
  plugins: [tailwind()],
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: process.env.API_ORIGIN || 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
    },
  },
  define: { __DEMO_QR__: 'null' },
})

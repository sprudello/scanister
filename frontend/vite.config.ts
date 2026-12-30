import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { createServiceWorkerPrecachePlugin } from './src/pwa/serviceWorkerPrecachePlugin'

export default defineConfig({
  plugins: [react(), tailwindcss(), createServiceWorkerPrecachePlugin()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    globals: true,
  },
})
